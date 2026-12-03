import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Cmt, Tamis } from '../db/tipos';
import { GRAUS_CMT } from '../modules/mastite/constantes';
import { formatarData } from '../lib/datas';
import { formatarPct } from '../modules/mastite/tabelas';
import './Graficos.css';

type PontoCmt = { data: string; cmt: Cmt | null; tamis: Tamis | null };

const dataCurta = (iso: string) => formatarData(iso).slice(0, 5);

const textoTamis = (t: Tamis | null) => (t === 'positivo' ? 'Tamis +' : t === 'negativo' ? 'Tamis −' : 'Tamis não informado');
const textoPonto = (p: PontoCmt) => `${formatarData(p.data)}: CMT ${p.cmt ?? 'não informado'} · ${textoTamis(p.tamis)}`;

/** Medidas verticais comuns ao gráfico pequeno (cartão) e ao ampliado. */
function eixoY(A: number, m: { t: number; b: number }) {
  const h = A - m.t - m.b;
  return {
    h,
    y: (c: Cmt) => m.t + h - (GRAUS_CMT.indexOf(c) * h) / (GRAUS_CMT.length - 1),
    yData: m.t + h + 20,
    yTamis: m.t + h + 44,
  };
}

/** Linhas da grade, datas, linha do Tamis, a linha do CMT e as bolinhas. x(i) diz onde fica cada visita. */
function Plotagem({ pontos, x, x1, x2, A, m, todasDatas, ativo }: { pontos: PontoCmt[]; x: (i: number) => number; x1: number; x2: number; A: number; m: { t: number; b: number }; todasDatas: boolean; ativo?: number | null }) {
  const { h, y, yData, yTamis } = eixoY(A, m);
  const validos = pontos.map((p, i) => ({ ...p, i })).filter((p) => p.cmt);
  const caminho = validos.map((p, k) => `${k ? 'L' : 'M'}${x(p.i)},${y(p.cmt!)}`).join(' ');
  return (
    <>
      {GRAUS_CMT.map((g) => (
        <line key={g} className="grade" x1={x1} x2={x2} y1={y(g)} y2={y(g)} />
      ))}
      {ativo != null && <line className="grade-ativa" x1={x(ativo)} x2={x(ativo)} y1={m.t} y2={m.t + h} />}
      {pontos.map((p, i) =>
        todasDatas || i === 0 || i === pontos.length - 1 ? (
          <text key={i} x={x(i)} y={yData} textAnchor="middle" className={i === ativo ? 'rotulo-forte' : undefined}>{dataCurta(p.data)}</text>
        ) : null,
      )}
      <line className="grade" x1={x1} x2={x2} y1={yTamis - 16} y2={yTamis - 16} />
      {pontos.map((p, i) =>
        p.tamis ? (
          <text key={i} className={p.tamis === 'positivo' ? 'rotulo-forte' : undefined} x={x(i)} y={yTamis} textAnchor="middle">
            {p.tamis === 'positivo' ? '+' : '−'}
          </text>
        ) : null,
      )}
      <path className="linha" d={caminho} stroke="var(--serie-1)" />
      {validos.map((p) => (
        <circle key={p.i} className="ponto" cx={x(p.i)} cy={y(p.cmt!)} r={p.i === ativo ? 7 : 5} fill="var(--serie-1)" />
      ))}
    </>
  );
}

function RotulosEixo({ A, m, xr }: { A: number; m: { t: number; b: number }; xr: number }) {
  const { y, yTamis } = eixoY(A, m);
  return (
    <>
      {GRAUS_CMT.map((g) => (
        <text key={g} x={xr} y={y(g) + 4} textAnchor="end">{g}</text>
      ))}
      <text x={xr} y={yTamis} textAnchor="end">Tamis</text>
    </>
  );
}

/**
 * Evolução do CMT de um teto, no cartão do carrossel. Eixo y = graus (N a ++++), todos escritos;
 * embaixo de cada data, o Tamis daquela visita. O cartão inteiro é tocável e abre o gráfico ampliado.
 */
