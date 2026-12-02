import { writeFileSync } from 'node:fs';
import { beforeEach, expect, it } from 'vitest';
import { adicionarAnimalNaVisita, criarVisita, definirCultura, examesDoAnimal, itemPorNome, registrarTubo } from '../../src/modules/mastite/dados';
import { montarLaudo } from '../../src/modules/mastite/laudo';
import { gerarPdfLaudo, textoOrigem } from '../../src/modules/mastite/pdf';
import { definirSessao, salvar } from '../../src/sync/mutacoes';
import { bancoNovo } from './ajuda';

beforeEach(async () => {
  await bancoNovo();
  definirSessao('vet-1', 'org-1');
});

const ler = (blob: Blob) =>
  new Promise<Uint8Array>((ok) => {
    const r = new FileReader();
    r.onload = () => ok(new Uint8Array(r.result as ArrayBuffer));
    r.readAsArrayBuffer(blob);
  });

/** Visita com 2 vacas e 2 cabras (vacas e cabras intercaladas), tubos, culturas e antibiograma. */
async function visitaMista() {
  const p = await salvar('propriedade', { nome: 'Sítio Exemplo', municipio: 'Queimadas', uf: 'PB' });
  const v = await criarVisita(p, '2026-12-01');
  const animais: [string, 'vaca' | 'cabra'][] = [['255', 'vaca'], ['Mimosa', 'cabra'], ['064', 'vaca'], ['Estrela', 'cabra']];
  const ex: Record<string, Awaited<ReturnType<typeof examesDoAnimal>>> = {};
  for (const [nome, especie] of animais) {
    const a = await salvar('animal', { propriedade_id: p, identificacao: nome, especie, ativo: true });
    ex[nome] = await examesDoAnimal(await adicionarAnimalNaVisita(v, a));
    for (const e of ex[nome]) await salvar('exame_teto', { id: e.id, tamis: 'negativo', cmt: 'N' });
  }
  await salvar('exame_teto', { id: ex['064'][1].id, cmt: '++++' });
  await salvar('exame_teto', { id: ex.Mimosa[0].id, tamis: 'positivo', cmt: '+++' });
  const sa = await itemPorNome('microrganismo', 'Staphylococcus aureus');
  const t1 = await registrarTubo(v, '1', [ex['064'][1].id], 'teto');
  await definirCultura(t1.id!, [sa], false);
  const t3 = await registrarTubo(v, '3', [ex['255'][0].id, ex['255'][1].id, ex['255'][3].id], 'composto');
  await definirCultura(t3.id!, [], true);
  const t4 = await registrarTubo(v, '4', [ex.Mimosa[0].id], 'teto');
  await definirCultura(t4.id!, [sa], false);
  const t5 = await registrarTubo(v, '5', ex.Estrela.map((e) => e.id), 'composto');
  await definirCultura(t5.id!, [], true);
  const ab = await salvar('antibiograma', { visita_id: v, rotulo_microrganismo: 'Staphylococcus aureus', data: '2026-12-01' });
  await salvar('antibiograma_amostra', { antibiograma_id: ab, amostra_id: t4.id! });
  await salvar('antibiograma_resultado', { antibiograma_id: ab, antibiotico_id: await itemPorNome('antibiotico', 'Penicilina'), resultado: 'Resistente', ordem: 1 });
  return v;
}

it('laudo separado por espécie: vacas e cabras cada uma com suas tabelas e antibiogramas', async () => {
  const l = await montarLaudo(await visitaMista());
  expect(l.secoes.map((s) => s.especie)).toEqual(['vaca', 'cabra']);
  const [vacas, cabras] = l.secoes;
  expect(vacas.animais.map((a) => a.identificacao)).toEqual(['255', '064']);
  expect(cabras.animais.map((a) => a.identificacao)).toEqual(['Mimosa', 'Estrela']);
  expect(vacas.tabela1.total).toBe(8);
  expect(cabras.tabela1.total).toBe(4);
  expect(cabras.tabela1.linhas[1].n).toBe(1);
  // Cada resultado da cultura diz de que tubos vem.
  expect(vacas.tabela3.linhas.map((x) => x.rotulo)).toEqual(['Staphylococcus aureus', 'Sem crescimento']);
  expect(vacas.tabela3.tubos).toEqual([['1'], ['3']]);
  expect(cabras.tabela3.tubos).toEqual([['4'], ['5']]);
  // Antibiograma vai para a espécie do animal e diz animal, tubo e teto.
  expect(vacas.antibiogramas).toHaveLength(0);
  expect(cabras.antibiogramas).toHaveLength(1);
  expect(textoOrigem(cabras.antibiogramas[0].origens)).toBe('Animal Mimosa: tubo 4 (E)');
});

it('PDF do laudo misto: seções VACAS e CABRAS, tabelas numeradas em sequência e sem palavra cortada', async () => {
  const l = await montarLaudo(await visitaMista());
  if (process.env.SALVAR_PDF_MISTO) writeFileSync(process.env.SALVAR_PDF_MISTO, await ler(gerarPdfLaudo(l, { comprimir: false })));
  const texto = new TextDecoder('latin1').decode(await ler(gerarPdfLaudo(l, { comprimir: false, fonteDoModelo: false })));
  for (const t of ['VACAS', 'CABRAS', 'Tabela 1:', 'Tabela 4:', 'Tabela 6:', 'de 2 vacas em lacta', 'de 2 cabras em lacta', 'Animal Mimosa: tubo 4 \\(E\\)', '(Composto) Tj', '\\(AE, AD, PD\\)'])
    expect(texto).toContain(t);
  expect(texto).not.toContain('(Compo) Tj');
});
