import { useCallback, useEffect, useState } from 'react';
import { nomeProprio } from '../lib/nomes';
import { sessaoAtual, tokenAcesso } from '../sync/sessao';
import { supabase } from '../sync/supabase';
import { useOnline } from '../sync/useEstadoSync';
import { ErroParaUsuario, textoErro } from '../lib/mensagens';

interface Membro {
  usuario_id: string;
  nome: string;
  email: string;
  papel: 'dono' | 'membro';
  aluno?: boolean;
}

/** Senha temporária sugerida: fácil de ditar (sem letras parecidas como l/1, O/0). */
export function sugerirSenha() {
  const letras = 'abcdefghjkmnpqrstuvwxyz';
  const numeros = '23456789';
  const n = new Uint32Array(8);
  crypto.getRandomValues(n);
  return Array.from(n, (v, i) => (i < 5 ? letras : numeros)[v % (i < 5 ? letras.length : numeros.length)]).join('');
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
  const professor = Boolean(sessaoAtual()?.usuario.professor);
  const aluno = sessaoAtual()?.usuario.perfil === 'aluno';
  const [senhaSugerida, setSenhaSugerida] = useState(sugerirSenha);
  const [msgAluno, setMsgAluno] = useState('');
  const souDono = equipe?.some((m) => m.usuario_id === eu && m.papel === 'dono') ?? false;

  const chamar = useCallback(async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await supabase().rpc(fn, args);
    // Só as frases escritas para o usuário (ex.: e-mail sem cadastro) aparecem na tela.
    if (error) throw /^(Não há usuário|Só |Aluno não)/.test(error.message) ? new ErroParaUsuario(error.message) : new Error(error.message);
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
                <strong>{nomeProprio(m.nome)}</strong> <span className="suave">{m.papel === 'dono' ? '· dono' : m.aluno ? '· aluno' : ''}</span>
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
      {souDono && professor && (
        <form
          className="form"
          data-testid="form-aluno"
          style={{ marginTop: 12 }}
          aria-labelledby="t-aluno"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const f = new FormData(form);
            const email = String(f.get('email') ?? '').trim();
            const senha = String(f.get('senha') ?? '').trim();
            if (!email) return;
            setEnviando(true);
            setMsgAluno('');
            try {
              const r = await fetch('/api/alunos', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await tokenAcesso()}` },
                body: JSON.stringify({ propriedade_id: propriedadeId, email, nome: String(f.get('nome') ?? ''), senha }),
              });
              const dados = (await r.json().catch(() => ({}))) as { erro?: string; situacao?: string; equipe?: Membro[] };
              if (!r.ok) {
                setMsgAluno(r.status < 500 && dados.erro ? dados.erro : 'Não foi possível adicionar o aluno agora. Tente de novo.');
                return;
              }
              if (dados.equipe) setEquipe(dados.equipe);
              form.reset();
              setSenhaSugerida(sugerirSenha());
              setMsgAluno(
                dados.situacao === 'criado'
                  ? `Aluno adicionado. Passe ao aluno o e-mail ${email} e a senha temporária ${senha}. No primeiro acesso, o aluno cria a própria senha.`
                  : dados.situacao === 'ja_tinha'
                    ? 'Essa pessoa já tem acesso a esta propriedade.'
                    : 'Aluno adicionado. Esse e-mail já tinha cadastro no app, então a senha dele continua a mesma.',
              );
            } catch {
              setMsgAluno('Sem conexão com o servidor. Tente quando tiver sinal.');
            } finally {
              setEnviando(false);
            }
          }}
        >
          <h3 id="t-aluno" style={{ margin: '8px 0 0', fontSize: '1rem' }}>Adicionar aluno</h3>
          <label className="campo">
            Nome do aluno
            <input name="nome" autoComplete="off" />
          </label>
          <label className="campo">
            E-mail do aluno
            <input name="email" type="email" inputMode="email" autoComplete="off" required />
          </label>
          <label className="campo">
            Senha temporária
            <input name="senha" key={senhaSugerida} defaultValue={senhaSugerida} autoComplete="off" autoCapitalize="none" spellCheck={false} minLength={6} required />
          </label>
          <button type="submit" className="botao" disabled={!online || enviando}>
            {enviando ? 'Salvando…' : 'Adicionar aluno'}
          </button>
          {msgAluno && <p className="suave" role="status" style={{ margin: 0, overflowWrap: 'anywhere' }}>{msgAluno}</p>}
        </form>
      )}
      {souDono && !aluno && (
        <form
          className="form"
          style={{ marginTop: 12 }}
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
