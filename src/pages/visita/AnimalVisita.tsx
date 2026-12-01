import { useEffect, useState } from 'react';
import { NaoEncontrado } from '../../components/ErroTela';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import type { Cmt, ExameTeto, Tamis, Teto } from '../../db/tipos';
import { Escolha } from '../../components/Campos';
import { GRAUS_CMT, IMPRESSO_CMT, IMPRESSO_TAMIS, NOME_TETO, tetosDe } from '../../modules/mastite/constantes';
import { registrarTubo } from '../../modules/mastite/dados';
import { salvar } from '../../sync/mutacoes';
import { FotosDo } from '../../components/Fotos';
import { CondutasDaVisita, descreverConduta } from '../../components/Condutas';
import { tituloPagina } from '../../config/app';
import { formatarData } from '../../lib/datas';
import './AnimalVisita.css';

const rotuloLinha = (e: ExameTeto) => e.posicao ?? `Teto ${e.linha}`;
const alterado = (e: ExameTeto) => e.tamis === 'positivo' || (!!e.cmt && ['++', '+++', '++++'].includes(e.cmt));

type Etapa = 'tamis' | 'cmt' | 'amostras' | 'conduta' | 'resumo';
const ETAPAS: Etapa[] = ['tamis', 'cmt', 'amostras', 'conduta', 'resumo'];
const ROTULO_ETAPA: Record<Etapa, string> = { tamis: 'Tamis', cmt: 'CMT', amostras: 'Tubos', conduta: 'Conduta', resumo: 'Resumo' };
const TITULO_ETAPA: Record<Etapa, string> = {
  tamis: 'Tamis (caneca)',
  cmt: 'CMT',
  amostras: 'Coleta de amostra e fotos',
  conduta: 'Conduta',
  resumo: 'Resumo',
};

/**
 * Exame do animal em etapas, uma por tela, com botões grandes para usar com uma mão:
 * Tamis (caneca) de todos os tetos → CMT de todos os tetos → amostras e fotos → conduta → resumo com ✓.
 * Cada teto é marcado um a um (sem atalho para marcar vários de uma vez).
 * A barrinha no topo mostra a etapa e leva a qualquer uma. Cada toque é salvo na hora (funciona sem internet).
 */
