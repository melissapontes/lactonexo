import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { tituloPagina } from '../config/app';
import { avisosLocais, marcarVisto } from '../modules/avisos/avisos';
import type { TipoAviso } from '../modules/avisos/regras';

/** Ícones de traço na cor da marca (sem figurinhas coloridas). */
const DESENHO: Record<TipoAviso, React.ReactNode> = {
  revisita: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  cultura: (
    <>
      <path d="M9 3h6M10 3v6.5L5.2 17.8A2.2 2.2 0 0 0 7.1 21h9.8a2.2 2.2 0 0 0 1.9-3.2L14 9.5V3" />
      <path d="M7.5 15h9" />
    </>
  ),
  laudo_pendente: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M9 13h6M9 17h6" />
    </>
  ),
};

function IconeAviso({ tipo }: { tipo: TipoAviso }) {
  return (
    <svg className="icone-aviso" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {DESENHO[tipo]}
    </svg>
  );
}

export function useAvisos() {
  return useLiveQuery(() => avisosLocais(), []);
}

/** Avisos dentro do app: funcionam sem internet e sem permissão de notificação (fallback do push). */
export function Avisos() {
  const avisos = useAvisos();
  useEffect(() => {
    document.title = tituloPagina('Avisos');
  }, []);

  return (
    <main className="conteudo">
      <Link to="/" className="voltar">Início</Link>
      <h1>Avisos</h1>
      {!avisos ? (
        <p className="suave">Carregando…</p>
      ) : !avisos.length ? (
        <p className="suave vazio">Nenhum aviso por agora.</p>
      ) : (
        <ul className="lista-cartoes" aria-label="Avisos">
          {avisos.map((a) => (
            <li key={a.id} className="cartao" data-testid={`aviso-${a.tipo}`}>
              <Link to={a.url} className="cartao-link" onClick={() => void marcarVisto(a)}>
                <strong className="aviso-titulo">
                  <IconeAviso tipo={a.tipo} /> {a.titulo}
                </strong>
                <span className="suave">{a.texto}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
