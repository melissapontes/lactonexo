import { describe, expect, it, vi } from 'vitest';
import { adicionarAluno } from '../../api/alunos';

const amb = { url: 'https://sb.test', chavePublica: 'pub', chaveSecreta: 'sec' };
const resp = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status });

describe('api/alunos', () => {
  it('cria o aluno só depois que o banco libera, com app_metadata de aluno, e associa', async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(resp(200, { situacao: 'criar' }))
      .mockResolvedValueOnce(resp(200, { id: 'u1' }))
      .mockResolvedValueOnce(resp(200, { situacao: 'associado', equipe: [] }));
    const r = await adicionarAluno('tok', { propriedade_id: 'p1', email: ' Ana@X.com ', nome: 'Ana', senha: 'abcde23' }, amb, f);
    expect(r).toEqual({ status: 200, corpo: { situacao: 'criado', equipe: [] } });
    expect(f.mock.calls[0][0]).toBe('https://sb.test/rest/v1/rpc/app_adicionar_aluno');
    expect(f.mock.calls[0][1].headers.Authorization).toBe('Bearer tok');
    expect(f.mock.calls[1][0]).toBe('https://sb.test/auth/v1/admin/users');
    expect(f.mock.calls[1][1].headers.apikey).toBe('sec');
    const corpo = JSON.parse(f.mock.calls[1][1].body);
    expect(corpo).toMatchObject({ email: 'ana@x.com', password: 'abcde23', email_confirm: true, app_metadata: { lx_perfil: 'aluno' } });
  });

  it('não cria nada quando o banco recusa (não é professor / não é a fazenda dele)', async () => {
    const f = vi.fn().mockResolvedValueOnce(resp(400, { message: 'Só professores adicionam alunos.' }));
    const r = await adicionarAluno('tok', { propriedade_id: 'p1', email: 'a@x.com', senha: 'abcdef' }, amb, f);
    expect(r).toEqual({ status: 403, corpo: { erro: 'Só professores adicionam alunos.' } });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('e-mail já cadastrado: só associa, sem mexer na senha', async () => {
    const f = vi.fn().mockResolvedValueOnce(resp(200, { situacao: 'associado', equipe: [] }));
    const r = await adicionarAluno('tok', { propriedade_id: 'p1', email: 'a@x.com', senha: '' }, amb, f);
    expect(r.corpo.situacao).toBe('associado');
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('senha curta e erro técnico não vazam detalhes', async () => {
    const f = vi.fn().mockResolvedValue(resp(200, { situacao: 'criar' }));
    expect((await adicionarAluno('tok', { propriedade_id: 'p1', email: 'a@x.com', senha: '123' }, amb, f)).status).toBe(400);
    const g = vi.fn().mockResolvedValueOnce(resp(500, { message: 'relation "x" does not exist' }));
    const r = await adicionarAluno('tok', { propriedade_id: 'p1', email: 'a@x.com', senha: 'abcdef' }, amb, g);
    expect(r.corpo.erro).toBe('Não foi possível adicionar o aluno agora. Tente de novo.');
    expect((await adicionarAluno('', { propriedade_id: 'p1', email: 'a@x.com' }, amb, g)).status).toBe(401);
  });
});
