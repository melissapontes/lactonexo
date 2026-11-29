import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import type { Cmt, ExameTeto, Tamis, Teto } from '../../db/tipos';
import { Escolha } from '../../components/Campos';
import { GRAUS_CMT, IMPRESSO_CMT, IMPRESSO_TAMIS, NOME_TETO, TETOS } from '../../modules/mastite/constantes';
import { registrarTubo } from '../../modules/mastite/dados';
import { salvar } from '../../sync/mutacoes';
import { FotosDo } from '../../components/Fotos';
import { CondutasDaVisita, descreverConduta } from '../../components/Condutas';
import { tituloPagina } from '../../config/app';
import { formatarData } from '../../lib/datas';
import './AnimalVisita.css';

const rotuloLinha = (e: ExameTeto) => e.posicao ?? `Teto ${e.linha}`;
const alterado = (e: ExameTeto) => e.tamis === 'positivo' || (!!e.cmt && ['++', '+++', '++++'].includes(e.cmt));

type Etapa = { tipo: 'tamis' } | { tipo: 'cmt'; i: number } | { tipo: 'amostras' } | { tipo: 'conduta' } | { tipo: 'resumo' };

/**
 * Exame do animal em etapas, uma por tela, com botões grandes para usar com uma mão:
 * Tamis dos tetos → CMT de cada teto → amostras e fotos → conduta → resumo com ✓.
 * A barrinha no topo mostra a etapa e leva a qualquer uma. Cada toque é salvo na hora (funciona sem internet).
 */
