import { db } from '../../db/db';
import type { Amostra, Especie, ExameTeto } from '../../db/tipos';
import { IMPRESSO_CMT, IMPRESSO_TAMIS, TEXTO_SEM_CRESCIMENTO } from './constantes';
import { amostrasDaVisita, antibiogramasDaVisita, examesDoAnimal, resultadosDaVisita, rotuloComposto } from './dados';
import { tabela1Tamis, tabela2Cmt, tabela3Microbiologia, type Tabela } from './tabelas';

export interface LinhaLaudo {
  teto: string;
  tubo: string;
  tamis: string;
  cmt: string;
  resultado: string;
  /** Tubo desta linha (para saber de que animal e teto vem cada cultura e antibiograma). */
  amostra_id?: string;
}

export interface AnimalLaudo {
  ordem: number;
  identificacao: string;
  /** Sem espécie cadastrada = vaca. */
  especie: Especie;
  linhas: LinhaLaudo[];
}

export interface OrigemTubo {
  tubo: string;
  animal: string;
  especie: Especie;
  /** "AE", "E", "Composto" ou "Composto (AE, AD)"; vazio quando o teto não foi informado. */
  teto: string;
}

export interface SecaoLaudo {
  especie: Especie;
  animais: AnimalLaudo[];
  tabela1: Tabela;
  tabela2: Tabela;
  /** `tubos[i]`: números dos tubos que deram o resultado da linha i. */
  tabela3: Tabela & { somaLinhas: number; tubos: string[][] };
  totais: { animais: number; tetos: number; animaisComAmostra: number };
  antibiogramas: (Awaited<ReturnType<typeof antibiogramasDaVisita>>[number] & { origens: OrigemTubo[] })[];
}

