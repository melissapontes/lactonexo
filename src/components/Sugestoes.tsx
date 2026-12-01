import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { carregarHistorico } from '../modules/mastite/historico';
import { hojeISO } from '../modules/mastite/dados';
import { avaliarRegras, comEstado, dispensarSugestao, nomeRegra, reabrirSugestao, regrasDoModulo, type EstadoSugestao, type Sugestao } from '../modules/mastite/regras';
import { FormConduta } from './Condutas';

export type SugestaoComEstado = Sugestao & { estado: EstadoSugestao };

/** Sugestões de uma propriedade (todas ou de um animal). Recalcula sozinho quando os dados mudam. */
export function useSugestoes(propriedadeId: string | undefined, animalId?: string) {
  return useLiveQuery(async () => {
    if (!propriedadeId) return [];
    const [regras, h] = await Promise.all([regrasDoModulo(), carregarHistorico(propriedadeId)]);
    const todas = avaliarRegras(regras, h, hojeISO());
    return comEstado(animalId ? todas.filter((s) => s.animal_id === animalId) : todas);
  }, [propriedadeId, animalId]);
}

/** Resultados ("Tamis (caneca) +", "CMT +++") em destaque, como nas telas do exame. */
const RESULTADO = /(Tamis \(caneca\) [+-]|CMT (?:N|T|-|\+{1,4})(?=[\s,;.)]|$))/;
function comResultados(texto: string) {
  return texto.split(RESULTADO).map((parte, i) => (i % 2 ? <span key={i} className="resultado">{parte}</span> : parte));
}

const ROTULO_ESTADO: Record<EstadoSugestao, string> = {
  aberta: 'Aberta',
  dispensado: 'Sem conduta',
  conduta_registrada: 'Conduta registrada',
};

/**
 * Lista de sugestões. Sempre SUGESTÃO: o vet decide, registra a conduta ou dispensa.
 */
export function ListaSugestoes({ sugestoes, mostrarAnimal = false }: { sugestoes: SugestaoComEstado[]; mostrarAnimal?: boolean }) {
  const [conduta, setConduta] = useState<string | null>(null);
  const [verRespondidas, setVerRespondidas] = useState(false);
  const abertas = sugestoes.filter((s) => s.estado === 'aberta');
  const respondidas = sugestoes.filter((s) => s.estado !== 'aberta');
  const lista = verRespondidas ? [...abertas, ...respondidas] : abertas;

  return (
    <>
      {!abertas.length && <p className="suave vazio">Nenhuma sugestão aberta.</p>}
      <ul className="lista-cartoes" aria-label="Sugestões">
        {lista.map((s) => (
          <li key={s.id} className="cartao sugestao" data-testid="sugestao" data-estado={s.estado}>
            {mostrarAnimal ? (
              <strong className="sugestao-titulo"><Link to={`/animais/${s.animal_id}`}>{s.identificacao}</Link></strong>
            ) : (
              <strong className="sugestao-titulo">{nomeRegra(s.tipo)}</strong>
            )}
            <span className="suave">
              {mostrarAnimal ? nomeRegra(s.tipo) : null}
              {mostrarAnimal && s.estado !== 'aberta' ? ' · ' : null}
              {s.estado !== 'aberta' ? ROTULO_ESTADO[s.estado] : null}
            </span>
            <p className="sugestao-texto">
              {s.mensagem.split('\n').map((linha, i) => (
                <span key={i} className="sugestao-linha">{comResultados(linha)}</span>
              ))}
            </p>
            {conduta === s.id ? (
              <FormConduta visitaAnimalId={s.visita_animal_id} origem={s} aoTerminar={() => setConduta(null)} />
            ) : s.estado === 'aberta' ? (
              <div className="sugestao-acoes acoes-circulo">
                <span className="acao-com-legenda">
                  <button type="button" className="botao botao-primario botao-circulo" aria-label="Registrar conduta" onClick={() => setConduta(s.id)}>
                    <span aria-hidden="true">✓</span>
                  </button>
                  <span aria-hidden="true">Registrar conduta</span>
                </span>
                <span className="acao-com-legenda">
                  <button type="button" className="botao botao-circulo botao-fechar" aria-label="Sem conduta" onClick={() => void dispensarSugestao(s)}>
                    <span aria-hidden="true">✕</span>
                  </button>
                  <span aria-hidden="true">Sem conduta</span>
                </span>
              </div>
            ) : (
              s.estado === 'dispensado' && (
                <div className="sugestao-acoes">
                  <button type="button" className="botao botao-pequeno" onClick={() => void reabrirSugestao(s)}>Reabrir</button>
                </div>
              )
            )}
          </li>
        ))}
      </ul>
      {respondidas.length > 0 && (
        <button type="button" className="botao botao-pequeno" style={{ alignSelf: 'flex-start' }} onClick={() => setVerRespondidas((v) => !v)} aria-expanded={verRespondidas}>
          {verRespondidas ? 'Ocultar respondidas' : `Ver respondidas (${respondidas.length})`}
        </button>
      )}
      <p className="suave" style={{ fontSize: '0.85rem', margin: 0 }}>As sugestões vêm das regras em Configurações. A decisão é sempre do veterinário.</p>
    </>
  );
}
