const LIGACOES = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);

/**
 * Nome de pessoa para mostrar na tela: iniciais em maiúscula ("melissa.pontes" → "Melissa Pontes",
 * "ana de souza" → "Ana de Souza"). Nome sem espaço que veio do e-mail tem "." e "_" trocados por espaço.
 * Só muda a exibição; o e-mail e o login continuam iguais.
 */
export function nomeProprio(nome: string | null | undefined): string {
  let t = (nome ?? '').trim();
  if (!t) return '';
  if (!/\s/.test(t)) t = t.replace(/[._]+/g, ' ');
  return t
    .split(/\s+/)
    .map((p, i) => {
      const min = p.toLocaleLowerCase('pt-BR');
      if (i > 0 && LIGACOES.has(min)) return min;
      return min.replace(/(^|-)(\p{L})/gu, (_, sep: string, l: string) => sep + l.toLocaleUpperCase('pt-BR'));
    })
    .join(' ');
}