export function GraficoCmt({ titulo, pontos }: { titulo: string; pontos: PontoCmt[] }) {
  const L = 240;
  const A = 190;
  const m = { e: 46, d: 8, t: 10, b: 50 };
  const folga = 16;
  const w = L - m.e - m.d - 2 * folga;
  const x = (i: number) => m.e + folga + (pontos.length <= 1 ? w / 2 : (i * w) / (pontos.length - 1));
  return (
    <figure>
      <figcaption>{titulo}</figcaption>
      <svg className="grafico" viewBox={`0 0 ${L} ${A}`} role="img" aria-label={`${titulo}. ${pontos.map(textoPonto).join('; ')}`}>
        <RotulosEixo A={A} m={m} xr={m.e - 8} />
        <Plotagem pontos={pontos} x={x} x1={m.e} x2={L - m.d} A={A} m={m} todasDatas={pontos.length <= 4} />
      </svg>
    </figure>
  );
}

/**
 * Gráfico ampliado (tela por cima). Os graus e a palavra Tamis ficam parados à esquerda;
 * as visitas ficam com espaço fixo entre si e, quando não cabem, deslizam para o lado (abre na mais recente).
 * Tocar numa visita mostra a data e os valores por extenso.
 */
function GraficoCmtAmpliado({ titulo, pontos }: { titulo: string; pontos: PontoCmt[] }) {
  const A = 300;
  const m = { t: 16, b: 58 };
  const E = 50;
  const ESPACO = 64;
  const rolagem = useRef<HTMLDivElement>(null);
  const [disp, setDisp] = useState(280);
  const [ativo, setAtivo] = useState<number | null>(pontos.length ? pontos.length - 1 : null);

  useLayoutEffect(() => {
    const el = rolagem.current;
    if (!el) return;
    const medir = () => setDisp(el.clientWidth);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const L = Math.max(disp, pontos.length * ESPACO);
  useLayoutEffect(() => {
    const el = rolagem.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [L]);

  const x = (i: number) => (pontos.length <= 1 ? L / 2 : ESPACO / 2 + (i * (L - ESPACO)) / (pontos.length - 1));
  const sel = ativo != null ? pontos[ativo] : null;

  return (
    <figure className="grafico-ampliado">
      <div className="grafico-ampliado-corpo">
        <svg className="grafico grafico-eixo" width={E} height={A} viewBox={`0 0 ${E} ${A}`} aria-hidden="true">
          <RotulosEixo A={A} m={m} xr={E - 8} />
        </svg>
        <div className="grafico-ampliado-rolagem" ref={rolagem}>
          <svg className="grafico" width={L} height={A} viewBox={`0 0 ${L} ${A}`} role="img" aria-label={`${titulo}. ${pontos.map(textoPonto).join('; ')}`}>
            <Plotagem pontos={pontos} x={x} x1={0} x2={L} A={A} m={m} todasDatas ativo={ativo} />
            {pontos.map((p, i) => (
              <rect key={i} className="alvo" x={x(i) - ESPACO / 2} y={0} width={ESPACO} height={A} tabIndex={0} aria-label={textoPonto(p)} onFocus={() => setAtivo(i)} onClick={() => setAtivo(i)} />
            ))}
          </svg>
        </div>
      </div>
      <p className="grafico-ampliado-detalhe" aria-live="polite">{sel ? textoPonto(sel) : ''}</p>
    </figure>
  );
}

/** Janela (modal) com o gráfico ampliado de um teto, sobre a tela do animal; fecha no ✕, tocando fora, no Esc ou no voltar do celular. */
function TelaGrafico({ titulo, pontos, aoFechar }: { titulo: string; pontos: PontoCmt[]; aoFechar: () => void }) {
  const fechar = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    fechar.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && aoFechar();
    document.addEventListener('keydown', esc);
    const rolagemAntes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // O "voltar" do celular fecha a tela em vez de sair do animal.
    history.pushState({ graficoAberto: true }, '');
    const voltar = () => aoFechar();
    window.addEventListener('popstate', voltar);
    return () => {
      document.removeEventListener('keydown', esc);
      window.removeEventListener('popstate', voltar);
      document.body.style.overflow = rolagemAntes;
      if (history.state?.graficoAberto) history.back();
    };
  }, [aoFechar]);

  return (
    <div className="modal-fundo" onClick={(e) => e.target === e.currentTarget && aoFechar()}>
      <div className="modal-grafico" role="dialog" aria-modal="true" aria-labelledby="tela-grafico-titulo" data-testid="grafico-ampliado">
        <div className="modal-grafico-topo">
          <h2 id="tela-grafico-titulo">{titulo}</h2>
          <button ref={fechar} type="button" className="modal-fechar" aria-label="Fechar" title="Fechar" onClick={aoFechar}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <GraficoCmtAmpliado titulo={titulo} pontos={pontos} />
      </div>
    </div>
  );
}

/**
 * Um gráfico de CMT por cartão, lado a lado, deslizando com o dedo.
 * O pedaço do próximo cartão aparece na borda e os pontinhos embaixo mostram onde se está (e levam direto ao teto).
 * Tocar num cartão abre o gráfico daquele teto ampliado.
 */
export function CarrosselCmt({ series }: { series: { titulo: string; pontos: PontoCmt[] }[] }) {
  const trilho = useRef<HTMLDivElement>(null);
  const [atual, setAtual] = useState(0);
  const [aberto, setAberto] = useState<number | null>(null);
  const fecharTela = useCallback(() => setAberto(null), []);

  const aoRolar = () => {
    const el = trilho.current;
    if (!el) return;
    const cartoes = [...el.children] as HTMLElement[];
    if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 4) return setAtual(cartoes.length - 1);
    let melhor = 0;
    cartoes.forEach((c, i) => {
      if (Math.abs(c.offsetLeft - el.offsetLeft - el.scrollLeft) < Math.abs(cartoes[melhor].offsetLeft - el.offsetLeft - el.scrollLeft)) melhor = i;
    });
    setAtual(melhor);
  };

  const irPara = (i: number) => {
    const el = trilho.current;
    const c = el?.children[i] as HTMLElement | undefined;
    if (!el || !c) return;
    el.scrollTo({ left: c.offsetLeft - el.offsetLeft, behavior: 'smooth' });
    setAtual(i);
  };

  return (
    <div className="carrossel" role="region" aria-roledescription="carrossel" aria-label="Gráficos por teto">
      <div className="carrossel-trilho" ref={trilho} onScroll={aoRolar}>
        {series.map((s, i) => (
          <div
            key={s.titulo}
            className="carrossel-cartao"
            role="button"
            tabIndex={0}
            aria-roledescription="slide"
            aria-label={`${s.titulo}, ${i + 1} de ${series.length}. Abrir gráfico ampliado`}
            onClick={() => setAberto(i)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setAberto(i))}
          >
            <svg className="carrossel-ampliar" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />
            </svg>
            <GraficoCmt titulo={s.titulo} pontos={s.pontos} />
          </div>
        ))}
      </div>
      <div className="carrossel-pontos">
        {series.map((s, i) => (
          <button
            key={s.titulo}
            type="button"
            className="carrossel-ponto"
            aria-label={`Ver ${s.titulo}`}
            aria-current={i === atual ? 'true' : undefined}
            onClick={() => irPara(i)}
          />
        ))}
      </div>
      {aberto != null && createPortal(<TelaGrafico titulo={series[aberto].titulo} pontos={series[aberto].pontos} aoFechar={fecharTela} />, document.body)}
    </div>
  );
}

