import { useEffect } from 'react';
import { APP, tituloPagina } from '../config/app';
import { Logo } from '../components/Logo';
import { FormSenha } from '../components/FormSenha';
import { sair, sessaoAtual } from '../sync/sessao';

/** 1º acesso do aluno: troca a senha temporária que o professor criou antes de usar o app. */
export function PrimeiraSenha() {
  useEffect(() => {
    document.title = tituloPagina('Crie sua senha');
  }, []);
  return (
    <main className="conteudo" style={{ maxWidth: 440, justifyContent: 'center' }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
        <Logo tamanho={64} />
        <h1>{APP.nome}</h1>
      </div>
      <section className="cartao" aria-labelledby="t-primeira">
        <h2 id="t-primeira" style={{ margin: 0, fontSize: '1.1rem' }}>Crie sua senha</h2>
        <p className="suave" style={{ margin: '4px 0 8px' }}>Troque a senha temporária que você recebeu por uma só sua.</p>
        <FormSenha pedirAtual={false} />
      </section>
      <button type="button" className="suave" style={{ alignSelf: 'center', background: 'none', border: 0, font: 'inherit', padding: 8, cursor: 'pointer' }} onClick={() => void sair()}>
        Sair ({sessaoAtual()?.usuario.email})
      </button>
    </main>
  );
}
