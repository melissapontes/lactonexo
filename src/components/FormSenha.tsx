import { useState } from 'react';
import { trocarSenha } from '../sync/sessao';
import { useOnline } from '../sync/useEstadoSync';

/**
 * Formulário de troca de senha. `pedirAtual`: confere a senha atual antes (Perfil).
 * No 1º acesso do aluno não pede: ele acabou de entrar com a senha temporária.
 */
export function FormSenha({ pedirAtual, textoBotao = 'Salvar senha', aoTrocar }: { pedirAtual: boolean; textoBotao?: string; aoTrocar?: () => void }) {
  const online = useOnline();
  const [msg, setMsg] = useState('');
  const [ok, setOk] = useState(false);
  const [enviando, setEnviando] = useState(false);
  return (
    <form
      className="form"
      data-testid="form-senha"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
        const nova = String(f.get('nova') ?? '');
        setOk(false);
        if (nova !== String(f.get('repetir') ?? '')) {
          setMsg('As duas senhas novas não são iguais.');
          return;
        }
        setEnviando(true);
        setMsg('');
        try {
          const r = await trocarSenha(nova, pedirAtual ? String(f.get('atual') ?? '') : undefined);
          if (r) setMsg(r);
          else {
            form.reset();
            setOk(true);
            setMsg('Senha alterada.');
            aoTrocar?.();
          }
        } catch {
          setMsg('Sem conexão com o servidor. Tente quando tiver sinal.');
        } finally {
          setEnviando(false);
        }
      }}
    >
      {pedirAtual && (
        <label>
          Senha atual
          <input name="atual" type="password" autoComplete="current-password" required />
        </label>
      )}
      <label>
        Nova senha
        <input name="nova" type="password" autoComplete="new-password" minLength={6} required />
      </label>
      <label>
        Repita a nova senha
        <input name="repetir" type="password" autoComplete="new-password" minLength={6} required />
      </label>
      {msg && (
        <p className={ok ? 'suave' : 'mensagem-erro'} role={ok ? 'status' : 'alert'} style={{ margin: 0 }}>
          {msg}
        </p>
      )}
      {!online && <p className="suave" style={{ margin: 0, fontSize: 'var(--fs-detalhe)' }}>Sem internet. Trocar a senha precisa de sinal.</p>}
      <button type="submit" className="botao botao-primario" disabled={enviando || !online}>
        {enviando ? 'Salvando…' : textoBotao}
      </button>
    </form>
  );
}
