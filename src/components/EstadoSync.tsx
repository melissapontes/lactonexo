import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { APP } from '../config/app';
import { formatarDataHora } from '../lib/datas';
import { sincronizar } from '../sync/motor';
import { useEstadoSync } from '../sync/useEstadoSync';

const DIA = 24 * 60 * 60 * 1000;

/**
 * Selo compacto no topo: Online/Offline e, se houver, o número de alterações a enviar.
 * Tocar abre um painel pequeno com os detalhes e "Sincronizar agora".
 */
export function EstadoSync() {
  const s = useEstadoSync();
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  const local = useLocation();

  useEffect(() => setAberto(false), [local.pathname]);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => {
      if (!caixa.current?.contains(e.target as Node)) setAberto(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setAberto(false);
    document.addEventListener('pointerdown', fora);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', fora);
      document.removeEventListener('keydown', esc);
    };
  }, [aberto]);

  const r = s.ultimoResultado;
  let mensagem = '';
  if (r?.tipo === 'sem_servidor') mensagem = 'Servidor ainda não configurado. Os dados ficam guardados neste aparelho.';
  else if (r?.tipo === 'sessao') mensagem = r.mensagem;
  // O motivo técnico do erro nunca aparece na tela.
  else if (r?.tipo === 'erro') mensagem = 'Não foi possível sincronizar agora. Tentaremos de novo.';
  const pendenciaVelha = !!s.maisAntiga && Date.now() - new Date(s.maisAntiga).getTime() > APP.diasAlertaPendencias * DIA;
  const problema = r?.tipo === 'erro' || r?.tipo === 'sessao' || s.rejeitadas > 0 || pendenciaVelha;

  const textoPendentes =
    s.pendentes === 0 ? 'Tudo salvo' : `${s.pendentes} ${s.pendentes === 1 ? 'alteração pendente' : 'alterações pendentes'}`;

  return (
    <div className="sync" ref={caixa}>
      <button
        type="button"
        className={`sync-selo ${s.online ? 'on' : 'off'} ${problema ? 'problema' : ''}`}
        aria-expanded={aberto}
        aria-controls="sync-painel"
        aria-label={`${s.online ? 'Online' : 'Offline'}. ${textoPendentes}. Detalhes da sincronização`}
        data-testid="sync-selo"
        onClick={() => setAberto((a) => !a)}
      >
        <span className={`barra-rede ${s.online ? 'on' : 'off'}`} role="status" data-testid="estado-rede">
          <span className="ponto" aria-hidden="true" />
          {s.online ? 'Online' : 'Offline'}
        </span>
        {s.pendentes > 0 && (
          <span className="sync-contador" aria-hidden="true">
            {s.pendentes}
          </span>
        )}
      </button>
      <div id="sync-painel" className="sync-painel" hidden={!aberto} role="region" aria-label="Sincronização">
        <p className="sync-titulo" data-testid="pendentes">
          {textoPendentes}
        </p>
        {s.rejeitadas > 0 && (
          <Link to="/configuracoes#nao-sincronizadas" className="sync-alerta">
            {s.rejeitadas} não sincronizada(s)
          </Link>
        )}
        {pendenciaVelha && (
          <p className="sync-alerta" data-testid="pendencia-velha">
            Há alterações só neste aparelho há mais de {APP.diasAlertaPendencias} dias. Sincronize com sinal ou faça um{' '}
            <Link to="/configuracoes#backup">backup</Link>.
          </p>
        )}
        <p className="suave" data-testid="ultima-sync">
          Última sincronização: {s.ultimaSync ? formatarDataHora(s.ultimaSync) : 'nunca'}
        </p>
        {mensagem && <p className={problema ? 'sync-alerta' : 'suave'}>{mensagem}</p>}
        <button
          type="button"
          className="botao botao-primario"
          onClick={() => void sincronizar({ forcar: true })}
          disabled={!s.online || s.sincronizando}
          aria-busy={s.sincronizando}
        >
          {s.sincronizando ? 'Sincronizando…' : 'Sincronizar agora'}
        </button>
      </div>
    </div>
  );
}