export function AnimalVisita() {
  const { id = '', va = '' } = useParams();
  const navegar = useNavigate();
  const visita = useLiveQuery(() => db.visita.get(id), [id]);
  const visitaAnimal = useLiveQuery(() => db.visita_animal.get(va), [va]);
  const animal = useLiveQuery(() => (visitaAnimal ? db.animal.get(visitaAnimal.animal_id) : undefined), [visitaAnimal?.animal_id]);
  const exames = useLiveQuery(
    async () => (await db.exame_teto.where('visita_animal_id').equals(va).filter((e) => !e.excluido_em).toArray()).sort((a, b) => a.linha - b.linha),
    [va],
  );
  const proximo = useLiveQuery(async () => {
    const todos = (await db.visita_animal.where('visita_id').equals(id).filter((x) => !x.excluido_em).toArray()).sort((a, b) => a.ordem - b.ordem);
    return todos[todos.findIndex((x) => x.id === va) + 1]?.id;
  }, [id, va]);
  const tubos = useLiveQuery(async () => {
    const ids = new Set(exames?.map((e) => e.id));
    const origens = await db.amostra_origem.filter((o) => !o.excluido_em && ids.has(o.exame_teto_id)).toArray();
    const amostras = await db.amostra.bulkGet([...new Set(origens.map((o) => o.amostra_id))]);
    return amostras
      .filter((a) => a && !a.excluido_em)
      .map((a) => ({ ...a!, exames: origens.filter((o) => o.amostra_id === a!.id).map((o) => o.exame_teto_id) }));
  }, [exames]);
  const condutas = useLiveQuery(() => db.conduta.where('visita_animal_id').equals(va).filter((c) => !c.excluido_em).toArray(), [va]);

  const [passo, setPasso] = useState(0);
  const [sel, setSel] = useState(0);
  const [tubo, setTubo] = useState('');
  const [avisoTubo, setAvisoTubo] = useState('');
  useEffect(() => {
    setPasso(0);
    setSel(0);
  }, [va]);
  useEffect(() => {
    if (animal && visita) document.title = tituloPagina(`${animal.identificacao} · ${formatarData(visita.data)}`);
  }, [animal, visita]);
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [passo]);

  if (!exames || !visitaAnimal) return <main className="conteudo">Carregando…</main>;

  const etapas: Etapa[] = [{ tipo: 'tamis' }, ...exames.map((_, i) => ({ tipo: 'cmt' as const, i })), { tipo: 'amostras' }, { tipo: 'conduta' }, { tipo: 'resumo' }];
  const ultimo = etapas.length - 1;
  const etapa = etapas[Math.min(passo, ultimo)];
  const ir = (n: number) => setPasso(Math.max(0, Math.min(ultimo, n)));
  const passoAmostras = etapas.findIndex((e) => e.tipo === 'amostras');

  const rotuloEtapa = (e: Etapa) =>
    e.tipo === 'tamis' ? 'Tamis' : e.tipo === 'cmt' ? rotuloLinha(exames[e.i]) : e.tipo === 'amostras' ? 'Tubos' : e.tipo === 'conduta' ? 'Conduta' : 'Resumo';
  const tituloEtapa = (e: Etapa) =>
    e.tipo === 'tamis'
      ? 'Tamis (caneca)'
      : e.tipo === 'cmt'
        ? `CMT · ${exames[e.i].posicao ? `${exames[e.i].posicao} ${NOME_TETO[exames[e.i].posicao!]}` : `Teto ${exames[e.i].linha}`}`
        : e.tipo === 'amostras'
          ? 'Coleta de amostra e fotos'
          : e.tipo === 'conduta'
            ? 'Conduta'
            : 'Resumo';
  const feita = (e: Etapa, n: number) =>
    e.tipo === 'tamis' ? exames.every((x) => x.tamis) : e.tipo === 'cmt' ? !!exames[e.i].cmt : e.tipo === 'conduta' ? !!condutas?.length || passo > n : passo > n;

  const tudoNegativo = async () => {
    for (const e of exames) await salvar('exame_teto', { id: e.id, tamis: e.tamis ?? 'negativo', cmt: e.cmt ?? 'N' });
    ir(passoAmostras);
  };

  const coletar = async (composto: boolean) => {
    if (!tubo.trim()) return;
    const atual = exames[sel];
    if (!atual && !composto) return;
    const r = await registrarTubo(id, tubo, composto ? exames.map((e) => e.id) : [atual.id], composto ? 'composto' : 'teto');
    if (r.duplicado) setAvisoTubo(`O tubo ${tubo} já existe nesta visita. Use outro número.`);
    else {
      setAvisoTubo('');
      setTubo('');
    }
  };

  const tubosDoTeto = (exameId: string) => tubos?.filter((t) => t.tipo === 'teto' && t.exames.includes(exameId)) ?? [];
  const compostos = tubos?.filter((t) => t.tipo === 'composto') ?? [];
  const semRotulo = exames.some((e) => !e.posicao);
  const concluir = () => navegar(proximo ? `/visitas/${id}/animal/${proximo}` : `/visitas/${id}`);

  return (
    <main className="conteudo exame">
      <Link to={`/visitas/${id}`} className="voltar">Visita de {visita ? formatarData(visita.data) : '…'}</Link>
      <h1 className="exame-animal">
        {visitaAnimal.ordem}. {animal?.identificacao}
      </h1>

      <nav className="etapas" aria-label="Etapas do exame">
        {etapas.map((e, n) => (
          <button
            key={n}
            type="button"
            className={`etapa ${n === passo ? 'atual' : ''} ${feita(e, n) ? 'feita' : ''} ${e.tipo === 'cmt' && alterado(exames[e.i]) ? 'alterada' : ''}`}
            aria-current={n === passo ? 'step' : undefined}
            aria-label={`Etapa ${n + 1}: ${tituloEtapa(e)}`}
            onClick={() => ir(n)}
            data-testid={`etapa-${rotuloEtapa(e)}`}
            data-valor={e.tipo === 'cmt' ? (exames[e.i].cmt ?? '') : undefined}
          >
            <span className="etapa-barra" aria-hidden="true" />
            <span className="etapa-rotulo" aria-hidden="true">{rotuloEtapa(e)}</span>
          </button>
        ))}
      </nav>
      <p className="etapa-contador suave">
        Etapa {passo + 1} de {etapas.length}
      </p>
      <h2 className="etapa-titulo">{tituloEtapa(etapa)}</h2>

      {etapa.tipo === 'tamis' && (
        <section className="exame-passo" aria-label="Tamis dos tetos">
          {exames.map((e) => (
            <div key={e.id} className="linha-tamis">
              <span className="linha-tamis-teto">{rotuloLinha(e)}</span>
              <Escolha<Tamis>
                rotulo={`Tamis ${rotuloLinha(e)}`}
                opcoes={['negativo', 'positivo']}
                valor={e.tamis}
                rotuloOpcao={(o) => (o === 'negativo' ? 'Negativo' : 'Positivo')}
                aoEscolher={async (tamis) => {
                  const faltavam = exames.filter((x) => !x.tamis && x.id !== e.id).length;
                  await salvar('exame_teto', { id: e.id, tamis });
                  if (!e.tamis && faltavam === 0) ir(passo + 1);
                }}
                classe="escolha-2"
                testid={`tamis-${rotuloLinha(e)}`}
              />
            </div>
          ))}
        </section>
      )}

      {etapa.tipo === 'cmt' && (
        <section className="exame-passo" aria-label={`CMT ${rotuloLinha(exames[etapa.i])}`}>
          {semRotulo && (
            <>
              <p className="rotulo-grupo">Posição do teto</p>
              <Escolha<Teto>
                rotulo="Posição do teto"
                opcoes={TETOS}
                valor={exames[etapa.i].posicao}
                aoEscolher={(posicao) => void salvar('exame_teto', { id: exames[etapa.i].id, posicao })}
              />
            </>
          )}
          <p className="suave" style={{ margin: 0 }}>
            Tamis {exames[etapa.i].tamis ? IMPRESSO_TAMIS[exames[etapa.i].tamis!] : '?'}
          </p>
          <Escolha<Cmt>
            rotulo="CMT"
            opcoes={GRAUS_CMT}
            valor={exames[etapa.i].cmt}
            aoEscolher={async (cmt) => {
              await salvar('exame_teto', { id: exames[etapa.i].id, cmt });
              ir(passo + 1);
            }}
            classe="escolha-cmt escolha-grande"
            testid="cmt"
          />
        </section>
      )}

      {etapa.tipo === 'amostras' && (
        <section className="exame-passo" aria-label="Coleta de amostra">
          <p className="suave" style={{ margin: 0 }}>Toque no teto da amostra.</p>
          <div className="tetos" role="group" aria-label="Tetos">
            {exames.map((e, i) => (
              <button
                key={e.id}
                type="button"
                className={`teto ${i === sel ? 'ativo' : ''} ${alterado(e) ? 'alterado' : ''}`}
                aria-pressed={i === sel}
                aria-label={`${e.posicao ? NOME_TETO[e.posicao] : `Teto ${e.linha} sem rótulo`}: Tamis ${e.tamis ?? 'não informado'}, CMT ${e.cmt ?? 'não informado'}`}
                onClick={() => setSel(i)}
                data-testid={`teto-${rotuloLinha(e)}`}
              >
                <span className="teto-nome">{rotuloLinha(e)}</span>
                <span className="teto-valores">
                  <span>Tamis {e.tamis ? IMPRESSO_TAMIS[e.tamis] : '?'}</span>
                  <span>CMT {e.cmt ? IMPRESSO_CMT[e.cmt] : '?'}</span>
                </span>
                {tubosDoTeto(e.id).map((t) => (
                  <span key={t.id} className="selo">tubo {t.numero_tubo}</span>
                ))}
              </button>
            ))}
          </div>
          <label className="campo">
            Nº do tubo
            <input inputMode="numeric" value={tubo} onChange={(e) => setTubo(e.target.value)} autoComplete="off" />
          </label>
          <div className="form-linha">
            <button type="button" className="botao" disabled={!tubo.trim()} onClick={() => void coletar(false)}>
              Tubo deste teto
            </button>
            <button type="button" className="botao" disabled={!tubo.trim()} onClick={() => void coletar(true)}>
              Tubo composto
            </button>
          </div>
          {avisoTubo && <p className="aviso aviso-alerta" role="alert">{avisoTubo}</p>}
          {compostos.length > 0 && <p className="suave" style={{ margin: 0 }}>Composto: {compostos.map((c) => `tubo ${c.numero_tubo}`).join(', ')}</p>}
          {exames[sel] && (
            <>
              <p className="rotulo-grupo">Fotos do teto {rotuloLinha(exames[sel])}</p>
              <FotosDo tabela="exame_teto" id={exames[sel].id} />
            </>
          )}
        </section>
      )}

      {etapa.tipo === 'conduta' && (
        <section className="exame-passo" aria-label="Conduta">
          <CondutasDaVisita visitaAnimalId={va} />
          {animal && (
            <Link to={`/animais/${animal.id}`} className="cartao cartao-link">
              <strong>Histórico e sugestões</strong>
              <span className="suave">{animal.identificacao}</span>
            </Link>
          )}
        </section>
      )}

      {etapa.tipo === 'resumo' && (
        <section className="exame-passo" aria-label="Resumo do animal">
          <ul className="resumo-tetos">
            {exames.map((e, i) => (
              <li key={e.id}>
                <button type="button" className={`cartao resumo-teto ${alterado(e) ? 'alterado' : ''}`} onClick={() => ir(i + 1)} data-testid={`resumo-${rotuloLinha(e)}`}>
                  <strong>{rotuloLinha(e)}</strong>
                  <span>Tamis {e.tamis ? IMPRESSO_TAMIS[e.tamis] : '?'}</span>
                  <span>CMT {e.cmt ? IMPRESSO_CMT[e.cmt] : '?'}</span>
                  <span className="suave">{tubosDoTeto(e.id).map((t) => `tubo ${t.numero_tubo}`).join(', ') || '—'}</span>
                </button>
              </li>
            ))}
          </ul>
          {compostos.length > 0 && <p className="suave" style={{ margin: 0 }}>Composto: {compostos.map((c) => `tubo ${c.numero_tubo}`).join(', ')}</p>}
          <p style={{ margin: 0 }}>
            <strong>Conduta:</strong> {condutas?.length ? condutas.map(descreverConduta).join('; ') : <span className="suave">nenhuma</span>}
          </p>
          <div className="acoes-circulo">
            <span className="acao-com-legenda">
              <button type="button" className="botao botao-primario botao-circulo" aria-label={proximo ? 'Próximo animal' : 'Concluir animal'} onClick={concluir} data-testid="concluir-animal">
                <span aria-hidden="true">✓</span>
              </button>
              <span aria-hidden="true">{proximo ? 'Próximo animal' : 'Concluir'}</span>
            </span>
            <span className="acao-com-legenda">
              <button type="button" className="botao botao-circulo botao-fechar" aria-label="Fechar" onClick={() => navegar(`/visitas/${id}`)}>
                <span aria-hidden="true">✕</span>
              </button>
              <span aria-hidden="true">Fechar</span>
            </span>
          </div>
        </section>
      )}

      {(etapa.tipo === 'tamis' || etapa.tipo === 'cmt') && (
        <button type="button" className="botao botao-pequeno" style={{ alignSelf: 'flex-end' }} onClick={() => void tudoNegativo()}>
          Restantes negativos
        </button>
      )}

      {etapa.tipo !== 'resumo' && (
        <nav className="exame-rodape" aria-label="Navegar entre etapas">
          {passo > 0 ? (
            <button type="button" className="botao" onClick={() => ir(passo - 1)}>‹ Voltar</button>
          ) : (
            <span />
          )}
          <button type="button" className="botao botao-primario" onClick={() => ir(passo + 1)}>Próximo ›</button>
        </nav>
      )}
    </main>
  );
}
