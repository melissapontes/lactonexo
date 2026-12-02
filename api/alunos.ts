/**
 * Função de servidor (Vercel) que cria o login de um aluno: POST /api/alunos
 *   Authorization: Bearer <token do professor logado>
 *   { propriedade_id, email, nome, senha }   (senha = senha temporária; o aluno troca no 1º acesso)
 *
 * Quem decide se pode é o BANCO (app_adicionar_aluno, chamada com o login do professor): só professor,
 * só na fazenda que ele criou. Esta função só cria o usuário no Supabase Auth quando o banco responde "criar",
 * porque criar usuário com senha exige a chave secreta, que fica só aqui (variável SUPABASE_SECRET_KEY na Vercel),
 * nunca no app.
 */

export interface Ambiente {
  url: string;
  chavePublica: string;
  chaveSecreta: string;
}

type Resposta = { status: number; corpo: Record<string, unknown> };

/** Frases do banco escritas para o usuário: podem aparecer na tela. O resto vira frase padrão. */
const FRASES = /^(Só |E-mail inválido|Aluno não)/;
const ERRO_PADRAO = 'Não foi possível adicionar o aluno agora. Tente de novo.';

export async function adicionarAluno(
  token: string,
  dados: { propriedade_id?: unknown; email?: unknown; nome?: unknown; senha?: unknown },
  amb: Ambiente,
  f: typeof fetch = fetch,
): Promise<Resposta> {
  const propriedade = typeof dados.propriedade_id === 'string' ? dados.propriedade_id : '';
  const email = typeof dados.email === 'string' ? dados.email.trim().toLowerCase() : '';
  const nome = typeof dados.nome === 'string' ? dados.nome.trim().slice(0, 120) : '';
  const senha = typeof dados.senha === 'string' ? dados.senha : '';
  if (!token) return { status: 401, corpo: { erro: 'Entre de novo para adicionar alunos.' } };
  if (!propriedade || !email) return { status: 400, corpo: { erro: 'Preencha o e-mail do aluno.' } };

  const rpc = async (): Promise<Resposta> => {
    const r = await f(`${amb.url}/rest/v1/rpc/app_adicionar_aluno`, {
      method: 'POST',
      headers: { apikey: amb.chavePublica, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_propriedade: propriedade, p_email: email }),
    });
    const corpo = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    if (r.ok) return { status: 200, corpo };
    if (r.status === 401) return { status: 401, corpo: { erro: 'Entre de novo para adicionar alunos.' } };
    const msg = typeof corpo.message === 'string' ? corpo.message : '';
    return { status: FRASES.test(msg) ? 403 : 502, corpo: { erro: FRASES.test(msg) ? msg : ERRO_PADRAO } };
  };

  // 1) O banco confere se este professor pode pôr aluno nesta fazenda (e já associa se o e-mail tem cadastro).
  const antes = await rpc();
  if (antes.status !== 200 || antes.corpo.situacao !== 'criar') return antes;

  // 2) E-mail sem cadastro: cria o login com a senha temporária. O app_metadata (só a chave secreta grava) marca
  //    o usuário como aluno que precisa trocar a senha.
  if (senha.length < 6) return { status: 400, corpo: { erro: 'A senha temporária precisa ter pelo menos 6 caracteres.' } };
  if (!amb.chaveSecreta) return { status: 500, corpo: { erro: ERRO_PADRAO } };
  const criar = await f(`${amb.url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: amb.chaveSecreta, Authorization: `Bearer ${amb.chaveSecreta}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      password: senha,
      email_confirm: true,
      user_metadata: nome ? { nome } : {},
      app_metadata: { lx_perfil: 'aluno', lx_trocar_senha: true },
    }),
  });
  if (!criar.ok) {
    const e = (await criar.json().catch(() => ({}))) as { error_code?: string; msg?: string; message?: string };
    const texto = `${e.error_code ?? ''} ${e.msg ?? ''} ${e.message ?? ''}`;
    if (/weak_password|password/i.test(texto) && !/already/i.test(texto)) {
      return { status: 400, corpo: { erro: 'Senha temporária fraca. Use pelo menos 6 caracteres, misturando letras e números.' } };
    }
    // Criado ao mesmo tempo por outro pedido: segue para associar.
    if (!/email_exists|already/i.test(texto)) return { status: 502, corpo: { erro: ERRO_PADRAO } };
  }

  // 3) Agora o e-mail tem cadastro: o banco põe o aluno no grupo da fazenda.
  const depois = await rpc();
  if (depois.status === 200) depois.corpo = { ...depois.corpo, situacao: 'criado' };
  return depois;
}

function ambiente(): Ambiente {
  const env = process.env;
  return {
    url: (env.SUPABASE_URL ?? env.VITE_SUPABASE_URL ?? '').replace(/\/$/, ''),
    chavePublica: env.SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_ANON_KEY ?? '',
    chaveSecreta: env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY ?? '',
  };
}

export async function POST(req: Request): Promise<Response> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  const dados = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const amb = ambiente();
  let r: Resposta;
  try {
    r = amb.url && amb.chavePublica ? await adicionarAluno(token, dados, amb) : { status: 500, corpo: { erro: ERRO_PADRAO } };
  } catch {
    r = { status: 502, corpo: { erro: ERRO_PADRAO } };
  }
  return new Response(JSON.stringify(r.corpo), {
    status: r.status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
