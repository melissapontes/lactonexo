import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { APP, tituloPagina } from '../config/app';
import { Logo } from '../components/Logo';
import { entrar } from '../sync/sessao';
import { useOnline } from '../sync/useEstadoSync';

export function Entrar() {
  useEffect(() => {
    document.title = tituloPagina('Entrar');
  }, []);
  const online = useOnline();
  const navegar = useNavigate();
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  return (
    <main className="conteudo" style={{ maxWidth: 440, justifyContent: 'center' }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
        <Logo tamanho={64} />
        <h1>{APP.nome}</h1>
      </div>
      <form
        className="cartao form"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setEnviando(true);
          setErro('');
          try {
            const r = await entrar(String(f.get('email')), String(f.get('senha')));
            // Depois de entrar, sempre abre o Início: a tela antiga pode ser de outro usuário.
            if (r) setErro(r);
            else navegar('/', { replace: true });
          } catch {
            setErro('Sem conexão com o servidor. Tente quando tiver sinal.');
          } finally {
            setEnviando(false);
          }
        }}
      >
        <label>
          E-mail
          <input name="email" type="email" inputMode="email" autoComplete="username" required />
        </label>
        <label>
          Senha
          <input name="senha" type="password" autoComplete="current-password" required />
        </label>
        {erro && <p className="mensagem-erro" role="alert">{erro}</p>}
        {!online && <p className="suave" style={{ margin: 0, fontSize: 'var(--fs-detalhe)' }}>Sem internet. O primeiro acesso precisa de sinal; depois o app funciona sem internet.</p>}
        <button type="submit" className="botao botao-primario" disabled={enviando || !online}>
          {enviando ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </main>
  );
}
