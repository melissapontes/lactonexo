import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { gerarHashSenha } from '../src/auth';
import { criarApp } from '../src/app';
import { migrar } from '../src/db';
import { garantirCatalogoServidor } from '../src/catalogo';
import { enviarAvisos, inscrever } from '../src/push';
import { config } from '../src/config';
import { idRegraPadrao } from '../../src/modules/mastite/regras-padrao';

/**
 * Testes do servidor contra um PostgreSQL real.
 * DATABASE_URL_TESTE aponta para um servidor; o banco "lactonexo_teste" é recriado a cada execução.
 */
const base = process.env.DATABASE_URL_TESTE;
const d = base ? describe : describe.skip;

let db: pg.Pool;
let org: string;
let vetA: string;
let vetB: string;
let vetC: string; // sem acesso
let admin: string;
let prop: string;

let hlcN = 0;
const hlc = (ms: number, disp = 'a') => `${String(ms).padStart(15, '0')}-${String(hlcN++ % 99999).padStart(5, '0')}-${disp}`;
const op = (tabela: string, registro_id: string, campos: Record<string, unknown>, h: string, versao_base = 0) => ({
  op_id: randomUUID(), tabela, registro_id, campos: { id: registro_id, ...campos }, hlc: h, versao_base,
});
const push = async (u: string, ops: unknown[]) => (await db.query('select sync_push($1, $2) r', [u, JSON.stringify(ops)])).rows[0].r;
const pull = async (u: string, cursor = 0, p: string | null = null) => (await db.query('select sync_pull($1, $2, 500, $3) r', [u, cursor, p])).rows[0].r;
const versao = async (t: string, id: string) => Number((await db.query(`select versao from ${t} where id = $1`, [id])).rows[0].versao);

