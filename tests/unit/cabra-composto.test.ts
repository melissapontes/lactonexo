import { beforeEach, expect, it } from 'vitest';
import { db } from '../../src/db/db';
import { adicionarAnimalNaVisita, criarVisita, examesDoAnimal, mudarEspecie, registrarTubo, rotuloComposto } from '../../src/modules/mastite/dados';
import { montarLaudo } from '../../src/modules/mastite/laudo';
import { definirSessao, salvar } from '../../src/sync/mutacoes';
import { bancoNovo } from './ajuda';

beforeEach(async () => {
  await bancoNovo();
  definirSessao('vet-1', 'org-1');
});

it('cabra entra na visita com 2 tetos (E e D); vaca continua com 4', async () => {
  const p = await salvar('propriedade', { nome: 'Sítio' });
  const cabra = await salvar('animal', { propriedade_id: p, identificacao: 'Mimosa', especie: 'cabra', ativo: true });
  const vaca = await salvar('animal', { propriedade_id: p, identificacao: '064', ativo: true });
  const v = await criarVisita(p, '2026-12-01');
  const vaCabra = await adicionarAnimalNaVisita(v, cabra);
  const vaVaca = await adicionarAnimalNaVisita(v, vaca);
  expect((await examesDoAnimal(vaCabra)).map((e) => e.posicao)).toEqual(['E', 'D']);
  expect((await examesDoAnimal(vaVaca)).map((e) => e.posicao)).toEqual(['AE', 'AD', 'PE', 'PD']);
  const laudo = await montarLaudo(v);
  expect(laudo.totais.tetos).toBe(6);
  expect(laudo.temCabra).toBe(true);
  expect(laudo.animais.map((a) => a.especie)).toEqual(['cabra', 'vaca']);
});

it('mudar a espécie troca os tetos só onde o exame ainda está em branco', async () => {
  const p = await salvar('propriedade', { nome: 'Sítio' });
  const a = await salvar('animal', { propriedade_id: p, identificacao: '7', ativo: true });
  const v1 = await criarVisita(p, '2026-11-01');
  const v2 = await criarVisita(p, '2026-12-01');
  const va1 = await adicionarAnimalNaVisita(v1, a);
  const va2 = await adicionarAnimalNaVisita(v2, a);
  const [primeiro] = await examesDoAnimal(va1);
  await salvar('exame_teto', { id: primeiro.id, cmt: '+' });
  await mudarEspecie(a, 'cabra');
  expect((await db.animal.get(a))!.especie).toBe('cabra');
  expect((await examesDoAnimal(va1)).length).toBe(4);
  expect((await examesDoAnimal(va2)).map((e) => e.posicao)).toEqual(['E', 'D']);
});

it('tubo composto guarda só os tetos escolhidos e o laudo mostra quais são', async () => {
  const p = await salvar('propriedade', { nome: 'Sítio' });
  const a = await salvar('animal', { propriedade_id: p, identificacao: '255', ativo: true });
  const v = await criarVisita(p, '2026-12-01');
  const va = await adicionarAnimalNaVisita(v, a);
  const ex = await examesDoAnimal(va);
  await registrarTubo(v, '5', [ex[0].id, ex[1].id, ex[3].id], 'composto');
  await registrarTubo(v, '6', ex.map((e) => e.id), 'composto');
  const laudo = await montarLaudo(v);
  const tetos = laudo.animais[0].linhas.map((l) => l.teto);
  expect(tetos).toContain('Composto (AE, AD, PD)');
  expect(tetos).toContain('Composto');
  expect(rotuloComposto(['E', 'D'], 2)).toBe('Composto');
});
