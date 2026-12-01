import type { Cmt, Especie, Tamis, Teto } from '../../db/tipos';

/** Tetos da vaca (padrão). */
export const TETOS: Teto[] = ['AE', 'AD', 'PE', 'PD'];

export const TETOS_ESPECIE: Record<Especie, Teto[]> = {
  vaca: TETOS,
  cabra: ['E', 'D'],
};

export const NOME_ESPECIE: Record<Especie, string> = { vaca: 'Vaca', cabra: 'Cabra' };

/**
 * Separa uma lista de animais por espécie (Vacas, depois Cabras), mantendo a ordem.
 * Com uma só espécie volta um grupo sem título: a lista fica como sempre foi.
 */
export function gruposPorEspecie<T>(itens: T[], especieDe: (i: T) => Especie | null | undefined): { titulo: string | null; itens: T[] }[] {
  const vacas = itens.filter((i) => (especieDe(i) ?? 'vaca') !== 'cabra');
  const cabras = itens.filter((i) => especieDe(i) === 'cabra');
  if (!vacas.length || !cabras.length) return [{ titulo: null, itens }];
  return [
    { titulo: 'Vacas', itens: vacas },
    { titulo: 'Cabras', itens: cabras },
  ];
}

/** Tetos do animal conforme a espécie (sem espécie = vaca). */
export const tetosDe = (especie?: Especie | null): Teto[] => TETOS_ESPECIE[especie ?? 'vaca'] ?? TETOS;

export const NOME_TETO: Record<Teto, string> = {
  AE: 'Anterior esquerdo',
  AD: 'Anterior direito',
  PE: 'Posterior esquerdo',
  PD: 'Posterior direito',
  E: 'Esquerdo',
  D: 'Direito',
};

export const GRAUS_CMT: Cmt[] = ['N', 'T', '+', '++', '+++', '++++'];

/** Rótulos como na Tabela 2 do laudo. */
export const ROTULO_CMT_TABELA: Record<Cmt, string> = {
  N: 'NEGATIVO',
  T: 'Traços',
  '+': '+',
  '++': '++',
  '+++': '+++',
  '++++': '++++',
};

export const ROTULO_TAMIS: Record<Tamis, string> = { negativo: 'NEGATIVO', positivo: 'POSITIVO' };

/** Como cada valor aparece na tabela por animal do laudo ("-" para negativo). */
export const IMPRESSO_CMT: Record<Cmt, string> = { N: '-', T: 'T', '+': '+', '++': '++', '+++': '+++', '++++': '++++' };
export const IMPRESSO_TAMIS: Record<Tamis, string> = { negativo: '-', positivo: '+' };

export const TEXTO_SEM_CRESCIMENTO = 'Sem crescimento';

/** Listas iniciais, exatamente como no laudo de referência. Editáveis em Configurações. */
export const MICRORGANISMOS_PADRAO = [
  'Staphylococcus aureus',
  'Staphylococcus spp.',
  'Streptococcus spp.',
  'Streptococcus aureus',
];

export const ANTIBIOTICOS_PADRAO = [
  'Tetraciclina',
  'Penicilina',
  'Amoxicilina',
  'Ciprofloxacina',
  'Ceftriaxona',
  'Amicacina',
  'Oxacilina',
];

export const CATEGORIAS_ANIMAL = ['Vaca em lactação', 'Vaca seca', 'Novilha', 'Bezerra'];
export const CATEGORIAS_CABRA = ['Cabra em lactação', 'Cabra seca', 'Cabrita'];

/** Categorias que aparecem para a espécie: as padrão da espécie e as que o vet criou. */
export function categoriasDaEspecie(nomes: string[], especie?: Especie | null): string[] {
  const outra = (especie ?? 'vaca') === 'cabra' ? CATEGORIAS_ANIMAL : CATEGORIAS_CABRA;
  return nomes.filter((n) => !outra.includes(n));
}