d('sync no servidor', () => {
  beforeAll(async () => {
    const adminDb = new pg.Pool({ connectionString: base });
    await adminDb.query('drop database if exists lactonexo_teste with (force)');
    await adminDb.query('create database lactonexo_teste');
    await adminDb.end();
    const url = new URL(base!);
    url.pathname = '/lactonexo_teste';
    db = new pg.Pool({ connectionString: url.toString() });
    await migrar(db);
    org = (await db.query(`insert into organizacao (nome) values ('Teste') returning id`)).rows[0].id;
    const criar = async (nome: string, perfil: string) => {
      const id = randomUUID();
      await db.query(
        `insert into usuario (id, organizacao_id, nome, email, perfil, senha_hash) values ($1,$2,$3,$4,$5,$6)`,
        [id, org, nome, `${nome}@teste.br`, perfil, await gerarHashSenha('senha-forte-123')],
      );
      return id;
    };
    vetA = await criar('ana', 'veterinario');
    vetB = await criar('beto', 'veterinario');
    vetC = await criar('caio', 'veterinario');
    admin = await criar('admin', 'admin');
  });

  afterAll(async () => {
    await db?.end();
  });

  beforeEach(async () => {
    prop = randomUUID();
    await push(admin, [op('propriedade', prop, { nome: 'Logradouro' }, hlc(1, 'adm'))]);
    for (const u of [vetA, vetB]) await push(admin, [op('atribuicao', randomUUID(), { usuario_id: u, propriedade_id: prop }, hlc(1, 'adm'))]);
  });

  async function exameNovo() {
    const visita = randomUUID(), animal = randomUUID(), va = randomUUID(), ex = randomUUID();
    const r = await push(vetA, [
      op('animal', animal, { propriedade_id: prop, identificacao: '064', ativo: true }, hlc(10)),
      op('visita', visita, { propriedade_id: prop, data: '2026-09-29', status: 'em_campo' }, hlc(10)),
      op('visita_animal', va, { visita_id: visita, animal_id: animal, ordem: 1 }, hlc(10)),
      op('exame_teto', ex, { visita_animal_id: va, posicao: 'AE', linha: 1, tamis: null, cmt: null }, hlc(10)),
    ]);
    expect(r.rejeitadas).toEqual([]);
    return { visita, animal, va, ex, versao: await versao('exame_teto', ex) };
  }

  it('aplica um lote e é idempotente ao reenviar', async () => {
    const animal = randomUUID();
    const o = op('animal', animal, { propriedade_id: prop, identificacao: 'Maravilha 262', ativo: true }, hlc(5));
    const r1 = await push(vetA, [o]);
    const r2 = await push(vetA, [o]);
    expect(r1.aceitas).toEqual([o.op_id]);
    expect(r2.aceitas).toEqual([o.op_id]);
    const linhas = await db.query('select identificacao, propriedade_id, atualizado_por from animal where id = $1', [animal]);
    expect(linhas.rows).toEqual([{ identificacao: 'Maravilha 262', propriedade_id: prop, atualizado_por: vetA }]);
    expect((await db.query('select count(*)::int n from sync_operacao where op_id = $1', [o.op_id])).rows[0].n).toBe(1);
  });

  it('filhas herdam a propriedade e filho antes do pai é adiado', async () => {
    const { ex } = await exameNovo();
    expect((await db.query('select propriedade_id from exame_teto where id = $1', [ex])).rows[0].propriedade_id).toBe(prop);
    const orfa = op('exame_teto', randomUUID(), { visita_animal_id: randomUUID(), linha: 1 }, hlc(11));
    const r = await push(vetA, [orfa]);
    expect(r.adiadas).toEqual([orfa.op_id]);
  });

  it('animal e visita têm uma só propriedade; a visita só recebe animais dela; o animal pode estar em várias visitas', async () => {
    const { animal, visita } = await exameNovo();
    // Mudar a propriedade depois de criado não tem efeito.
    const outra = randomUUID();
    await push(vetA, [op('propriedade', outra, { nome: 'Outra' }, hlc(20))]);
    await push(vetA, [op('animal', animal, { propriedade_id: outra }, hlc(21)), op('visita', visita, { propriedade_id: outra }, hlc(21))]);
    expect((await db.query('select propriedade_id from animal where id = $1', [animal])).rows[0].propriedade_id).toBe(prop);
    expect((await db.query('select propriedade_id from visita where id = $1', [visita])).rows[0].propriedade_id).toBe(prop);
    // Animal de outra fazenda não entra nesta visita.
    const deFora = randomUUID();
    await push(vetA, [op('animal', deFora, { propriedade_id: outra, identificacao: '02', ativo: true }, hlc(22))]);
    const errado = op('visita_animal', randomUUID(), { visita_id: visita, animal_id: deFora, ordem: 2 }, hlc(23));
    const r = await push(vetA, [errado]);
    expect(r.rejeitadas.map((x: { op_id: string }) => x.op_id)).toEqual([errado.op_id]);
    // O mesmo animal numa segunda visita da mesma fazenda: aceito.
    const visita2 = randomUUID();
    const r2 = await push(vetA, [
      op('visita', visita2, { propriedade_id: prop, data: '2026-10-29', status: 'em_campo' }, hlc(24)),
      op('visita_animal', randomUUID(), { visita_id: visita2, animal_id: animal, ordem: 1 }, hlc(24)),
    ]);
    expect(r2.rejeitadas).toEqual([]);
  });

  it('antibiograma sem microrganismo e sem amostra é aceito', async () => {
    const { visita } = await exameNovo();
    const ab = randomUUID();
    const r = await push(vetA, [op('antibiograma', ab, { visita_id: visita, rotulo_microrganismo: '' }, hlc(30))]);
    expect(r.rejeitadas).toEqual([]);
    expect((await db.query('select rotulo_microrganismo from antibiograma where id = $1', [ab])).rows[0].rotulo_microrganismo).toBe('');
  });

  it('vet sem atribuição é recusado e não enxerga a propriedade', async () => {
    const o = op('animal', randomUUID(), { propriedade_id: prop, identificacao: 'X', ativo: true }, hlc(12));
    const r = await push(vetC, [o]);
    expect(r.rejeitadas[0]).toMatchObject({ op_id: o.op_id, motivo: 'Sem permissão nesta propriedade' });
    const p = await pull(vetC);
    expect(p.mudancas.filter((m: { tabela: string }) => m.tabela === 'propriedade')).toEqual([]);
  });

  it('pull traz só o que o vet pode ver, sem hash de senha, e avança o cursor', async () => {
    await exameNovo();
    const p = await pull(vetA);
    const tabelas = new Set(p.mudancas.map((m: { tabela: string }) => m.tabela));
    expect(tabelas).toContain('exame_teto');
    expect(JSON.stringify(p)).not.toContain('senha_hash');
    const p2 = await pull(vetA, Number(p.cursor));
    expect(p2.mudancas).toEqual([]);
  });

  it('dois vets offline no mesmo campo clínico: vence o mais recente e o outro vira conflito', async () => {
    const { ex, versao: base0 } = await exameNovo();
    // Ambos baixaram a versão base0 e editaram o CMT sem sinal.
    await push(vetA, [op('exame_teto', ex, { cmt: '++' }, hlc(100, 'ana'), base0)]);
    await push(vetB, [op('exame_teto', ex, { cmt: '+++' }, hlc(200, 'beto'), base0)]);
    expect((await db.query('select cmt from exame_teto where id = $1', [ex])).rows[0].cmt).toBe('+++');
    const c = (await db.query('select * from conflito where registro_id = $1', [ex])).rows;
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ campo: 'cmt', valor_vencedor: '+++', valor_perdedor: '++', autor_vencedor: vetB, autor_perdedor: vetA, status: 'pendente', propriedade_id: prop });
    const aud = (await db.query(`select valor_novo, aplicado from auditoria where registro_id = $1 and campo = 'cmt' order by id`, [ex])).rows;
    expect(aud.map((a) => [a.valor_novo, a.aplicado])).toEqual([[null, true], ['++', true], ['+++', true]]);
    // Os dois vets recebem o conflito no pull.
    for (const u of [vetA, vetB]) {
      expect((await pull(u)).mudancas.some((m: { tabela: string }) => m.tabela === 'conflito')).toBe(true);
    }
  });

  it('edição mais antiga que chega depois não sobrescreve, mas fica registrada como conflito', async () => {
    const { ex, versao: base0 } = await exameNovo();
    await push(vetB, [op('exame_teto', ex, { tamis: 'positivo' }, hlc(300, 'beto'), base0)]);
    await push(vetA, [op('exame_teto', ex, { tamis: 'negativo' }, hlc(250, 'ana'), base0)]);
    expect((await db.query('select tamis from exame_teto where id = $1', [ex])).rows[0].tamis).toBe('positivo');
    const c = (await db.query('select valor_vencedor, valor_perdedor from conflito where registro_id = $1', [ex])).rows;
    expect(c).toEqual([{ valor_vencedor: 'positivo', valor_perdedor: 'negativo' }]);
  });

  it('campos diferentes do mesmo registro: os dois valem, sem conflito', async () => {
    const { ex, versao: base0 } = await exameNovo();
    await push(vetA, [op('exame_teto', ex, { tamis: 'negativo' }, hlc(400, 'ana'), base0)]);
    await push(vetB, [op('exame_teto', ex, { cmt: 'T' }, hlc(401, 'beto'), base0)]);
    expect((await db.query('select tamis, cmt from exame_teto where id = $1', [ex])).rows[0]).toEqual({ tamis: 'negativo', cmt: 'T' });
    expect((await db.query('select count(*)::int n from conflito where registro_id = $1', [ex])).rows[0].n).toBe(0);
  });

  it('o mesmo vet em dois aparelhos não gera conflito', async () => {
    const { ex, versao: base0 } = await exameNovo();
    await push(vetA, [op('exame_teto', ex, { cmt: '+' }, hlc(500, 'cel'), base0)]);
    await push(vetA, [op('exame_teto', ex, { cmt: '++' }, hlc(501, 'tablet'), base0)]);
    expect((await db.query('select count(*)::int n from conflito where registro_id = $1', [ex])).rows[0].n).toBe(0);
  });

  it('exclusão contra edição concorrente de outra pessoa: a edição vence', async () => {
    const { animal } = await exameNovo();
    const b = await versao('animal', animal);
    await push(vetB, [op('animal', animal, { raca: 'Girolando' }, hlc(600, 'beto'), b)]);
    await push(vetA, [op('animal', animal, { excluido_em: '2026-11-27T10:00:00Z' }, hlc(601, 'ana'), b)]);
    const a = (await db.query('select raca, excluido_em from animal where id = $1', [animal])).rows[0];
    expect(a).toEqual({ raca: 'Girolando', excluido_em: null });
    expect((await db.query(`select campo from conflito where registro_id = $1`, [animal])).rows).toEqual([{ campo: 'excluido_em' }]);
  });

  it('vet que cria uma propriedade ganha acesso a ela', async () => {
    const nova = randomUUID();
    const r = await push(vetC, [op('propriedade', nova, { nome: 'Sítio do Caio' }, hlc(700, 'caio'))]);
    expect(r.rejeitadas).toEqual([]);
    const p = await pull(vetC);
    expect(p.mudancas.some((m: { tabela: string; registro: { id: string } }) => m.tabela === 'propriedade' && m.registro.id === nova)).toBe(true);
  });

  it('aluno: só professor dá acesso a aluno; aluno não dá acesso a ninguém nem vira professor', async () => {
    const aluno = randomUUID();
    await db.query(`insert into usuario (id, organizacao_id, nome, email, perfil) values ($1,$2,'duda','duda@teste.br','aluno')`, [aluno, org]);
    const sitio = randomUUID();
    expect((await push(vetC, [op('propriedade', sitio, { nome: 'Sítio C' }, hlc(1000, 'caio'))])).rejeitadas).toEqual([]);
    // Vet dono, mas não professor: não põe aluno.
    const r1 = await push(vetC, [op('atribuicao', randomUUID(), { usuario_id: aluno, propriedade_id: sitio }, hlc(1001, 'caio'))]);
    expect(r1.rejeitadas[0].motivo).toBe('Sem permissão para dar acesso a esta pessoa');
    // Professor dono põe.
    await db.query('update usuario set professor = true where id = $1', [vetC]);
    expect((await push(vetC, [op('atribuicao', randomUUID(), { usuario_id: aluno, propriedade_id: sitio }, hlc(1002, 'caio'))])).rejeitadas).toEqual([]);
    // Aluno não cadastra propriedade.
    const dela = randomUUID();
    const r2 = await push(aluno, [op('propriedade', dela, { nome: 'Sítio D' }, hlc(1003, 'duda'))]);
    expect(r2.rejeitadas[0].motivo).toBe('Aluno não cadastra propriedade');
    // Aluno na fazenda do professor não dá acesso a ninguém (nem é dono).
    const r3 = await push(aluno, [op('atribuicao', randomUUID(), { usuario_id: vetA, propriedade_id: sitio }, hlc(1004, 'duda'))]);
    expect(r3.rejeitadas).toHaveLength(1);
    // Aluno cadastra animal na fazenda em que está e exclui o que cadastrou, mas não o do professor.
    const doAluno = randomUUID(), doProf = randomUUID(), doVet = randomUUID();
    expect((await push(aluno, [op('animal', doAluno, { propriedade_id: sitio, identificacao: '10', ativo: true }, hlc(1006, 'duda'))])).rejeitadas).toEqual([]);
    expect((await push(vetC, [op('animal', doProf, { propriedade_id: sitio, identificacao: '11', ativo: true }, hlc(1007, 'caio'))])).rejeitadas).toEqual([]);
    const apagar = async (u: string, id: string, h: string) =>
      (await push(u, [op('animal', id, { excluido_em: new Date().toISOString() }, h, await versao('animal', id))])).rejeitadas;
    expect((await apagar(aluno, doProf, hlc(1008, 'duda')))[0].motivo).toBe('Você só exclui o que cadastrou');
    expect(await apagar(aluno, doAluno, hlc(1009, 'duda'))).toEqual([]);
    // Professor exclui o que aluno ou vet cadastrou no que ele vê, mas não o de outro professor.
    const doAluno2 = randomUUID();
    expect((await push(aluno, [op('animal', doAluno2, { propriedade_id: sitio, identificacao: '12', ativo: true }, hlc(1010, 'duda'))])).rejeitadas).toEqual([]);
    expect(await apagar(vetC, doAluno2, hlc(1011, 'caio'))).toEqual([]);
    await push(vetC, [op('atribuicao', randomUUID(), { usuario_id: vetA, propriedade_id: sitio }, hlc(1012, 'caio'))]);
    expect((await push(vetA, [op('animal', doVet, { propriedade_id: sitio, identificacao: '13', ativo: true }, hlc(1013))])).rejeitadas).toEqual([]);
    expect(await apagar(vetC, doVet, hlc(1014, 'caio'))).toEqual([]);
    await db.query('update usuario set professor = true where id = $1', [vetA]);
    expect((await apagar(vetA, doProf, hlc(1015)))[0].motivo).toBe('Você só exclui o que cadastrou');
    await db.query('update usuario set professor = false where id = $1', [vetA]);
    // A fazenda inteira só quem criou exclui (nem professor exclui a de outra pessoa).
    await db.query('update usuario set professor = true where id = $1', [vetA]);
    const delaC = randomUUID();
    expect((await push(vetB, [op('propriedade', delaC, { nome: 'Sítio B' }, hlc(1016, 'beto'))])).rejeitadas).toEqual([]);
    await push(vetB, [op('atribuicao', randomUUID(), { usuario_id: vetA, propriedade_id: delaC }, hlc(1017, 'beto'))]);
    const rp = await push(vetA, [op('propriedade', delaC, { excluido_em: new Date().toISOString() }, hlc(1018), await versao('propriedade', delaC))]);
    expect(rp.rejeitadas[0].motivo).toBe('Você só exclui o que cadastrou');
    expect((await push(vetB, [op('propriedade', delaC, { excluido_em: new Date().toISOString() }, hlc(1019, 'beto'), await versao('propriedade', delaC))])).rejeitadas).toEqual([]);
    await db.query('update usuario set professor = false where id = $1', [vetA]);
    // Nem o admin muda professor/perfil pelo aparelho.
    await push(admin, [op('usuario', vetA, { professor: true, perfil: 'admin' }, hlc(1005, 'adm'))]);
    const u = await db.query('select professor, perfil from usuario where id = $1', [vetA]);
    expect(u.rows).toEqual([{ professor: false, perfil: 'veterinario' }]);
    await db.query('update usuario set professor = false where id = $1', [vetC]);
  });

  it('vet não altera usuários nem atribuições', async () => {
    const r = await push(vetA, [op('atribuicao', randomUUID(), { usuario_id: vetA, propriedade_id: randomUUID() }, hlc(800))]);
    expect(r.rejeitadas).toHaveLength(1);
  });

  it('grupo de trabalho: quem cria é dono; só o dono dá acesso e exclui; admin não vê propriedade dos outros', async () => {
    const minha = randomUUID();
    expect((await push(vetC, [op('propriedade', minha, { nome: 'Sítio do Caio' }, hlc(900, 'caio'))])).rejeitadas).toEqual([]);
    const dono = await db.query('select usuario_id, papel from atribuicao where propriedade_id = $1 and excluido_em is null', [minha]);
    expect(dono.rows).toEqual([{ usuario_id: vetC, papel: 'dono' }]);
    // Nem o admin nem outro vet enxergam.
    for (const u of [admin, vetA]) {
      const p = await pull(u);
      expect(p.mudancas.some((m: { registro: { id: string } }) => m.registro.id === minha)).toBe(false);
    }
    // Membro (vetA, na propriedade do admin) não dá acesso a ninguém nem exclui a propriedade.
    const r1 = await push(vetA, [op('atribuicao', randomUUID(), { usuario_id: vetC, propriedade_id: prop }, hlc(901))]);
    expect(r1.rejeitadas[0].motivo).toBe('Só o responsável pela propriedade altera quem tem acesso');
    const r2 = await push(vetA, [op('propriedade', prop, { excluido_em: new Date().toISOString() }, hlc(902), await versao('propriedade', prop))]);
    expect(r2.rejeitadas[0].motivo).toBe('Você só exclui o que cadastrou');
    // O dono dá acesso: o novo membro passa a ver e a cadastrar.
    expect((await push(vetC, [op('atribuicao', randomUUID(), { usuario_id: vetA, propriedade_id: minha, papel: 'dono' }, hlc(903, 'caio'))])).rejeitadas).toEqual([]);
    const papel = await db.query('select papel from atribuicao where propriedade_id = $1 and usuario_id = $2', [minha, vetA]);
    expect(papel.rows).toEqual([{ papel: 'membro' }]);
    const vaca = randomUUID();
    const r3 = await push(vetA, [op('animal', vaca, { propriedade_id: minha, identificacao: 'Mimosa', ativo: true }, hlc(904))]);
    expect(r3.rejeitadas).toEqual([]);
    // Cada um só exclui o que cadastrou: o dono (vetC) não exclui o animal do vetA; o vetA exclui.
    const r4 = await push(vetC, [op('animal', vaca, { excluido_em: new Date().toISOString() }, hlc(905, 'caio'), await versao('animal', vaca))]);
    expect(r4.rejeitadas[0].motivo).toBe('Você só exclui o que cadastrou');
    const visita = randomUUID();
    expect((await push(vetC, [op('visita', visita, { propriedade_id: minha, data: '2026-11-28', status: 'em_campo' }, hlc(907, 'caio'))])).rejeitadas).toEqual([]);
    const r6 = await push(vetA, [op('visita', visita, { excluido_em: new Date().toISOString() }, hlc(908), await versao('visita', visita))]);
    expect(r6.rejeitadas[0].motivo).toBe('Você só exclui o que cadastrou');
    expect((await push(vetA, [op('animal', vaca, { excluido_em: new Date().toISOString() }, hlc(909), await versao('animal', vaca))])).rejeitadas).toEqual([]);
    expect((await push(vetC, [op('visita', visita, { excluido_em: new Date().toISOString() }, hlc(910, 'caio'), await versao('visita', visita))])).rejeitadas).toEqual([]);
  });

  it('"Baixar para visita" traz a propriedade inteira, mesmo com cursor antigo', async () => {
    await exameNovo();
    const p = await pull(vetA, 0, prop);
    const tabelas = new Set(p.mudancas.map((m: { tabela: string }) => m.tabela));
    expect([...tabelas]).toEqual(expect.arrayContaining(['propriedade', 'animal', 'visita', 'visita_animal', 'exame_teto']));
    expect(tabelas.has('usuario')).toBe(false);
  });

  it('regras padrão têm os mesmos ids do app; só admin altera; vet grava a resposta à sugestão', async () => {
    await garantirCatalogoServidor(db, org);
    const idRegra = idRegraPadrao('cmt_consecutivo');
    expect((await db.query('select tipo, parametros from regra where id = $1', [idRegra])).rows[0]).toEqual({
      tipo: 'cmt_consecutivo',
      parametros: { grau_minimo: '++', visitas: 2 },
    });
    const negado = await push(vetA, [op('regra', idRegra, { ativa: false }, hlc(50), 1)]);
    expect(negado.rejeitadas).toHaveLength(1);
    const ok = await push(admin, [op('regra', idRegra, { parametros: { grau_minimo: '+++', visitas: 3 } }, hlc(51, 'adm'), 1)]);
    expect(ok.rejeitadas).toEqual([]);

    const { animal, visita } = await exameNovo();
    const alerta = randomUUID();
    const campos = { regra_id: idRegra, animal_id: animal, visita_id: visita, mensagem: 'Teto AE', status: 'dispensado' };
    // Os dois vets respondem a mesma sugestão offline (mesmo id): não duplica.
    expect((await push(vetA, [op('alerta', alerta, campos, hlc(60))])).rejeitadas).toEqual([]);
    expect((await push(vetB, [op('alerta', alerta, { ...campos, status: 'conduta_registrada' }, hlc(61, 'b'))])).rejeitadas).toEqual([]);
    const linhas = (await db.query('select status from alerta where id = $1', [alerta])).rows;
    expect(linhas).toEqual([{ status: 'conduta_registrada' }]);
  });

  it('avisos por push: revisita, cultura de outra pessoa e laudo pendente; uma vez por usuário; inscrição morta sai', async () => {
    const { animal, visita, va, ex } = await exameNovo();
    const amostra = randomUUID();
    await push(vetA, [
      op('conduta', randomUUID(), { visita_animal_id: va, tipo: 'revisita', data_revisita: '2026-10-05' }, hlc(70)),
      op('amostra', amostra, { visita_id: visita, numero_tubo: '1', tipo: 'teto' }, hlc(70)),
      op('amostra_origem', randomUUID(), { amostra_id: amostra, exame_teto_id: ex }, hlc(70)),
    ]);
    // Resultado lançado pelo admin (laboratório): avisa os vets da propriedade.
    await push(admin, [op('cultura', randomUUID(), { amostra_id: amostra, sem_crescimento: true, criado_em: new Date().toISOString() }, hlc(71, 'adm'))]);

    const eps = { a1: `https://push.exemplo/a1-${randomUUID()}`, a2: `https://push.exemplo/a2-${randomUUID()}`, b: `https://push.exemplo/b-${randomUUID()}` };
    await inscrever(db, vetA, { endpoint: eps.a1, keys: { p256dh: 'k', auth: 'a' } });
    await inscrever(db, vetA, { endpoint: eps.a2, keys: { p256dh: 'k', auth: 'a' } });
    await inscrever(db, vetB, { endpoint: eps.b, keys: { p256dh: 'k', auth: 'a' } });
    await expect(inscrever(db, vetA, { endpoint: 'http://inseguro', keys: { p256dh: 'k', auth: 'a' } })).rejects.toThrow();

    const enviadas: { endpoint: string; titulo: string; corpo: string; url: string }[] = [];
    const enviar = async (i: { endpoint: string }, m: { titulo: string; corpo: string; url: string }) => {
      if (i.endpoint === eps.a2) throw Object.assign(new Error('Gone'), { statusCode: 410 });
      enviadas.push({ endpoint: i.endpoint, ...m });
    };
    await enviarAvisos(db, enviar, '2026-10-05');
    const desta = (ep: string) => enviadas.filter((e) => e.endpoint === ep && (e.url.includes(visita) || e.url.includes(animal)));
    expect(desta(eps.a1).map((e) => e.titulo).sort()).toEqual([
      'LactoNexo: Laudo pendente de envio',
      'LactoNexo: Resultado de cultura disponível',
      'LactoNexo: Revisita hoje',
    ]);
    expect(desta(eps.a1).find((e) => e.titulo.includes('Revisita'))).toMatchObject({ corpo: '064 · Logradouro', url: `/animais/${animal}` });
    expect(desta(eps.b)).toHaveLength(3);
    // Inscrição que o navegador descartou (410) é removida.
    expect((await db.query('select 1 from push_inscricao where endpoint = $1', [eps.a2])).rowCount).toBe(0);

    // Segunda rodada: nada repete.
    enviadas.length = 0;
    await enviarAvisos(db, enviar, '2026-10-05');
    expect(desta(eps.a1)).toEqual([]);
  });

  describe('API HTTP', () => {
    type Tokens = { acesso: string; renovacao: string; usuario: { id: string; perfil: string } };
    const app = () => criarApp(db);
    const json = (b: unknown) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });

    it('login, push com token, renovação com rotação e recusa sem token', async () => {
      const ruim = await app().request('/api/auth/entrar', json({ email: 'ana@teste.br', senha: 'errada' }));
      expect(ruim.status).toBe(401);
      const r = await app().request('/api/auth/entrar', json({ email: 'ANA@teste.br', senha: 'senha-forte-123' }));
      expect(r.status).toBe(200);
      const t = (await r.json()) as Tokens;
      expect(t.usuario).toMatchObject({ id: vetA, perfil: 'veterinario' });

      expect((await app().request('/api/sync/pull', json({ cursor: null }))).status).toBe(401);
      const ok = await app().request('/api/sync/pull', { ...json({ cursor: null }), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t.acesso}` } });
      expect(ok.status).toBe(200);

      const n = await app().request('/api/auth/renovar', json({ renovacao: t.renovacao }));
      expect(n.status).toBe(200);
      const repetida = await app().request('/api/auth/renovar', json({ renovacao: t.renovacao }));
      expect(repetida.status).toBe(401);
    });

    it('rotas de push: sem chaves VAPID responde 503; com chaves, inscreve com login', async () => {
      const t = (await (await app().request('/api/auth/entrar', json({ email: 'ana@teste.br', senha: 'senha-forte-123' }))).json()) as Tokens;
      const h = { 'Content-Type': 'application/json', Authorization: `Bearer ${t.acesso}` };
      expect((await app().request('/api/push/chave')).status).toBe(401);
      config.vapidPublica = '';
      expect((await app().request('/api/push/chave', { headers: h })).status).toBe(503);
      config.vapidPublica = 'BPublica';
      config.vapidPrivada = 'privada';
      expect(await (await app().request('/api/push/chave', { headers: h })).json()).toEqual({ chave: 'BPublica' });
      const endpoint = `https://push.exemplo/${randomUUID()}`;
      const r = await app().request('/api/push/inscrever', { method: 'POST', headers: h, body: JSON.stringify({ endpoint, keys: { p256dh: 'k', auth: 'a' } }) });
      expect(r.status).toBe(200);
      expect((await db.query('select usuario_id from push_inscricao where endpoint = $1', [endpoint])).rows[0].usuario_id).toBe(vetA);
      await app().request('/api/push/cancelar', { method: 'POST', headers: h, body: JSON.stringify({ endpoint }) });
      expect((await db.query('select 1 from push_inscricao where endpoint = $1', [endpoint])).rowCount).toBe(0);
      config.vapidPublica = '';
      config.vapidPrivada = '';
    });

    it('foto em partes: retoma de onde parou e parte repetida não duplica', async () => {
      const { ex } = await exameNovo();
      const foto = randomUUID();
      await push(vetA, [op('foto', foto, { dono_tabela: 'exame_teto', dono_id: ex, bytes: 10 }, hlc(900))]);
      const t = (await (await app().request('/api/auth/entrar', json({ email: 'ana@teste.br', senha: 'senha-forte-123' }))).json()) as Tokens;
      const h = (offset: number) => ({ Authorization: `Bearer ${t.acesso}`, 'Content-Type': 'image/jpeg', 'X-Offset': String(offset) });
      const parte = (offset: number, bytes: number[]) =>
        app().request(`/api/fotos/${foto}?total=10`, { method: 'PUT', headers: h(offset), body: new Uint8Array(bytes) });
      expect(await (await parte(0, [1, 2, 3, 4])).json()).toEqual({ bytes_recebidos: 4, completo: false });
      // A conexão caiu e o app reenviou a mesma parte: ignorada.
      expect(await (await parte(0, [1, 2, 3, 4])).json()).toEqual({ bytes_recebidos: 4, completo: false });
      const estado = (await (await app().request(`/api/fotos/${foto}`, { headers: h(0) })).json()) as { bytes_recebidos: number };
      expect(estado.bytes_recebidos).toBe(4);
      expect(await (await parte(4, [5, 6, 7, 8, 9, 10])).json()).toEqual({ bytes_recebidos: 10, completo: true });
      const dados = (await db.query('select dados from foto_arquivo where foto_id = $1', [foto])).rows[0].dados as Buffer;
      expect([...dados]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      // Outro vet sem acesso não envia.
      expect((await app().request(`/api/fotos/${randomUUID()}?total=10`, { method: 'PUT', headers: h(0), body: new Uint8Array([1]) })).status).toBe(409);
    });
  });
});
