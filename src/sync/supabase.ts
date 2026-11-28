import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { db, gravarMeta, lerMeta } from '../db/db';
import type { Operacao } from '../db/tipos';
import type { RespostaPull, RespostaPush, SyncTransport } from './transporte';

/**
 * Conexão com o Supabase. Ligada quando VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY existem no build
 * (na Vercel: Settings → Environment Variables). A chave "anon"/"publishable" é pública por natureza;
 * a segurança fica no banco (RLS ligado em tudo, acesso só pelas funções app_*). Nunca usar a service_role aqui.
 */
export const SUPABASE_URL: string = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';
const SUPABASE_CHAVE: string = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '';
export const TEM_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_CHAVE);

/** Os tokens do Supabase ficam no IndexedDB (tabela meta), como a sessão da API própria, e não no localStorage. */
const armazenamento = {
  getItem: async (k: string) => (await lerMeta<string | null>(`sb:${k}`)) ?? null,
  setItem: (k: string, v: string) => gravarMeta(`sb:${k}`, v),
  removeItem: async (k: string) => {
    await db.meta.delete(`sb:${k}`);
  },
};

let cliente: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!TEM_SUPABASE) throw new Error('Supabase não configurado.');
  cliente ??= createClient(SUPABASE_URL, SUPABASE_CHAVE, {
    auth: { storage: armazenamento, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
  return cliente;
}

export class ErroSessaoSupabase extends Error {
  name = 'ErroSessao';
}

/** Erros de token/permissão viram "entre de novo"; o resto é tratado como falha de rede/servidor (tenta de novo). */
function falha(e: { message: string; code?: string; status?: number } | null, status?: number): never {
  const msg = e?.message ?? 'erro desconhecido';
  if (status === 401 || e?.code === '28000' || e?.code === 'PGRST301' || /jwt|sessão expirada/i.test(msg)) {
    throw new ErroSessaoSupabase('Sessão expirada. Entre de novo para sincronizar.');
  }
  throw new Error(msg);
}

export const transporteSupabase: SyncTransport = {
  async push(ops: Operacao[]): Promise<RespostaPush> {
    const p_ops = ops.map(({ op_id, tabela, registro_id, campos, hlc, versao_base }) => ({ op_id, tabela, registro_id, campos, hlc, versao_base }));
    const { data, error, status } = await supabase().rpc('app_sync_push', { p_ops });
    if (error) falha(error, status);
    return data as RespostaPush;
  },
  async pull(cursor: string | null, propriedade_id?: string): Promise<RespostaPull> {
    const { data, error, status } = await supabase().rpc('app_sync_pull', {
      p_cursor: cursor ? Number(cursor) : 0,
      p_limite: 500,
      p_propriedade: propriedade_id ?? null,
    });
    if (error) falha(error, status);
    return data as RespostaPull;
  },
};

/** Envia o arquivo inteiro da foto ao bucket privado "fotos" (nome = id da foto). Repetir é seguro (upsert). */
export async function enviarFotoSupabase(id: string, blob: Blob, tipo: string) {
  const { error } = await supabase().storage.from('fotos').upload(id, blob, { contentType: tipo, upsert: true });
  if (error) throw new Error(error.message);
}
