import { Fragment, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { tituloPagina } from '../config/app';
import { db } from '../db/db';
import { CampoAuto, CampoEscolha, opcoesCategoria } from '../components/Campos';
import { formatarData } from '../lib/datas';
import { lerMeta } from '../db/db';
import { criarVisita, garantirCatalogo, hojeISO, itensCatalogo } from '../modules/mastite/dados';
import { salvar } from '../sync/mutacoes';
import { UFS } from './Inicio';
import { MODO_SERVIDOR, TEM_SERVIDOR } from '../sync/sessao';
import { EquipePropriedade } from '../components/EquipePropriedade';
import { baixarPropriedade } from '../sync/motor';
import { useOnline } from '../sync/useEstadoSync';
import { useSugestoes } from '../components/Sugestoes';
import { Fab } from '../components/Fab';
import { NaoEncontrado } from '../components/ErroTela';
import type { Especie } from '../db/tipos';
import { categoriasDaEspecie, gruposPorEspecie, NOME_ESPECIE } from '../modules/mastite/constantes';

const STATUS: Record<string, string> = {
  em_campo: 'Em campo',
  aguardando_laboratorio: 'Aguardando laboratório',
  concluida: 'Concluída',
  laudo_enviado: 'Laudo enviado',
};
export { STATUS as STATUS_VISITA };

/** Texto do botão de baixar a propriedade para usar sem internet. */
function rotuloBaixar(baixando: boolean, baixadoEm: string | undefined): string {
  if (baixando) return 'Baixando…';
  if (!baixadoEm) return 'Baixar para usar sem internet';
  const dt = new Date(baixadoEm);
  const hora = dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (dt.toDateString() === new Date().toDateString()) return `Baixada às ${hora}`;
  return `Baixada em ${dt.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}, ${hora}`;
}

export function Propriedade() {
  const { id = '' } = useParams();
  const navegar = useNavigate();
  const p = useLiveQuery(async () => (await db.propriedade.get(id)) ?? null, [id]);
  const animais = useLiveQuery(
    async () =>
      (await db.animal.where('propriedade_id').equals(id).filter((a) => !a.excluido_em).toArray()).sort((a, b) =>
        a.identificacao.localeCompare(b.identificacao, 'pt-BR', { numeric: true }),
      ),
    [id],
  );
  const visitas = useLiveQuery(
    async () => (await db.visita.where('propriedade_id').equals(id).filter((v) => !v.excluido_em).toArray()).sort((a, b) => b.data.localeCompare(a.data)),
    [id],
  );
  const categorias = useLiveQuery(() => itensCatalogo('categoria'), []);
  const [novoAnimalAberto, setNovoAnimalAberto] = useState(false);
  const [categoriaNova, setCategoriaNova] = useState('Vaca em lactação');
  const [especieNova, setEspecieNova] = useState<Especie>('vaca');
  const [aviso, setAviso] = useState('');
  const [animalSalvo, setAnimalSalvo] = useState('');
  const [editar, setEditar] = useState(false);
  const online = useOnline();
  const baixadoEm = useLiveQuery(() => lerMeta<string>(`baixado:${id}`), [id]);
  const [baixando, setBaixando] = useState('');
  const sugestoes = useSugestoes(id);
  const abertas = sugestoes?.filter((s) => s.estado === 'aberta').length ?? 0;

  useEffect(() => {
    if (p) document.title = tituloPagina(p.nome);
    void garantirCatalogo();
  }, [p]);

  if (p === undefined) return <main className="conteudo">Carregando…</main>;
  if (!p) return <NaoEncontrado texto="Esta propriedade não está neste aparelho." />;

  async function novoAnimal(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const identificacao = String(f.get('identificacao') ?? '').trim();
    if (!identificacao) return;
    if (animais?.some((a) => a.identificacao === identificacao)) {
      setAnimalSalvo('');
      setAviso(`"${identificacao}" já está na lista de animais desta propriedade.`);
      return;
    }
    await salvar('animal', {
      propriedade_id: id,
      identificacao,
      especie: especieNova,
      categoria: String(f.get('categoria') || '') || undefined,
      ativo: true,
    });
    form.reset();
    setAviso('');
    setAnimalSalvo(`"${identificacao}" salvo no aparelho.`);
    (form.elements.namedItem('identificacao') as HTMLInputElement).focus();
  }

  return (
    <main className="conteudo">
      <Link to="/" className="voltar">Propriedades</Link>
      <header className="cabecalho-pagina">
        <div style={{ minWidth: 0 }}>
          <h1>{p.nome}</h1>
          {(p.proprietario_nome || p.municipio || p.uf) && (
            <p className="meta">{[p.proprietario_nome, [p.municipio, p.uf].filter(Boolean).join('-')].filter(Boolean).join(' · ')}</p>
          )}
        </div>
        <button type="button" className="botao botao-pequeno" onClick={() => setEditar((v) => !v)} aria-expanded={editar}>
          {editar ? 'Pronto' : 'Editar'}
        </button>
      </header>

      <Link to={`/propriedades/${id}/painel`} className="cartao cartao-link atalho-destaque" data-testid="link-painel">
        <strong>Painel e sugestões</strong>
        <span className={abertas ? 'selo selo-alerta' : 'suave'}>{abertas ? `${abertas} ${abertas === 1 ? 'sugestão aberta' : 'sugestões abertas'}` : 'Prevalência, agentes e resistência'}</span>
      </Link>

      {editar && (
        <section className="cartao grade-campos" aria-label="Dados da propriedade">
          <CampoAuto tabela="propriedade" id={id} campo="nome" valor={p.nome} rotulo="Nome" obrigatorio />
          <CampoAuto tabela="propriedade" id={id} campo="proprietario_nome" valor={p.proprietario_nome} rotulo="Proprietário" />
          <CampoAuto tabela="propriedade" id={id} campo="proprietario_telefone" valor={p.proprietario_telefone} rotulo="Telefone / WhatsApp" tipo="tel" inputMode="tel" />
          <CampoAuto tabela="propriedade" id={id} campo="proprietario_email" valor={p.proprietario_email} rotulo="E-mail" tipo="email" inputMode="email" />
          <CampoAuto tabela="propriedade" id={id} campo="municipio" valor={p.municipio} rotulo="Município" />
          <label className="campo">
            UF
            <select value={p.uf ?? ''} onChange={(e) => void salvar('propriedade', { id, uf: e.target.value })}>
              <option value="">—</option>
              {UFS.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          </label>
        </section>
      )}

      {editar && MODO_SERVIDOR === 'supabase' && <EquipePropriedade propriedadeId={id} />}

      <section className="secao" aria-labelledby="t-visitas">
        <div className="secao-topo">
          <h2 id="t-visitas" className="secao-titulo">
            Visitas {visitas?.length ? <span className="contagem">{visitas.length}</span> : null}
          </h2>
          {TEM_SERVIDOR && (
            <button
              type="button"
              className="botao-baixar"
              data-testid="baixado"
              disabled={!online || baixando === '…'}
              title="Copia os dados desta propriedade para o aparelho, para usar sem internet. Toque para atualizar."
              aria-label={`${rotuloBaixar(baixando === '…', baixadoEm)}. Toque para baixar de novo os dados desta propriedade para usar sem internet.`}
              onClick={async () => {
                setBaixando('…');
                try {
                  await baixarPropriedade(id);
                  setBaixando('');
                } catch (e) {
                  setBaixando('Não foi possível baixar agora. Tente de novo com sinal.');
                }
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {rotuloBaixar(baixando === '…', baixadoEm)}
            </button>
          )}
        </div>
        {baixando && baixando !== '…' && <p className="suave" role="alert" style={{ margin: '0 0 8px' }}>{baixando}</p>}
        {visitas?.length === 0 && <p className="suave vazio">Nenhuma visita ainda. Toque no + para criar.</p>}
        <ul className="lista-cartoes" aria-label="Visitas">
          {visitas?.map((v) => (
            <li key={v.id} className="cartao">
              <Link to={`/visitas/${v.id}`} className="cartao-link">
                <strong>{formatarData(v.data)}</strong>
                <span className="suave">{STATUS[v.status] ?? v.status}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <Fab
        rotulo="Adicionar"
        acoes={[
          { rotulo: 'Nova visita', aoTocar: () => void criarVisita(id, hojeISO()).then((v) => navegar(`/visitas/${v}`)) },
          {
            rotulo: 'Novo animal',
            aoTocar: () => {
              // Começa com a espécie do último animal cadastrado nesta propriedade (vaca se não houver).
              const ultimo = [...(animais ?? [])].sort((x, y) => y.criado_em.localeCompare(x.criado_em))[0];
              const especie = ultimo?.especie ?? 'vaca';
              setEspecieNova(especie);
              setCategoriaNova(especie === 'cabra' ? 'Cabra em lactação' : 'Vaca em lactação');
              setNovoAnimalAberto(true);
              setAnimalSalvo('');
              requestAnimationFrame(() => document.getElementById('t-animais')?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
            },
          },
        ]}
      />

      <section className="secao" aria-labelledby="t-animais">
        <h2 id="t-animais" className="secao-titulo">
          Animais {animais?.length ? <span className="contagem">{animais.length}</span> : null}
        </h2>
        {novoAnimalAberto && (
          <form className="form-animal cartao" onSubmit={novoAnimal} aria-label="Novo animal">
            <label className="campo">
              Identificação (número ou nome)
              <input name="identificacao" autoComplete="off" required autoFocus />
            </label>
            <CampoEscolha<Especie>
              rotulo="Espécie"
              opcoes={['vaca', 'cabra']}
              valor={especieNova}
              rotuloOpcao={(e) => NOME_ESPECIE[e]}
              aoEscolher={(e) => {
                if (!e || e === especieNova) return;
                setEspecieNova(e);
                setCategoriaNova(e === 'cabra' ? 'Cabra em lactação' : 'Vaca em lactação');
              }}
              testid="especie-nova"
            />
            <input type="hidden" name="categoria" value={categoriaNova} />
            <CampoEscolha
              rotulo="Categoria"
              opcoes={opcoesCategoria(categoriasDaEspecie(categorias?.map((c) => c.nome) ?? [], especieNova), categoriaNova)}
              valor={categoriaNova}
              podeLimpar
              aoEscolher={setCategoriaNova}
            />
            <div className="acoes-circulo">
              <button type="submit" className="botao botao-primario botao-circulo" aria-label="Salvar animal" title="Salvar animal">
                <span aria-hidden="true">✓</span>
              </button>
              <button type="button" className="botao botao-circulo botao-fechar" aria-label="Fechar" title="Fechar" onClick={() => setNovoAnimalAberto(false)}>
                <span aria-hidden="true">✕</span>
              </button>
            </div>
          </form>
        )}
        {animais?.length === 0 && !novoAnimalAberto && <p className="suave vazio">Nenhum animal ainda.</p>}
        {aviso && <p className="mensagem-erro" role="alert">{aviso}</p>}
        {animalSalvo && novoAnimalAberto && !aviso && (
          <p className="suave" role="status" data-testid="animal-salvo" style={{ margin: '8px 0 0', color: 'var(--cor-ok)' }}>✓ {animalSalvo}</p>
        )}
        {gruposPorEspecie(animais ?? [], (a) => a.especie).map((g) => (
          <Fragment key={g.titulo ?? 'todos'}>
            {g.titulo && (
              <h3 className="grupo-especie">
                {g.titulo} <span className="contagem">{g.itens.length}</span>
              </h3>
            )}
            <ul className="lista-cartoes" aria-label={g.titulo ?? 'Animais'}>
              {g.itens.map((a) => (
                <li key={a.id} className="cartao">
                  <Link to={`/animais/${a.id}`} className="cartao-link">
                    <strong>{a.identificacao}</strong>
                    <span className="suave">{[a.categoria, a.raca].filter(Boolean).join(' · ') || '—'}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Fragment>
        ))}
      </section>
    </main>
  );
}
