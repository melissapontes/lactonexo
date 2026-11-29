import { useEffect, useRef, useState } from 'react';
import './Confirmar.css';

interface Pedido {
  texto: string;
  sim: string;
  resolver: (ok: boolean) => void;
}

let ouvinte: ((p: Pedido | null) => void) | null = null;

/**
 * Pergunta de confirmação no visual do app (substitui o window.confirm do navegador).
 * Resolve true no ✓ e false no ✕, no fundo escuro ou no Esc.
 */
export function confirmar(texto: string, sim = 'Confirmar'): Promise<boolean> {
  return new Promise((resolver) => {
    if (!ouvinte) return resolver(false);
    ouvinte({ texto, sim, resolver });
  });
}

/** Montado uma vez no App; mostra o pedido feito por confirmar(). */
export function DialogoConfirmar() {
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const botaoSim = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    ouvinte = setPedido;
    return () => {
      ouvinte = null;
    };
  }, []);

  useEffect(() => {
    if (!pedido) return;
    botaoSim.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && responder(false);
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  });

  if (!pedido) return null;
  function responder(ok: boolean) {
    pedido?.resolver(ok);
    setPedido(null);
  }

  return (
    <div className="confirmar-fundo" onPointerDown={(e) => e.target === e.currentTarget && responder(false)}>
      <div className="confirmar-caixa cartao" role="alertdialog" aria-modal="true" aria-labelledby="confirmar-texto" data-testid="confirmar">
        <p id="confirmar-texto" className="confirmar-texto">{pedido.texto}</p>
        <div className="acoes-circulo confirmar-acoes">
          <span className="acao-com-legenda">
            <button ref={botaoSim} type="button" className="botao botao-primario botao-circulo" aria-label={pedido.sim} onClick={() => responder(true)} data-testid="confirmar-sim">
              <span aria-hidden="true">✓</span>
            </button>
            <span aria-hidden="true">{pedido.sim}</span>
          </span>
          <span className="acao-com-legenda">
            <button type="button" className="botao botao-circulo botao-fechar" aria-label="Cancelar" onClick={() => responder(false)} data-testid="confirmar-nao">
              <span aria-hidden="true">✕</span>
            </button>
            <span aria-hidden="true">Cancelar</span>
          </span>
        </div>
      </div>
    </div>
  );
}
