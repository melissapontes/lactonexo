import { Fab } from '../../components/Fab';
import { NaoEncontrado } from '../../components/ErroTela';
import { Fragment, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import type { StatusVisita } from '../../db/tipos';
import { CampoAuto, CampoEscolha } from '../../components/Campos';
import { adicionarAnimalNaVisita } from '../../modules/mastite/dados';
import { gruposPorEspecie, IMPRESSO_CMT } from '../../modules/mastite/constantes';
import { excluir, salvar } from '../../sync/mutacoes';
import { usePodeExcluir } from '../../sync/usePodeExcluir';
import { STATUS_VISITA } from '../Propriedade';
import { CabecalhoVisita } from './CabecalhoVisita';
import { confirmar } from '../../components/Confirmar';

/** Lista de animais da visita e inclusão de animais. */
export function Visita() {
  const { id = '' } = useParams();
  const navegar = useNavigate();
  const v = useLiveQuery(async () => (await db.visita.get(id)) ?? null, [id]);
  const linhas = useLiveQuery(async () => {
    const vas = (await db.visita_animal.where('visita_id').equals(id).filter((x) => !x.excluido_em).toArray()).sort((a, b) => a.ordem - b.ordem);
    return Promise.all(
      vas.map(async (va) => ({
        va,
        animal: await db.animal.get(va.animal_id),
        exames: (await db.exame_teto.where('visita_animal_id').equals(va.id).filter((e) => !e.excluido_em).toArray()).sort((a, b) => a.linha - b.linha),
      })),
    );
  }, [id]);
  const disponiveis = useLiveQuery(async () => {
    if (!v) return [];
    const na = new Set(linhas?.map((l) => l.va.animal_id));
    return (await db.animal.where('propriedade_id').equals(v.propriedade_id).filter((a) => !a.excluido_em && a.ativo && !na.has(a.id)).toArray()).sort((a, b) =>
      a.identificacao.localeCompare(b.identificacao, 'pt-BR', { numeric: true }),
    );
  }, [v, linhas]);
  const [novo, setNovo] = useState('');
  const podeExcluir = usePodeExcluir();

  if (v === undefined) return <main className="conteudo">Carregando…</main>;
  if (!v) return <NaoEncontrado texto="Esta visita não está neste aparelho." />;

  async function incluir(animal_id: string) {
    const va = await adicionarAnimalNaVisita(id, animal_id);
    navegar(`/visitas/${id}/animal/${va}`);
  }

  const busca = novo.trim().toLocaleLowerCase('pt-BR');
  const sugeridos = (disponiveis ?? []).filter((a) => !busca || a.identificacao.toLocaleLowerCase('pt-BR').includes(busca)).slice(0, 12);

  return (
    <main className="conteudo">
      <CabecalhoVisita visitaId={id} pagina="Animais" />

      <section className="secao" aria-labelledby="t-dados">
        <h2 id="t-dados" className="secao-titulo">Dados da visita</h2>
        <div className="cartao grade-campos">
          <CampoAuto tabela="visita" id={id} campo="data" valor={v.data} rotulo="Data da visita" tipo="date" obrigatorio />
          <CampoAuto tabela="visita" id={id} campo="instituicao" valor={v.instituicao} rotulo="Instituição / laboratório" />
          <CampoEscolha<StatusVisita>
            rotulo="Situação"
            opcoes={Object.keys(STATUS_VISITA) as StatusVisita[]}
            valor={v.status}
            rotuloOpcao={(k) => STATUS_VISITA[k]}
            aoEscolher={(status) => status && void salvar('visita', { id, status })}
          />
        </div>
      </section>

      <section className="secao" aria-labelledby="t-animais">
        <h2 id="t-animais" className="secao-titulo">
          Animais examinados {linhas?.length ? <span className="contagem">{linhas.length}</span> : null}
        </h2>

        <form
          className="cartao form-incluir"
          aria-label="Incluir animal na visita"
          onSubmit={async (e) => {
            e.preventDefault();
            const identificacao = novo.trim();
            if (!identificacao) return;
            const existente = await db.animal.where('[propriedade_id+identificacao]').equals([v.propriedade_id, identificacao]).filter((a) => !a.excluido_em).first();
            // Animal novo digitado na visita: mesma espécie do último animal cadastrado na propriedade (vaca se não houver).
            const ultimo = existente
              ? undefined
              : (await db.animal.where('propriedade_id').equals(v.propriedade_id).filter((a) => !a.excluido_em).toArray()).sort((a, b) =>
                  b.criado_em.localeCompare(a.criado_em),
                )[0];
            const especie = ultimo?.especie ?? 'vaca';
            const animal_id =
              existente?.id ??
              (await salvar('animal', {
                propriedade_id: v.propriedade_id,
                identificacao,
                especie,
                categoria: especie === 'cabra' ? 'Cabra em lactação' : 'Vaca em lactação',
                ativo: true,
              }));
            setNovo('');
            await incluir(animal_id);
          }}
        >
          <div className="form-incluir-linha">
            <label className="campo">
              Incluir animal (número ou nome)
              <input id="incluir-animal" name="novo" value={novo} onChange={(e) => setNovo(e.target.value)} autoComplete="off" enterKeyHint="go" />
            </label>
            <button type="submit" className="botao botao-primario botao-circulo" aria-label="Incluir animal" title="Incluir animal" disabled={!novo.trim()}>
              <span aria-hidden="true">✓</span>
            </button>
          </div>
          {sugeridos.length > 0 && (
            <div role="group" aria-label="Animais da propriedade">
              {gruposPorEspecie(sugeridos, (a) => a.especie).map((g) => (
                <Fragment key={g.titulo ?? 'todos'}>
                  {g.titulo && <p className="grupo-especie">{g.titulo}</p>}
                  <div className="escolha escolha-animais">
                    {g.itens.map((a) => (
                      <button key={a.id} type="button" className="botao escolha-op" onClick={() => void incluir(a.id)}>
                        {a.identificacao}
                      </button>
                    ))}
                  </div>
                </Fragment>
              ))}
            </div>
          )}
        </form>

        {linhas?.length === 0 && <p className="suave vazio">Nenhum animal ainda.</p>}
        {gruposPorEspecie(linhas ?? [], (l) => l.animal?.especie).map((g) => (
          <Fragment key={g.titulo ?? 'todos'}>
            {g.titulo && (
              <h3 className="grupo-especie">
                {g.titulo} <span className="contagem">{g.itens.length}</span>
              </h3>
            )}
            <ul className="lista-cartoes" aria-label={g.titulo ? `${g.titulo} da visita` : 'Animais da visita'}>
              {g.itens.map(({ va, animal, exames }) => {
                const feitos = exames.filter((e) => e.cmt && e.tamis).length;
                const alerta = exames.some((e) => e.tamis === 'positivo' || (e.cmt && ['++', '+++', '++++'].includes(e.cmt)));
                return (
                  <li key={va.id} className="cartao">
                    <Link to={`/visitas/${id}/animal/${va.id}`} className="cartao-link">
                      <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <strong>{animal?.identificacao}</strong>
                        <span className={`selo ${alerta ? 'selo-alerta' : ''}`}>{feitos}/{exames.length} tetos</span>
                      </span>
                      <span className="suave">
                        CMT: {exames.map((e) => `${e.posicao ?? '·'} ${e.cmt ? IMPRESSO_CMT[e.cmt] : '?'}`).join('  ')}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Fragment>
        ))}
      </section>

      <Fab
        rotulo="Incluir animal"
        aoTocar={() => {
          const campo = document.getElementById('incluir-animal');
          campo?.scrollIntoView({ block: 'center', behavior: 'smooth' });
          campo?.focus({ preventScroll: true });
        }}
      />
      {podeExcluir(v) && (
        <button
          type="button"
          className="botao botao-pequeno"
          style={{ alignSelf: 'flex-start' }}
          data-testid="excluir-visita"
          onClick={async () => {
            if (!(await confirmar('Excluir esta visita? Ela sai da lista e do histórico da propriedade.', 'Excluir'))) return;
            await excluir('visita', id);
            navegar(`/propriedades/${v.propriedade_id}`);
          }}
        >
          Excluir visita
        </button>
      )}
    </main>
  );
}