export function AnimalVisita() {
  const { id = '', va = '' } = useParams();
  const navegar = useNavigate();
  const visita = useLiveQuery(() => db.visita.get(id), [id]);
  const visitaAnimal = useLiveQuery(async () => (await db.visita_animal.get(va)) ?? null, [va]);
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
  const [compostoAberto, setCompostoAberto] = useState(false);
  const [doComposto, setDoComposto] = useState<string[]>([]);
  useEffect(() => {
    setPasso(0);
    setSel(0);
    setCompostoAberto(false);
    setDoComposto([]);
  }, [va]);
  useEffect(() => {
    if (animal && visita) document.title = tituloPagina(`${animal.identificacao} · ${formatarData(visita.data)}`);
  }, [animal, visita]);
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [passo]);

  if (visitaAnimal === null) return <NaoEncontrado texto="Este exame não está neste aparelho." />;
  if (!exames || !visitaAnimal) return <main className="conteudo">Carregando…</main>;

  const ultimo = ETAPAS.length - 1;
  const etapa = ETAPAS[Math.min(passo, ultimo)];
  const ir = (n: number) => setPasso(Math.max(0, Math.min(ultimo, n)));
  const feita = (e: Etapa, n: number) =>
    e === 'tamis'
      ? exames.length > 0 && exames.every((x) => !!x.tamis)
      : e === 'cmt'
        ? exames.length > 0 && exames.every((x) => !!x.cmt)
        : e === 'conduta'
          ? !!condutas?.length || passo > n
          : passo > n;

  const coletar = async (composto: boolean) => {
    if (!tubo.trim()) {
      // O botão Salvar do composto fica sempre ativo: sem número, só lembra de digitar.
      if (composto) {
        setAvisoTubo('Digite o nº do tubo.');
        document.getElementById('numero-tubo')?.focus();
      }
      return;
    }
    if (composto && !doComposto.length) {
      setAvisoTubo('Marque os tetos do tubo.');
      return;
    }
    const atual = exames[sel];
    if (!atual && !composto) return;
    // Composto: só os tetos que o vet marcou, na ordem do animal.
    const ids = composto ? exames.filter((e) => doComposto.includes(e.id)).map((e) => e.id) : [atual.id];
    if (!ids.length) return;
    const r = await registrarTubo(id, tubo, ids, composto ? 'composto' : 'teto');
    if (r.duplicado) setAvisoTubo(`O tubo ${tubo} já existe nesta visita. Use outro número.`);
    else {
      setAvisoTubo('');
      setTubo('');
      if (composto) {
        setCompostoAberto(false);
        setDoComposto([]);
      }
    }
  };
  const marcarNoComposto = (exameId: string) => {
    setAvisoTubo('');
    setDoComposto((atual) => (atual.includes(exameId) ? atual.filter((x) => x !== exameId) : [...atual, exameId]));
  };

  const tubosDoTeto = (exameId: string) => tubos?.filter((t) => t.tipo === 'teto' && t.exames.includes(exameId)) ?? [];
  const compostos = tubos?.filter((t) => t.tipo === 'composto') ?? [];
  const tetosDoComposto = (t: { exames: string[] }) =>
    exames.filter((e) => t.exames.includes(e.id)).map(rotuloLinha).join(', ');
  const textoCompostos = compostos.map((c) => `tubo ${c.numero_tubo} (${tetosDoComposto(c)})`).join('; ');
  const semRotulo = exames.some((e) => !e.posicao);
  const concluir = () => navegar(proximo ? `/visitas/${id}/animal/${proximo}` : `/visitas/${id}`);

  return (
    <main className="conteudo exame">
      <Link to={`/visitas/${id}`} className="voltar">Visita de {visita ? formatarData(visita.data) : '…'}</Link>
      <h1 className="exame-animal">
        {animal?.identificacao}
      </h1>

      <nav className="etapas" aria-label="Etapas do exame">
        {ETAPAS.map((e, n) => (
          <button
            key={e}
            type="button"
            className={`etapa ${n === passo ? 'atual' : ''} ${n !== passo && feita(e, n) ? 'feita' : ''}`}
            aria-current={n === passo ? 'step' : undefined}
            aria-label={`Etapa ${n + 1}: ${TITULO_ETAPA[e]}`}
            onClick={() => ir(n)}
            data-testid={`etapa-${ROTULO_ETAPA[e]}`}
          >
            <span className="etapa-barra" aria-hidden="true" />
            <span className="etapa-rotulo" aria-hidden="true">{ROTULO_ETAPA[e]}</span>
          </button>
        ))}
      </nav>
      <h2 className="etapa-titulo">{TITULO_ETAPA[etapa]}</h2>

      {etapa === 'tamis' && (
        <section className="exame-passo" aria-label="Tamis (caneca)">
          {exames.map((e) => (
            <div key={e.id} className="linha-teto" data-testid={`linha-${rotuloLinha(e)}`}>
              <p className="linha-teto-nome">Teto {rotuloLinha(e)}</p>
              {semRotulo && (
                <Escolha<Teto>
                  rotulo={`Posição do teto ${e.linha}`}
                  opcoes={tetosDe(animal?.especie)}
                  valor={e.posicao}
                  aoEscolher={(posicao) => void salvar('exame_teto', { id: e.id, posicao })}
                />
              )}
              <Escolha<Tamis>
                rotulo={`Tamis (caneca) ${rotuloLinha(e)}`}
                opcoes={['negativo', 'positivo']}
                valor={e.tamis}
                rotuloOpcao={(o) => (o === 'negativo' ? 'Negativo' : 'Positivo')}
                aoEscolher={(tamis) => void salvar('exame_teto', { id: e.id, tamis })}
                classe="escolha-2 escolha-tamis"
                testid={`tamis-${rotuloLinha(e)}`}
              />
            </div>
          ))}
        </section>
      )}

      {etapa === 'cmt' && (
        <section className="exame-passo" aria-label="CMT">
          {exames.map((e) => (
            <div key={e.id} className="linha-teto">
              <p className="linha-teto-nome">Teto {rotuloLinha(e)}</p>
              <Escolha<Cmt>
                rotulo={`CMT ${rotuloLinha(e)}`}
                opcoes={GRAUS_CMT}
                valor={e.cmt}
                aoEscolher={(cmt) => void salvar('exame_teto', { id: e.id, cmt })}
                classe="escolha-cmt escolha-cmt-linha"
                testid={`cmt-${rotuloLinha(e)}`}
              />
            </div>
          ))}
        </section>
      )}

      {etapa === 'amostras' && (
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
            <input
              id="numero-tubo"
              inputMode="numeric"
              value={tubo}
              onChange={(e) => {
                setTubo(e.target.value);
                setAvisoTubo('');
              }}
              autoComplete="off"
            />
          </label>
          <div className="form-linha">
            <button type="button" className="botao" disabled={!tubo.trim()} onClick={() => void coletar(false)}>
              Tubo deste teto
            </button>
            <button
              type="button"
              className="botao"
              aria-expanded={compostoAberto}
              onClick={() => setCompostoAberto((v) => !v)}
              data-testid="abrir-composto"
            >
              Tubo composto
            </button>
          </div>
          {compostoAberto && (
            <div className="cartao composto-tetos" data-testid="composto-tetos">
              <p className="rotulo-grupo" id="t-composto">Tetos do tubo composto</p>
              <div className="escolha escolha-texto" role="group" aria-labelledby="t-composto">
                {exames.map((e) => {
                  const marcado = doComposto.includes(e.id);
                  return (
                    <button
                      key={e.id}
                      type="button"
                      className={`botao escolha-op ${marcado ? 'marcado' : ''}`}
                      aria-pressed={marcado}
                      onClick={() => marcarNoComposto(e.id)}
                      data-testid={`composto-${rotuloLinha(e)}`}
                    >
                      {rotuloLinha(e)}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className="botao botao-primario"
                onClick={() => void coletar(true)}
                data-testid="salvar-composto"
              >
                Salvar
              </button>
            </div>
          )}
          {avisoTubo && <p className="mensagem-erro" role="alert">{avisoTubo}</p>}
          {compostos.length > 0 && <p className="suave" style={{ margin: 0 }} data-testid="compostos">Composto: {textoCompostos}</p>}
          {exames[sel] && (
            <>
              <p className="rotulo-grupo">Fotos do teto {rotuloLinha(exames[sel])}</p>
              <FotosDo tabela="exame_teto" id={exames[sel].id} />
            </>
          )}
        </section>
      )}

      {etapa === 'conduta' && (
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

      {etapa === 'resumo' && (
        <section className="exame-passo" aria-label="Resumo do animal">
          <ul className="resumo-tetos">
            {exames.map((e) => (
              <li key={e.id}>
                <button type="button" className={`cartao resumo-teto ${alterado(e) ? 'alterado' : ''}`} onClick={() => ir(0)} data-testid={`resumo-${rotuloLinha(e)}`}>
                  <strong>{rotuloLinha(e)}</strong>
                  <span>Tamis {e.tamis ? IMPRESSO_TAMIS[e.tamis] : '?'}</span>
                  <span>CMT {e.cmt ? IMPRESSO_CMT[e.cmt] : '?'}</span>
                  {tubosDoTeto(e.id).length > 0 && (
                    <span className="suave">{tubosDoTeto(e.id).map((t) => `tubo ${t.numero_tubo}`).join(', ')}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          {compostos.length > 0 && <p className="suave" style={{ margin: 0 }}>Composto: {textoCompostos}</p>}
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

      <nav className="exame-rodape" aria-label="Navegar entre etapas">
        {passo > 0 ? (
          <button type="button" className="botao" onClick={() => ir(passo - 1)}>‹ Voltar</button>
        ) : (
          <span />
        )}
        {etapa !== 'resumo' && (
          <button type="button" className="botao botao-primario" onClick={() => ir(passo + 1)}>Próximo ›</button>
        )}
      </nav>
    </main>
  );
}
