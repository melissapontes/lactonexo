import { useEffect } from 'react';
import { nomeProprio } from '../lib/nomes';
import { tituloPagina } from '../config/app';
import { FormSenha } from '../components/FormSenha';
import { useSessao } from '../sync/useSessao';

export function descricaoPerfil(u: { perfil: string; professor?: boolean }) {
  if (u.perfil === 'aluno') return 'Aluno';
  if (u.professor) return 'Professor';
  return u.perfil === 'admin' ? 'Administrador' : 'Veterinário';
}

/** Perfil (menu ☰): quem está logado e troca de senha. */
export function Perfil() {
  useEffect(() => {
    document.title = tituloPagina('Perfil');
  }, []);
  const sessao = useSessao();
  const u = sessao?.usuario;
  return (
    <main className="conteudo">
      <h1>Perfil</h1>
      {u && (
        <section className="cartao" aria-label="Seus dados" data-testid="perfil-dados">
          <strong style={{ display: 'block' }}>{nomeProprio(u.nome)}</strong>
          <span className="suave" style={{ display: 'block', overflowWrap: 'anywhere' }}>{u.email}</span>
          <span className="suave" style={{ display: 'block' }}>{descricaoPerfil(u)}</span>
        </section>
      )}
      <section className="cartao" aria-labelledby="t-senha">
        <h2 id="t-senha" style={{ margin: '0 0 8px', fontSize: '1rem' }}>Trocar senha</h2>
        <FormSenha pedirAtual />
      </section>
    </main>
  );
}
