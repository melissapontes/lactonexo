import { APP } from '../config/app';
import { db, gravarMeta, lerMeta } from '../db/db';
import type { Perfil } from '../db/tipos';
import { definirSessao } from './mutacoes';
import { supabase, TEM_SUPABASE } from './supabase';

/** Endereço da API. Sem ele, o app funciona só no aparelho (modo local, sem login). */
export const API_URL: string = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';

/** Qual servidor o app usa: API própria (VITE_API_URL), Supabase (VITE_SUPABASE_URL + chave) ou nenhum (só no aparelho). */
export const MODO_SERVIDOR: 'api' | 'supabase' | null = API_URL ? 'api' : TEM_SUPABASE ? 'supabase' : null;
export const TEM_SERVIDOR = MODO_SERVIDOR !== null;

export interface Sessao {
  acesso: string;
  renovacao: string;
  renovacao_expira_em: string;
  usuario: { id: string; nome: string; email: string; perfil: Perfil; organizacao_id: string; professor?: boolean; trocar_senha?: boolean };
}

type Ouvinte = (s: Sessao | null) => void;
const ouvintes = new Set<Ouvinte>();
let atual: Sessao | null = null;

export function ouvirSessao(o: Ouvinte) {
  ouvintes.add(o);
  return () => ouvintes.delete(o);
}

function publicar(s: Sessao | null) {
  atual = s;
  if (s) definirSessao(s.usuario.id, s.usuario.organizacao_id);
  ouvintes.forEach((o) => o(s));
}

/**
 * Sessão guardada no IndexedDB (não em localStorage). O usuário fica logado até escolher "Sair":
 * nada desloga sozinho (nem tempo, nem token recusado, nem falta de internet).
 * Se o servidor recusar o token, só a sincronização para e avisa "Entre de novo para sincronizar".
 */
export async function carregarSessao(): Promise<Sessao | null> {
  const s = (await lerMeta<Sessao>('sessao')) ?? null;
  publicar(s);
  return s;
}

export const sessaoAtual = () => atual;

async function guardar(s: Sessao) {
  await gravarMeta('sessao', s);
  publicar(s);
}