/** Monta os dados do laudo da visita no formato do modelo NAPROSA (usado na tela Resumo e, na etapa e, no PDF). */
export async function montarLaudo(visita_id: string) {
  const visita = await db.visita.get(visita_id);
  if (!visita) throw new Error('Visita não encontrada');
  const propriedade = await db.propriedade.get(visita.propriedade_id);
  const amostras = await amostrasDaVisita(visita_id);
  const resultados = await resultadosDaVisita(visita_id);
  const textoTubo = new Map(
    resultados.map((r) => [r.amostra_id, r.agentes.length ? r.agentes.join(' + ') : r.semCrescimento ? TEXTO_SEM_CRESCIMENTO : '']),
  );
  const origens = await db.amostra_origem.filter((o) => !o.excluido_em).toArray();

  const vas = (await db.visita_animal.where('visita_id').equals(visita_id).filter((x) => !x.excluido_em).toArray()).sort((a, b) => a.ordem - b.ordem);
  const animais: AnimalLaudo[] = [];
  const todosExames: ExameTeto[] = [];
  const especieDoExame = new Map<string, Especie>();
  for (const va of vas) {
    const animal = await db.animal.get(va.animal_id);
    const exames = await examesDoAnimal(va.id);
    todosExames.push(...exames);
    const ids = new Set(exames.map((e) => e.id));
    const doAnimal = amostras.filter((a) => origens.some((o) => o.amostra_id === a.id && ids.has(o.exame_teto_id)));
    const usados = new Set<string>();
    const composto = (a: Amostra) =>
      rotuloComposto(
        exames.filter((e) => origens.some((o) => o.amostra_id === a.id && o.exame_teto_id === e.id)).map((e) => e.posicao ?? `teto ${e.linha}`),
        exames.length,
      );
    const tuboDaLinha = (e: ExameTeto): Amostra | undefined => {
      const porLinha = doAnimal.find((a) => a.linha_laudo === e.linha && !usados.has(a.id));
      if (porLinha) return porLinha;
      return doAnimal.find(
        (a) => a.tipo === 'teto' && a.linha_laudo == null && !usados.has(a.id) && origens.some((o) => o.amostra_id === a.id && o.exame_teto_id === e.id),
      );
    };
    const linhas: LinhaLaudo[] = exames.map((e) => {
      const t = tuboDaLinha(e);
      if (t) usados.add(t.id);
      return {
        teto: t?.tipo === 'composto' ? composto(t) : (e.posicao ?? ''),
        tubo: t?.numero_tubo ?? '',
        tamis: e.tamis ? IMPRESSO_TAMIS[e.tamis] : '',
        cmt: e.cmt ? IMPRESSO_CMT[e.cmt] : '',
        resultado: t ? (textoTubo.get(t.id) ?? '') : '',
        amostra_id: t?.id,
      };
    });
    // Compostos sem linha definida (coletados no app) entram numa linha própria do animal.
    for (const c of doAnimal.filter((a) => a.tipo === 'composto' && !usados.has(a.id))) {
      linhas.push({ teto: composto(c), tubo: c.numero_tubo, tamis: '', cmt: '', resultado: textoTubo.get(c.id) ?? '', amostra_id: c.id });
    }
    animais.push({ ordem: va.ordem, identificacao: animal?.identificacao ?? '?', especie: animal?.especie ?? 'vaca', linhas });
    for (const e of exames) especieDoExame.set(e.id, animal?.especie ?? 'vaca');
  }

  const animaisComAmostra = new Set(
    amostras.flatMap((a) =>
      origens.filter((o) => o.amostra_id === a.id).map((o) => todosExames.find((e) => e.id === o.exame_teto_id)?.visita_animal_id),
    ),
  );
  animaisComAmostra.delete(undefined);

  const antibiogramas = await antibiogramasDaVisita(visita_id);

  // De onde vem cada tubo: animal, espécie e teto (ou "Composto (...)"), como na tabela por animal.
  const origemTubo = new Map<string, OrigemTubo>();
  for (const a of animais)
    for (const r of a.linhas) if (r.amostra_id) origemTubo.set(r.amostra_id, { tubo: r.tubo, animal: a.identificacao, especie: a.especie, teto: r.teto });

  const presentes = (['vaca', 'cabra'] as Especie[]).filter((e) => animais.some((a) => a.especie === e));
  const especies: Especie[] = presentes.length ? presentes : ['vaca'];
  const secoes: SecaoLaudo[] = especies.map((especie, i) => {
    const doGrupo = animais.filter((a) => a.especie === especie);
    const exames = todosExames.filter((e) => especieDoExame.get(e.id) === especie);
    const res = resultados.filter((r) => origemTubo.get(r.amostra_id)?.especie === especie);
    const t3 = tabela3Microbiologia(res);
    const tubosDoAgente = (rotulo: string) =>
      res
        .filter((r) => (rotulo === TEXTO_SEM_CRESCIMENTO ? r.semCrescimento && !r.agentes.length : r.agentes.includes(rotulo)))
        .map((r) => r.numero_tubo)
        .sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
    return {
      especie,
      animais: doGrupo,
      tabela1: tabela1Tamis(exames),
      tabela2: tabela2Cmt(exames),
      tabela3: { ...t3, tubos: t3.linhas.map((x) => tubosDoAgente(x.rotulo)) },
      totais: {
        animais: doGrupo.length,
        tetos: exames.length,
        animaisComAmostra: doGrupo.filter((a) => a.linhas.some((r) => r.amostra_id)).length,
      },
      // Antibiograma vai para a espécie do animal dos seus tubos (sem tubo: primeira seção).
      antibiogramas: antibiogramas
        .filter((ab) => {
          const esp = ab.amostra_ids.map((id) => origemTubo.get(id)?.especie).find(Boolean);
          return esp ? esp === especie : i === 0;
        })
        .map((ab) => ({ ...ab, origens: ab.amostra_ids.map((id) => origemTubo.get(id)).filter((o): o is OrigemTubo => !!o) })),
    };
  });

  return {
    visita,
    propriedade,
    animais,
    /** Há cabra na visita: aí o laudo mostra a espécie de cada animal. */
    temCabra: animais.some((a) => a.especie === 'cabra'),
    tabela1: tabela1Tamis(todosExames),
    tabela2: tabela2Cmt(todosExames),
    tabela3: tabela3Microbiologia(resultados),
    totais: { animais: vas.length, tetos: todosExames.length, amostras: amostras.length, animaisComAmostra: animaisComAmostra.size },
    antibiogramas,
    /** Laudo separado por espécie (Vacas, depois Cabras): cada uma com sua tabela, Tabelas 1 a 3 e antibiogramas. */
    secoes,
  };
}

export type Laudo = Awaited<ReturnType<typeof montarLaudo>>;
