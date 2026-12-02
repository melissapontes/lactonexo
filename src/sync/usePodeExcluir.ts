import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { usuarioDaSessao } from './mutacoes';
import { TEM_SERVIDOR, sessaoAtual } from './sessao';

type Reg = { versao: number; criado_por?: string | null } | null | undefined;

/**
 * Regra de exclusão (a mesma do servidor, que confere de novo): cada um só exclui o que cadastrou.
 * Professor também exclui o que outros cadastraram no que ele vê, menos o que outro professor cadastrou.
 * Sem servidor, o app é só do usuário: pode tudo. Registro ainda não sincronizado foi cadastrado aqui.
 * Devolve uma função para usar em listas.
 */
export function usePodeExcluir(): (r: Reg) => boolean {
  const professores = useLiveQuery(
    async () => new Set((await db.usuario.toArray()).filter((u) => u.professor && u.perfil !== 'aluno').map((u) => u.id)),
    [],
  );
  return (r) => {
    if (!TEM_SERVIDOR) return true;
    if (!r) return false;
    if (!r.versao) return true;
    const eu = usuarioDaSessao();
    if (r.criado_por && r.criado_por === eu) return true;
    const s = sessaoAtual()?.usuario;
    if (!s?.professor || s.perfil === 'aluno') return false;
    return !(r.criado_por && professores?.has(r.criado_por));
  };
}
