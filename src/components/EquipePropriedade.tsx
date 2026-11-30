import { useCallback, useEffect, useState } from 'react';
import { sessaoAtual } from '../sync/sessao';
import { supabase } from '../sync/supabase';
import { useOnline } from '../sync/useEstadoSync';
import { ErroParaUsuario, textoErro } from '../lib/mensagens';

interface Membro {
  usuario_id: string;
  nome: string;
  email: string;
  papel: 'dono' | 'membro';
}

/**
 * Grupo de trabalho da propriedade (Supabase). Quem criou é o dono e dá acesso a outros usuários do app pelo e-mail.
 * Quem tem acesso vê, cadastra, edita e exclui os dados desta propriedade. Precisa de internet.
 */
export function EquipePropriedade({ propriedadeId }: { propriedadeId: string }) {
  const online = useOnline();
  const [equipe, setEquipe] = useState<Membro[] | null>(null);
  const [msg, setMsg] = useState('');
  const [enviando, setEnviando] = useState(false);
  const eu = sessaoAtual()?.usuario.id;
  const souDono = equipe?.some((m) => m.usuario_id === eu && m.papel === 'dono') ?? false;

  const chamar = useCallback(async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await supabase().rpc(fn, args);
    // Só as frases escritas para o usuário (ex.: e-mail sem cadastro) aparecem na tela.
    if (error) throw /^(Não há usuário|Só o dono)/.test(error.message) ? new ErroParaUsuario(error.message) : new Error(error.message);
    setEquipe(data as Membro[]);
  }, []);

  useEffect(() => {
    if (!online) return;
    chamar('app_equipe', { p_propriedade: propriedadeId }).catch((e: Error) =>
      setMsg(/permissão/i.test(e.message) ? 'Sincronize esta propriedade para ver e alterar quem tem acesso.' : 'Não foi possível carregar quem tem acesso agora.'),
    );
  }, [online, propriedadeId, chamar]);

  return (
    <section className="cartao" aria-labelledby="t-equipe" data-testid="equipe">
      <h2 id="t-equipe" style={{ margin: 0, fontSize: '1rem' }}>Quem tem acesso</h2>
      {!online && !equipe && <p className="suave">Conecte-se à internet para ver e alterar quem tem acesso.</p>}
      {equipe && (
        <ul className="lista-simples" aria-label="Pessoas com acesso">
          {equipe.map((m) => (
            <li key={m.usuario_id} style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}>
              <span style={{ minWidth: 0 }}>
                <strong>{m.nome}</strong> <span className="suave">{m.papel === 'dono' ? '· dono' : ''}</span>
                <br />
                <span className="suave" style={{ overflowWrap: 'anywhere' }}>{m.email}</span>
              </span>
              {souDono && m.papel === 'membro' && (
                <button
                  type="button"
                  className="botao botao-pequeno"
                  disabled={!online || enviando}
                  onClick={async () => {
                    setEnviando(true);
                    setMsg('');
                    try {
                      await chamar('app_remover_membro', { p_propriedade: propriedadeId, p_usuario: m.usuario_id });
                    } catch (e) {
                      setMsg(textoErro(e, 'Não foi possível remover agora. Tente de novo.'));
                    } finally {
                      setEnviando(false);
                    }
                  }}
                >
                  Remover
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {souDono && (
        <form
          className="form"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const email = String(new FormData(form).get('email') ?? '').trim();
            if (!email) return;
            setEnviando(true);
            setMsg('');
            try {
              await chamar('app_adicionar_membro', { p_propriedade: propriedadeId, p_email: email });
              form.reset();
              setMsg('Acesso liberado. A pessoa vê esta propriedade na próxima sincronização.');
            } catch (err) {
              setMsg(textoErro(err, 'Não foi possível dar acesso agora. Tente de novo.'));
            } finally {
              setEnviando(false);
            }
          }}
        >
          <label className="campo">
            Dar acesso a outro usuário (e-mail)
            <input name="email" type="email" inputMode="email" autoComplete="off" required />
          </label>
          <button type="submit" className="botao" disabled={!online || enviando}>
            {enviando ? 'Salvando…' : 'Dar acesso'}
          </button>
        </form>
      )}
      {msg && <p className="suave" role="status" style={{ margin: 0 }}>{msg}</p>}
    </section>
  );
}
