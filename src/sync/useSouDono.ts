import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { usuarioDaSessao } from './mutacoes';
import { TEM_SERVIDOR } from './sessao';

/**
 * Este usuário é dono da propriedade? Sem servidor, sempre (o app é só dele).
 * Propriedade criada aqui e ainda não sincronizada (versao 0) também é dele.
 * O servidor confere de novo: só o dono exclui animais e a propriedade.
 */
export function useSouDono(propriedadeId: string | undefined): boolean {
  return (
    useLiveQuery(async () => {
      if (!TEM_SERVIDOR) return true;
      if (!propriedadeId) return false;
      const p = await db.propriedade.get(propriedadeId);
      if (p && !p.versao) return true;
      const eu = usuarioDaSessao();
      return (await db.atribuicao.where('propriedade_id').equals(propriedadeId).filter((a) => a.usuario_id === eu && a.papel === 'dono' && !a.excluido_em).count()) > 0;
    }, [propriedadeId]) ?? false
  );
}
