import { Component, type ReactNode } from 'react';
import { APP } from '../config/app';
import { Logo } from './Logo';

/**
 * Tela inteira no visual do app (logo, botões da marca). Usada no carregamento e quando algo quebra,
 * para que o app nunca fique com a tela em branco.
 */
export function TelaAviso({ titulo, children, carregando }: { titulo?: string; children?: ReactNode; carregando?: boolean }) {
  return (
    <main className="conteudo" style={{ maxWidth: 440, justifyContent: 'center', minHeight: '100dvh' }} data-testid={carregando ? 'carregando-app' : 'erro-app'}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center' }}>
        <Logo tamanho={64} />
        <h1 style={{ margin: 0 }}>{titulo ?? APP.nome}</h1>
        {children}
      </div>
    </main>
  );
}

/** Recarrega a versão mais nova do app. Não apaga nada do aparelho: os dados ficam no IndexedDB. */
export async function recarregarLimpo(irParaInicio = false) {
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations()) ?? [];
    await Promise.all(regs.map((r) => r.update().catch(() => undefined)));
  } catch {
    /* sem service worker: só recarrega */
  }
  if (irParaInicio) window.location.replace('/');
  else window.location.reload();
}

export function TelaErro({ detalhe }: { detalhe?: string }) {
  return (
    <TelaAviso titulo="Algo deu errado nesta tela">
      <p className="suave" style={{ margin: 0 }}>Seus dados continuam salvos no aparelho.</p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%', marginTop: 8 }}>
        <button type="button" className="botao botao-primario" onClick={() => void recarregarLimpo()}>
          Tentar de novo
        </button>
        <button type="button" className="botao" onClick={() => void recarregarLimpo(true)}>
          Ir para o início
        </button>
      </div>
      {detalhe && (
        <p className="suave" style={{ fontSize: '0.75rem', margin: '8px 0 0', wordBreak: 'break-word' }}>
          {detalhe}
        </p>
      )}
    </TelaAviso>
  );
}

/** Qualquer erro ao desenhar uma tela vira a TelaErro, em vez de deixar a tela branca. */
export class LimiteErro extends Component<{ children: ReactNode }, { erro: Error | null }> {
  state = { erro: null as Error | null };
  static getDerivedStateFromError(erro: Error) {
    return { erro };
  }
  componentDidCatch(erro: Error) {
    console.error('[LactoNexo] erro na tela', erro);
  }
  render() {
    if (this.state.erro) return <TelaErro detalhe={`${this.state.erro.name}: ${this.state.erro.message}`} />;
    return this.props.children;
  }
}
