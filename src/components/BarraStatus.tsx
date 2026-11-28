import { Link } from 'react-router-dom';
import { APP } from '../config/app';
import { useEstadoSync } from '../sync/useEstadoSync';
import { Logo } from './Logo';
import { IconeSino } from './IconeSino';
import { MenuPrincipal } from './MenuPrincipal';
import { EstadoSync } from './EstadoSync';
import { IndicadorSalvo } from './IndicadorSalvo';
import { useAvisos } from '../pages/Avisos';
import './BarraStatus.css';

const DIA = 24 * 60 * 60 * 1000;

/** Topo em uma linha: marca, estado da sincronização (selo compacto), avisos e menu. */
export function BarraStatus() {
  const s = useEstadoSync();
  const avisos = useAvisos();
  const pendenciaVelha = s.maisAntiga && Date.now() - new Date(s.maisAntiga).getTime() > APP.diasAlertaPendencias * DIA;

  return (
    <header className="barra" data-testid="barra-status">
      <div className="barra-linha">
        <Link to="/" className="barra-marca" aria-label={`${APP.nome}, início`}>
          <Logo tamanho={28} />
          <span>{APP.nome}</span>
        </Link>
        <div className="barra-acoes">
          <IndicadorSalvo />
          <EstadoSync />
          <Link to="/avisos" className={`barra-avisos ${avisos?.length ? 'tem' : ''}`} data-testid="avisos" aria-label={avisos?.length ? `${avisos.length} avisos` : 'Avisos'}>
            <IconeSino />
            {avisos?.length ? <span className="contador">{avisos.length}</span> : null}
          </Link>
          <MenuPrincipal />
        </div>
      </div>
      {s.conflitos > 0 && (
        <div className="barra-linha barra-detalhe">
          <Link to="/conflitos" className="selo selo-alerta" data-testid="conflitos">
            {s.conflitos} {s.conflitos === 1 ? 'conflito' : 'conflitos'} para revisar
          </Link>
        </div>
      )}
      {pendenciaVelha && (
        <p className="barra-aviso" role="alert">
          Há alterações guardadas só neste aparelho há mais de {APP.diasAlertaPendencias} dias. Sincronize assim que
          tiver sinal ou faça um <Link to="/configuracoes#backup">backup</Link>.
        </p>
      )}
    </header>
  );
}
