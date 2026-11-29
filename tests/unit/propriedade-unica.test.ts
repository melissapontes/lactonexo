import { beforeEach, expect, it } from 'vitest';
import { db } from '../../src/db/db';
import { adicionarAnimalNaVisita, criarVisita } from '../../src/modules/mastite/dados';
import { definirSessao, salvar } from '../../src/sync/mutacoes';
import { bancoNovo } from './ajuda';

beforeEach(async () => {
  await bancoNovo();
  definirSessao('vet-1', 'org-1');
});

it('a visita só recebe animais da propriedade dela; o mesmo animal entra em várias visitas, uma vez em cada', async () => {
  const sitio = await salvar('propriedade', { nome: 'Sítio' });
  const outra = await salvar('propriedade', { nome: 'Outra' });
  const doSitio = await salvar('animal', { propriedade_id: sitio, identificacao: '02', ativo: true });
  const deFora = await salvar('animal', { propriedade_id: outra, identificacao: '02', ativo: true });
  const v1 = await criarVisita(sitio, '2026-11-01');
  const v2 = await criarVisita(sitio, '2026-11-29');

  await expect(adicionarAnimalNaVisita(v1, deFora)).rejects.toThrow('outra propriedade');
  const a = await adicionarAnimalNaVisita(v1, doSitio);
  expect(await adicionarAnimalNaVisita(v1, doSitio)).toBe(a);
  const b = await adicionarAnimalNaVisita(v2, doSitio);
  expect(b).not.toBe(a);
  expect((await db.animal.get(doSitio))!.identificacao).toBe('02');
});