/** Barras horizontais em HTML (responsivas, com rótulo e valor em texto). */
export function Barras({ itens, rotuloValor }: { itens: { rotulo: string; pct: number; n: number; italico?: boolean }[]; rotuloValor?: (i: { pct: number; n: number }) => string }) {
  const max = Math.max(100, ...itens.map((i) => i.pct));
  return (
    <ul className="barras">
      {itens.map((i) => {
        const valor = rotuloValor ? rotuloValor(i) : `${i.n} (${formatarPct(Math.round(i.pct * 10) / 10)})`;
        return (
          <li key={i.rotulo} title={`${i.rotulo}: ${valor}`}>
            <span className="topo">
              <span style={{ fontStyle: i.italico ? 'italic' : undefined }}>{i.rotulo}</span>
              <span>{valor}</span>
            </span>
            <span className="trilho" aria-hidden="true">
              <span className="barra" style={{ display: 'block', width: `${(i.pct / max) * 100}%` }} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Duas séries de % ao longo das visitas (clínica e subclínica).
 * Segunda série tracejada (não depende só da cor), legenda e rótulo direto no último ponto.
 */
export function GraficoPrevalencia({ datas, series }: { datas: string[]; series: { nome: string; valores: number[] }[] }) {
  const [ativo, setAtivo] = useState<number | null>(null);
  const L = 340;
  const A = 180;
  const m = { e: 40, d: 70, t: 12, b: 24 };
  const w = L - m.e - m.d;
  const h = A - m.t - m.b;
  const topo = Math.max(10, Math.ceil(Math.max(...series.flatMap((s) => s.valores)) / 10) * 10);
  const x = (i: number) => m.e + (datas.length <= 1 ? w / 2 : (i * w) / (datas.length - 1));
  const y = (v: number) => m.t + h - (v / topo) * h;
  const cores = ['var(--serie-1)', 'var(--serie-2)'];
  const tracos = [undefined, '6 4'];
  const marcas = [0, topo / 2, topo];

  return (
    <figure style={{ margin: 0 }}>
      <ul className="legenda">
        {series.map((s, k) => (
          <li key={s.nome}>
            <svg width="22" height="10" aria-hidden="true">
              <line x1="1" x2="21" y1="5" y2="5" stroke={cores[k]} strokeWidth="2" strokeDasharray={tracos[k]} />
            </svg>
            {s.nome}
          </li>
        ))}
      </ul>
      <svg
        className="grafico"
        viewBox={`0 0 ${L} ${A}`}
        role="img"
        aria-label={`Evolução por visita. ${series
          .map((s) => `${s.nome}: ${s.valores.map((v, i) => `${formatarData(datas[i])} ${formatarPct(Math.round(v * 10) / 10)}`).join(', ')}`)
          .join('. ')}`}
      >
        {marcas.map((v) => (
          <g key={v}>
            <line className="grade" x1={m.e} x2={L - m.d} y1={y(v)} y2={y(v)} />
            <text x={m.e - 6} y={y(v) + 4} textAnchor="end">{v}%</text>
          </g>
        ))}
        {datas.map((d, i) =>
          i === 0 || i === datas.length - 1 || datas.length <= 4 ? (
            <text key={d + i} x={x(i)} y={A - 6} textAnchor={datas.length === 1 ? 'middle' : i === 0 ? 'start' : i === datas.length - 1 ? 'end' : 'middle'}>
              {dataCurta(d)}
            </text>
          ) : null,
        )}
        {ativo != null && <line className="grade" x1={x(ativo)} x2={x(ativo)} y1={m.t} y2={m.t + h} />}
        {series.map((s, k) => (
          <g key={s.nome}>
            <path className="linha" d={s.valores.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join(' ')} stroke={cores[k]} strokeDasharray={tracos[k]} />
            {s.valores.map((v, i) => (
              <circle key={i} className="ponto" cx={x(i)} cy={y(v)} r={4} fill={cores[k]} />
            ))}
            <text className="rotulo-forte" x={x(s.valores.length - 1) + 8} y={y(s.valores.at(-1) ?? 0) + 4 + (k ? 8 : -2)}>
              {formatarPct(Math.round((s.valores.at(-1) ?? 0) * 10) / 10)}
            </text>
          </g>
        ))}
        {datas.map((_, i) => (
          <rect
            key={i}
            className="alvo"
            x={x(i) - 14}
            y={m.t}
            width={28}
            height={h}
            onPointerEnter={() => setAtivo(i)}
            onPointerLeave={() => setAtivo(null)}
            onClick={() => setAtivo(i)}
          />
        ))}
      </svg>
      <p className="suave" style={{ margin: 0, fontSize: 'var(--fs-detalhe)', minHeight: '1.3em' }} aria-live="polite">
        {ativo != null
          ? `${formatarData(datas[ativo])}: ${series.map((s) => `${s.nome} ${formatarPct(Math.round(s.valores[ativo] * 10) / 10)}`).join(' · ')}`
          : 'Toque em uma visita para ver os valores.'}
      </p>
    </figure>
  );
}