async function postar<T>(caminho: string, corpo: unknown): Promise<{ ok: boolean; status: number; dados: T }> {
  const r = await fetch(`${API_URL}/api${caminho}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  });
  return { ok: r.ok, status: r.status, dados: (await r.json().catch(() => ({}))) as T };
}

/** Entrar pelo Supabase Auth. A sessão do app guarda só o perfil; os tokens ficam com o cliente do Supabase. */
async function entrarSupabase(email: string, senha: string): Promise<{ ok: true; dados: Sessao } | { ok: false; erro: string }> {
  const sb = supabase();
  const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password: senha });
  if (error) {
    if (error.status === 400 || /invalid login/i.test(error.message)) return { ok: false, erro: 'E-mail ou senha incorretos.' };
    if (/not confirmed/i.test(error.message)) return { ok: false, erro: 'E-mail ainda não confirmado.' };
    throw error;
  }
  const { data, error: e2 } = await sb.rpc('app_perfil');
  if (e2 || !data) {
    await sb.auth.signOut();
    return { ok: false, erro: 'Usuário sem cadastro ativo no LactoNexo.' };
  }
  // Refresh token do Supabase não expira por tempo; a sessão offline vale até sair ou ser revogada.
  const expira = new Date(Date.now() + 3650 * 86_400_000).toISOString();
  return { ok: true, dados: { acesso: '', renovacao: '', renovacao_expira_em: expira, usuario: data as Sessao['usuario'] } };
}

export async function entrar(email: string, senha: string): Promise<string | null> {
  let r: { ok: true; dados: Sessao } | { ok: false; erro: string };
  if (MODO_SERVIDOR === 'supabase') {
    r = await entrarSupabase(email, senha);
  } else {
    const resp = await postar<Sessao & { erro?: string }>('/auth/entrar', { email, senha });
    r = resp.ok ? { ok: true, dados: resp.dados } : { ok: false, erro: resp.dados.erro ?? 'Não foi possível entrar.' };
  }
  if (!r.ok) return r.erro;
  // Dados locais de outro usuário não podem ser misturados: só reaproveita o banco se for o mesmo usuário ou se estiver vazio de pendências.
  const anterior = await lerMeta<string>('usuario_id');
  if (anterior && anterior !== r.dados.usuario.id) {
    const pend = await db.fila_ops.count();
    if (pend) return `Este aparelho tem ${pend} alterações de outro usuário ainda não sincronizadas. Entre com aquele usuário e sincronize antes.`;
    await limparDadosLocais();
  }
  await gravarMeta('usuario_id', r.dados.usuario.id);
  await guardar(r.dados);
  return null;
}

/** Troca o token de renovação. Retorna false se a sessão expirou de vez (precisa entrar de novo). */
export async function renovarSessao(): Promise<boolean> {
  if (!atual || MODO_SERVIDOR !== 'api') return false;
  const r = await postar<Sessao>('/auth/renovar', { renovacao: atual.renovacao });
  if (r.ok) {
    await guardar(r.dados);
    return true;
  }
  // Token recusado: continua logado no app; a sincronização avisa para entrar de novo.
  return false;
}

/**
 * Busca de novo o perfil no servidor (professor, troca de senha pendente…) e atualiza a sessão guardada.
 * Sem internet ou com erro, fica como está: nunca desloga.
 */
export async function atualizarPerfil(): Promise<void> {
  if (MODO_SERVIDOR !== 'supabase' || !atual) return;
  const { data, error } = await supabase().rpc('app_perfil');
  if (error || !data) return;
  await mudarUsuario(data as Sessao['usuario']);
}

async function mudarUsuario(u: Sessao['usuario']) {
  if (!atual || atual.usuario.id !== u.id) return;
  if (JSON.stringify(atual.usuario) === JSON.stringify(u)) return;
  await guardar({ ...atual, usuario: u });
}

/** Token do usuário logado no Supabase, para as funções de servidor (ex.: adicionar aluno). */
export async function tokenAcesso(): Promise<string> {
  if (MODO_SERVIDOR !== 'supabase') return '';
  const { data } = await supabase().auth.getSession();
  return data.session?.access_token ?? '';
}

/**
 * Troca a senha do usuário logado (precisa de internet). Com `senhaAtual`, confere a senha atual antes.
 * Retorna null quando deu certo, ou uma frase para mostrar na tela.
 */
export async function trocarSenha(nova: string, senhaAtual?: string): Promise<string | null> {
  if (MODO_SERVIDOR !== 'supabase' || !atual) return 'Não foi possível trocar a senha agora.';
  if (nova.length < 6) return 'A nova senha precisa ter pelo menos 6 caracteres.';
  const sb = supabase();
  if (senhaAtual !== undefined) {
    const { error } = await sb.auth.signInWithPassword({ email: atual.usuario.email, password: senhaAtual });
    if (error) {
      if (error.status === 400 || /invalid login/i.test(error.message)) return 'Senha atual incorreta.';
      throw error;
    }
  }
  const { error } = await sb.auth.updateUser({ password: nova });
  if (error) {
    const t = `${error.code ?? ''} ${error.message}`;
    if (/same_password|different from the old/i.test(t)) return 'A nova senha precisa ser diferente da atual.';
    if (/weak_password|password should/i.test(t)) return 'Senha fraca. Use pelo menos 6 caracteres, misturando letras e números.';
    if (/reauthentication/i.test(t)) return 'Por segurança, saia e entre de novo antes de trocar a senha.';
    throw error;
  }
  const r = await sb.rpc('app_senha_trocada');
  if (!r.error && r.data) await mudarUsuario(r.data as Sessao['usuario']);
  else if (atual.usuario.trocar_senha) await mudarUsuario({ ...atual.usuario, trocar_senha: false });
  return null;
}

export async function sair() {
  if (MODO_SERVIDOR === 'supabase') await supabase().auth.signOut({ scope: 'local' }).catch(() => undefined);
  else if (atual) await postar('/auth/sair', { renovacao: atual.renovacao }).catch(() => undefined);
  await gravarMeta('sessao', null);
  publicar(null);
}

async function limparDadosLocais() {
  await db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) if (t.name !== 'meta') await t.clear();
    await db.meta.where('chave').anyOf('cursor', 'ultima_sync', 'seed_laudo_naprosa').delete();
  });
}

export const nomeApp = APP.nome;
