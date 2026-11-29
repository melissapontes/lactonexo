import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatarData } from '../lib/datas';
import './CampoData.css';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const DIAS_SEMANA = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

function iso(ano: number, mes: number, dia: number): string {
  return `${ano}-${String(mes + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}
function hojeIso(): string {
  const d = new Date();
  return iso(d.getFullYear(), d.getMonth(), d.getDate());
}
function partes(valor: string): [number, number, number] {
  const [a, m, d] = valor.split('-').map(Number);
  return [a, m - 1, d];
}
function porExtenso(valor: string): string {
  const [a, m, d] = partes(valor);
  return `${d} de ${MESES[m]} de ${a}`;
}

interface Props {
  rotulo: string;
  valor: string;
  aoMudar: (novo: string) => void;
  obrigatorio?: boolean;
  /** Nome do campo, para formulários que leem os dados com FormData. */
  name?: string;
}

/**
 * Campo de data com calendário próprio do app (cores do tema, claro e escuro),
 * no lugar do seletor do sistema, que não aceita as cores do app.
 */
export function CampoData({ rotulo, valor, aoMudar, obrigatorio, name }: Props) {
  const [aberto, setAberto] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  const oculto = useRef<HTMLInputElement>(null);

  // Formulário limpo com reset(): o campo volta a ficar vazio.
  useEffect(() => {
    const form = oculto.current?.form;
    if (!form) return;
    const limpar = () => aoMudar('');
    form.addEventListener('reset', limpar);
    return () => form.removeEventListener('reset', limpar);
  }, [aoMudar]);

  return (
    <label className="campo">
      {rotulo}
      <button
        ref={botao}
        type="button"
        className={`campo-data${valor ? '' : ' campo-data-vazio'}`}
        onClick={() => setAberto(true)}
      >
        <span>{valor ? formatarData(valor) : 'dd/mm/aaaa'}</span>
        <IconeCalendario />
      </button>
      {name && <input ref={oculto} type="hidden" name={name} value={valor} />}
      {aberto &&
        createPortal(
        <Calendario
          rotulo={rotulo}
          valor={valor}
          obrigatorio={obrigatorio}
          aoFechar={(novo) => {
            setAberto(false);
            if (novo !== undefined && novo !== valor) aoMudar(novo);
            botao.current?.focus();
          }}
        />,
          document.body,
        )}
    </label>
  );
}

function IconeCalendario() {
  return (
    <svg className="campo-data-icone" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M3.5 10h17M8 3v4M16 3v4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/** Calendário no visual do app. aoFechar(undefined) = cancelou; aoFechar('') = limpou. */
function Calendario({
  rotulo,
  valor,
  obrigatorio,
  aoFechar,
}: {
  rotulo: string;
  valor: string;
  obrigatorio?: boolean;
  aoFechar: (novo?: string) => void;
}) {
  const hoje = hojeIso();
  const [escolhido, setEscolhido] = useState(valor);
  const [ano0, mes0] = partes(valor || hoje);
  const [ano, setAno] = useState(ano0);
  const [mes, setMes] = useState(mes0);
  const [verMeses, setVerMeses] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);

  useEffect(() => {
    caixa.current?.querySelector<HTMLElement>('[aria-pressed="true"], .cal-hoje, .cal-dia')?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && aoFechar();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function mudarMes(delta: number) {
    const m = mes + delta;
    setAno(ano + Math.floor(m / 12));
    setMes(((m % 12) + 12) % 12);
  }

  const primeiroDia = new Date(ano, mes, 1).getDay();
  const diasNoMes = new Date(ano, mes + 1, 0).getDate();
  const casas: (number | null)[] = [...Array(primeiroDia).fill(null), ...Array.from({ length: diasNoMes }, (_, i) => i + 1)];

  return (
    <div
      className="confirmar-fundo"
      onPointerDown={(e) => e.target === e.currentTarget && aoFechar()}
    >
      <div ref={caixa} className="cal cartao" role="dialog" aria-modal="true" aria-label={rotulo} data-testid="calendario">
        <div className="cal-topo">
          <span className="cal-rotulo">{rotulo}</span>
          <span className="cal-escolhido" data-testid="cal-escolhido">
            {escolhido ? porExtenso(escolhido) : 'Sem data'}
          </span>
        </div>

        <div className="cal-navega">
          <button type="button" className="cal-titulo" aria-expanded={verMeses} onClick={() => setVerMeses(!verMeses)} data-testid="cal-titulo">
            {verMeses ? ano : `${MESES[mes]} de ${ano}`}
            <span aria-hidden="true" className={`cal-seta${verMeses ? ' cal-seta-aberta' : ''}`}>▾</span>
          </button>
          <span className="cal-setas">
            <button type="button" className="cal-seta-botao" aria-label={verMeses ? 'Ano anterior' : 'Mês anterior'} onClick={() => (verMeses ? setAno(ano - 1) : mudarMes(-1))}>
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            <button type="button" className="cal-seta-botao" aria-label={verMeses ? 'Próximo ano' : 'Próximo mês'} onClick={() => (verMeses ? setAno(ano + 1) : mudarMes(1))}>
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          </span>
        </div>

        {verMeses ? (
          <div className="cal-meses">
            {MESES.map((nome, i) => (
              <button
                key={nome}
                type="button"
                className={`cal-mes${i === mes ? ' cal-mes-atual' : ''}`}
                onClick={() => {
                  setMes(i);
                  setVerMeses(false);
                }}
              >
                {nome.slice(0, 3)}
              </button>
            ))}
          </div>
        ) : (
          <div className="cal-grade" role="group" aria-label={`${MESES[mes]} de ${ano}`}>
            {DIAS_SEMANA.map((d, i) => (
              <span key={i} className="cal-semana" aria-hidden="true">
                {d}
              </span>
            ))}
            {casas.map((dia, i) => {
              if (dia === null) return <span key={`v${i}`} />;
              const data = iso(ano, mes, dia);
              const marcado = data === escolhido;
              return (
                <button
                  key={data}
                  type="button"
                  className={`cal-dia${data === hoje ? ' cal-hoje' : ''}`}
                  aria-pressed={marcado}
                  aria-label={porExtenso(data)}
                  onClick={() => setEscolhido(data)}
                >
                  {dia}
                </button>
              );
            })}
          </div>
        )}

        <div className="cal-rodape">
          <span className="cal-links">
            <button
              type="button"
              className="cal-link"
              onClick={() => {
                const [a, m] = partes(hoje);
                setAno(a);
                setMes(m);
                setVerMeses(false);
                setEscolhido(hoje);
              }}
            >
              Hoje
            </button>
            {!obrigatorio && valor && (
              <button type="button" className="cal-link" onClick={() => aoFechar('')}>
                Limpar
              </button>
            )}
          </span>
          <span className="acoes-circulo">
            <button type="button" className="botao botao-primario botao-circulo" aria-label="Usar esta data" title="Usar esta data" onClick={() => aoFechar(escolhido)}>
              <span aria-hidden="true">✓</span>
            </button>
            <button type="button" className="botao botao-circulo botao-fechar" aria-label="Cancelar" title="Cancelar" onClick={() => aoFechar()}>
              <span aria-hidden="true">✕</span>
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}
