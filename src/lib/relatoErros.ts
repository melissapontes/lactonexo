import { supabase } from '../sync/supabase';

/**
 * Relato de erros para diagnóstico. O usuário nunca vê o detalhe técnico: o erro fica guardado no
 * aparelho e vai para a tabela erro_app do Supabase quando houver sinal e login.
 * A mesma chave é usada pelo index.html quando o app nem chega a abrir.
 */
const CHAVE = 'lactonexo:erros';
const MAX = 20;

export interface RelatoErro {
  quando: string;
  onde: string;
  erro: string;
  pilha?: string;
  navegador: string;
  versao: string;
}

function ler(): RelatoErro[] {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) ?? '[]') as unknown;
    return Array.isArray(v) ? (v as RelatoErro[]) : [];
  } catch {
    return [];
  }
}

function gravar(lista: RelatoErro[]) {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(lista.slice(-MAX)));
  } catch {
    /* sem espaço: ignora */
  }
}

export function registrarErro(e: unknown, extra?: string) {
  const erro = e instanceof Error ? e : new Error(typeof e === 'string' ? e : JSON.stringify(e));
  console.error('[LactoNexo]', erro);
  const lista = ler();
  const texto = `${erro.name}: ${erro.message}`;
  // O mesmo erro repetido em sequência conta uma vez.
  if (lista.at(-1)?.erro === texto && lista.at(-1)?.onde === location.pathname) return;
  lista.push({
    quando: new Date().toISOString(),
    onde: location.pathname,
    erro: texto,
    pilha: [erro.stack, extra].filter(Boolean).join('\n---\n').slice(0, 8000),
    navegador: navigator.userAgent,
    versao: __APP_VERSAO__,
  });
  gravar(lista);
}

let enviando = false;
/** Manda os relatos guardados. Falhou (sem sinal, função ainda não instalada no banco)? Fica para a próxima. */
export async function enviarErros() {
  if (enviando || !navigator.onLine) return;
  const lista = ler();
  if (!lista.length) return;
  enviando = true;
  try {
    let enviados = 0;
    for (const r of lista) {
      const { error } = await supabase().rpc('app_registrar_erro', { p: r });
      if (error) break;
      enviados++;
    }
    if (enviados) gravar(ler().slice(enviados));
  } catch {
    /* tenta depois */
  } finally {
    enviando = false;
  }
}

/** Erros fora das telas (promessas, scripts) também são guardados, sem nada na tela. */
export function ouvirErrosGlobais() {
  window.addEventListener('error', (ev) => {
    if (ev.error) registrarErro(ev.error);
  });
  window.addEventListener('unhandledrejection', (ev) => {
    // Falha de rede na sincronização é esperada no campo; não é erro do app.
    const r = ev.reason as { name?: string; message?: string } | undefined;
    if (r && /Failed to fetch|NetworkError|Load failed|ErroSessao/i.test(`${r.name} ${r.message}`)) return;
    registrarErro(ev.reason);
  });
}
