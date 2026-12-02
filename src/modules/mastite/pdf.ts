import { jsPDF } from 'jspdf';
import { autoTable, type CellHookData, type UserOptions } from 'jspdf-autotable';
import { APP } from '../../config/app';
import { formatarData } from '../../lib/datas';
import { TEXTO_SEM_CRESCIMENTO } from './constantes';
import type { Especie } from '../../db/tipos';
import { rotuloAmostras } from './dados';
import type { AnimalLaudo, Laudo, OrigemTubo, SecaoLaudo } from './laudo';
import { CARLITO_BOLD, CARLITO_BOLDITALIC, CARLITO_ITALIC, CARLITO_REGULAR } from './laudo-fundo/fontes';
import { FUNDO_CAPA, FUNDO_TABELAS } from './laudo-fundo/fundos';
import { formatarPct, type Tabela } from './tabelas';

/**
 * PDF do laudo, gerado no aparelho (funciona sem internet), idêntico ao laudo modelo da NAPROSA (fundo, logo e layout):
 * cabeçalho, tabela por animal/teto, nota do CMT, Tabelas 1 a 3 e antibiogramas.
 * Os nomes saem exatamente como cadastrados (inclusive "Streptococcus aureus").
 */

export interface OpcoesPdf {
  /** Não usado: o laudo usa o fundo do modelo NAPROSA (cabeçalho, logo e triângulos). Mantido por compatibilidade. */
  logoPng?: string;
  /** Data de emissão (para testes). */
  emitidoEm?: Date;
  /** false só em testes, para ler o texto do PDF. */
  comprimir?: boolean;
  /** false só em testes: com a fonte embutida o texto fica codificado e não dá para procurar nele. */
  fonteDoModelo?: boolean;
}

/** Primeira linha do cabeçalho quando a visita não informa a instituição (igual ao laudo modelo). */
export const INSTITUICAO_PADRAO = 'Núcleo Aplicado à Produção e Sanidade da Glândula mamária (NAPROSA) - UFPB';

/** Fonte do laudo modelo (Calibri). Carlito tem as mesmas medidas, então as linhas quebram nos mesmos lugares. */
/** Nas exportações reais é sempre a Carlito; só os testes trocam (ver `fonteDoModelo`). */
let FONTE = 'carlito';
const AZUL_NOTA = [219, 229, 241] as const;
const AZUL_TITULO = [31, 56, 100] as const;
const PRETO = [20, 20, 20] as const;
const LARGURA = 210;
const ALTURA = 297;
/** Margens medidas no laudo modelo. */
const ESQ = 20.9;
const DIR = 20.7;
const TOPO = 14;
const BASE_PAGINA = 22;

type Doc = jsPDF & { lastAutoTable?: { finalY: number } };
const fimTabela = (doc: Doc) => doc.lastAutoTable?.finalY ?? TOPO;

const PLURAL: Record<Especie, [string, string]> = { vaca: ['vaca', 'vacas'], cabra: ['cabra', 'cabras'] };
/** "1 vaca", "8 vacas", "2 cabras". */
const nEspecie = (n: number, e: Especie) => `${n} ${PLURAL[e][n === 1 ? 0 : 1]}`;
const TITULO_SECAO: Record<Especie, string> = { vaca: 'VACAS', cabra: 'CABRAS' };

/**
 * Nunca quebrar uma palavra no meio: se a palavra mais longa da célula não cabe na largura da coluna,
 * a letra diminui até caber (as linhas continuam quebrando só entre palavras).
 */
function semQuebrarPalavra(doc: Doc, d: CellHookData, largura: number | undefined) {
  if (!largura) return;
  const st = d.cell.styles;
  const pad = typeof st.cellPadding === 'number' ? st.cellPadding * 2 : ((st.cellPadding as { left?: number }).left ?? 1) + ((st.cellPadding as { right?: number }).right ?? 1);
  const util = largura - pad - 0.2;
  const palavras = d.cell.text.flatMap((t) => t.split(/\s+/)).filter(Boolean);
  if (!palavras.length) return;
  doc.setFont(st.font, st.fontStyle);
  const larg = (tam: number) => Math.max(...palavras.map((w) => (doc.getStringUnitWidth(w) * tam) / doc.internal.scaleFactor));
  let tam = st.fontSize;
  while (tam > 5 && larg(tam) > util) tam -= 0.25;
  st.fontSize = tam;
}

function tituloSecao(doc: Doc, especie: Especie, y: number, x?: number) {
  doc.setFont(FONTE, 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...AZUL_TITULO);
  if (x == null) doc.text(TITULO_SECAO[especie], LARGURA / 2, y, { align: 'center' });
  else doc.text(TITULO_SECAO[especie], x, y);
}

const base = (): Partial<UserOptions> => ({
  theme: 'grid',
  margin: { left: ESQ, right: DIR, top: TOPO, bottom: BASE_PAGINA },
  styles: { font: FONTE, fontSize: 9, cellPadding: { top: 1.2, bottom: 1.2, left: 1, right: 1 }, lineColor: [0, 0, 0], lineWidth: 0.2, textColor: [...PRETO], valign: 'middle', halign: 'center' },
  headStyles: { fillColor: [255, 255, 255], textColor: [...PRETO], fontStyle: 'normal', halign: 'center' },
});

function registrarFontes(doc: Doc) {
  const variantes: [string, string, string][] = [
    [CARLITO_REGULAR, 'normal', 'Regular'],
    [CARLITO_BOLD, 'bold', 'Bold'],
    [CARLITO_ITALIC, 'italic', 'Italic'],
    [CARLITO_BOLDITALIC, 'bolditalic', 'BoldItalic'],
  ];
  for (const [dados, estilo, nome] of variantes) {
    doc.addFileToVFS(`Carlito-${nome}.ttf`, dados);
    doc.addFont(`Carlito-${nome}.ttf`, 'carlito', estilo);
  }
}

/** Fundo do modelo: página inteira (A4), atrás de tudo. */
function fundo(doc: Doc, imagem: string) {
  doc.addImage(imagem, 'JPEG', 0, 0, LARGURA, ALTURA, undefined, 'FAST');
}

function cabecalho(doc: Doc, l: Laudo) {
  doc.setFont(FONTE, 'normal');
  doc.setFontSize(12);
  doc.setTextColor(30, 30, 30);
  const x1 = 9.4;
  const x2 = 102;
  doc.text(doc.splitTextToSize(l.visita.instituicao || INSTITUICAO_PADRAO, 160)[0], x1, 12);
  doc.text(`Propriedade: ${l.propriedade?.nome || '-'}`, x1, 21.2, { maxWidth: x2 - x1 - 3 });
  doc.text(`Município: ${[l.propriedade?.municipio, l.propriedade?.uf].filter(Boolean).join('-') || '-'}`, x2, 21.2, { maxWidth: 56 });
  doc.text(`Proprietário: ${l.propriedade?.proprietario_nome ?? ''}`, x1, 30.4, { maxWidth: x2 - x1 - 3 });
  doc.text(`Data: ${formatarData(l.visita.data)}`, x2 + 1, 30.4);
}

function tabelaAnimais(doc: Doc, animais: AnimalLaudo[], y: number) {
  const corpo = animais.flatMap((a, ia) =>
    a.linhas.map((r, i) => {
      const linha: (string | { content: string; rowSpan: number; styles?: object })[] = [];
      if (i === 0) {
        linha.push({ content: String(ia + 1), rowSpan: a.linhas.length });
        linha.push({ content: a.identificacao, rowSpan: a.linhas.length });
      }
      // "Composto (AE, AD, PD)": "Composto" numa linha e os tetos na outra, sem cortar palavra.
      const teto = r.teto.startsWith('Composto (') ? r.teto.replace(' (', '\n(') : r.teto;
      linha.push(r.tubo, teto, r.tamis, r.cmt, r.resultado);
      return linha;
    }),
  );
  // Larguras medidas no laudo modelo (mm). A coluna Teto alarga só o necessário para "Composto" e os tetos caberem inteiros.
  doc.setFont(FONTE, 'bold');
  doc.setFontSize(8);
  const maiorTeto = Math.max(0, ...animais.flatMap((a) => a.linhas.filter((r) => r.teto.startsWith('Composto')).flatMap((r) => r.teto.replace(' (', '\n(').split('\n').map((t) => doc.getTextWidth(t)))));
  const larguras = [7.5, 31.8, 14, Math.max(11.2, maiorTeto ? maiorTeto + 1.6 : 0), 13, 14.1];
  larguras.push(LARGURA - ESQ - DIR - larguras.reduce((s, w) => s + w, 0));
  autoTable(doc, {
    ...base(),
    startY: y,
    head: [['', 'ANIMAL', 'TUBO', 'Teto', 'Tamis', 'CMT', 'Resultado']],
    body: corpo,
    rowPageBreak: 'avoid',
    styles: { ...base().styles, fontSize: 12, cellPadding: { top: 0.29, bottom: 0.29, left: 1, right: 1 } },
    columnStyles: Object.fromEntries(larguras.slice(0, 6).map((w, i) => [i, { cellWidth: w }])),
    didParseCell: (d: CellHookData) => {
      // Como no modelo: nº do tubo e resultado em fonte serifada; "Sem crescimento" em negrito, agentes em negrito itálico.
      if (d.section === 'head' && d.column.index === 6) {
        d.cell.styles.font = 'times';
        d.cell.styles.fontStyle = 'bold';
      }
      if (d.section === 'head' && d.column.index === 4) d.cell.styles.cellPadding = 0.3;
      if (d.section === 'body') {
        if (d.column.index === 2) d.cell.styles.font = 'times';
        if (d.column.index === 3 && d.cell.text.join(' ').startsWith('Composto')) {
          d.cell.styles.fontSize = 8;
          d.cell.styles.fontStyle = 'bold';
          d.cell.styles.cellPadding = { top: 0.6, bottom: 0.6, left: 0.6, right: 0.6 };
          d.cell.styles.minCellHeight = 9.6;
        }
        if (d.column.index === 5) d.cell.styles.fontStyle = 'bold';
        if (d.column.index === 6 && d.cell.text.join('')) {
          d.cell.styles.font = 'times';
          d.cell.styles.fontSize = 12;
          d.cell.styles.fontStyle = d.cell.text.join('') === TEXTO_SEM_CRESCIMENTO ? 'bold' : 'bolditalic';
        }
      }
      semQuebrarPalavra(doc, d, larguras[d.column.index]);
    },
  });
  return fimTabela(doc);
}

function nota(doc: Doc, y: number) {
  const linhas = ['Nota 1:', 'N- Negativo', 'T- Traços', '1-  +', '2- ++', '3- +++'];
  const altura = linhas.length * 4.6 + 5;
  if (y + altura > ALTURA - BASE_PAGINA) {
    doc.addPage();
    y = 11;
  }
  doc.setFillColor(...AZUL_NOTA);
  doc.rect(20, y, 159, altura, 'F');
  doc.setFont(FONTE, 'normal');
  doc.setFontSize(11);
  doc.setTextColor(30, 30, 30);
  linhas.forEach((t, i) => doc.text(t, 23, y + 4.5 + i * 4.6));
  return y + altura;
}

/** Tabelas 1 e 2: título centralizado e só linhas horizontais, como no modelo. */
function tabelaResumo(doc: Doc, titulo: string, t: Tabela, y: number, largura: number, totalPct: string, espacoLinha: number, larguraTitulo: number) {
  doc.setFont(FONTE, 'normal');
  doc.setFontSize(14);
  doc.setTextColor(...PRETO);
  const linhasTitulo = doc.splitTextToSize(titulo, larguraTitulo);
  const precisa = linhasTitulo.length * 5 + (t.linhas.length + 2) * 7 + 10;
  if (y + precisa > ALTURA - BASE_PAGINA) {
    doc.addPage();
    y = 27;
    doc.setFont(FONTE, 'normal');
    doc.setFontSize(14);
    doc.setTextColor(...PRETO);
  }
  doc.text(linhasTitulo, LARGURA / 2, y + 4, { align: 'center' });
  y += linhasTitulo.length * 5.7 + 1;
  const x0 = LARGURA / 2 - largura / 2;
  const x1 = LARGURA / 2 + largura / 2;
  const nLinhas = t.linhas.length;
  autoTable(doc, {
    ...base(),
    theme: 'plain',
    startY: y,
    margin: { left: x0, right: LARGURA - x1 },
    head: [['', 'Número', '%']],
    body: [...t.linhas.map((x) => [x.rotulo, String(x.n), formatarPct(x.pct)]), ['TOTAL', String(t.total), totalPct]],
    styles: { ...base().styles, fontSize: 12, lineWidth: 0, cellPadding: { top: espacoLinha, bottom: espacoLinha, left: 1, right: 1 } },
    headStyles: { fontStyle: 'bold', halign: 'center' },
    columnStyles: { 0: { cellWidth: largura * 0.42, fontStyle: 'bold' }, 1: { halign: 'center' }, 2: { halign: 'right' } },
    didParseCell: (d: CellHookData) => {
      if (d.section === 'body' && d.row.index === nLinhas) d.cell.styles.fontStyle = d.column.index === 0 ? 'bold' : 'normal';
      semQuebrarPalavra(doc, d, [largura * 0.42, largura * 0.29, largura * 0.29][d.column.index]);
    },
    didDrawCell: (d: CellHookData) => {
      if (d.column.index !== 0) return;
      doc.setDrawColor(40, 40, 40);
      doc.setLineWidth(0.3);
      if (d.section === 'head') {
        doc.line(x0, d.cell.y, x1, d.cell.y);
        doc.line(x0, d.cell.y + d.cell.height, x1, d.cell.y + d.cell.height);
      }
      if (d.section === 'body' && d.row.index === nLinhas) {
        doc.line(x0, d.cell.y, x1, d.cell.y);
        doc.setDrawColor(150, 150, 150);
        doc.line(x0, d.cell.y + d.cell.height + 2, x1, d.cell.y + d.cell.height + 2);
      }
    },
  });
  return fimTabela(doc) + 14;
}

/** Tabela 3: cabeçalho "Microrganismo / Tubos / Número / %", linhas entre as linhas, agentes em itálico. A coluna Tubos diz de que tubos vem cada resultado. */
function tabelaMicrobiologia(doc: Doc, sec: SecaoLaudo, numero: number, y: number) {
  doc.setFont(FONTE, 'normal');
  doc.setFontSize(11);
  doc.setTextColor(...PRETO);
  const amostras = sec.tabela3.total === 1 ? '1 amostra de leite coletada' : `${sec.tabela3.total} amostras de leite coletadas`;
  doc.text(`Tabela ${numero}: Resultado microbiológico das ${amostras} de ${nEspecie(sec.totais.animaisComAmostra, sec.especie)}`, 28, y, { maxWidth: 160 });
  const t = sec.tabela3;
  const n = t.linhas.length;
  const x0 = 28;
  const x1 = 182;
  const larguras = [76, 40, 19, 19];
  autoTable(doc, {
    ...base(),
    theme: 'plain',
    startY: y + 13,
    margin: { left: x0, right: LARGURA - x1 },
    head: [['Microrganismo', 'Tubos', 'Número', '%']],
    body: [...t.linhas.map((x, i) => [x.rotulo, t.tubos[i].join(', '), String(x.n), formatarPct(x.pct)]), ['Total', '', String(t.total), t.total ? '100' : '0']],
    // Como no modelo: nomes em Arial, números em Calibri.
    styles: { ...base().styles, font: 'helvetica', fontSize: 12, lineWidth: 0, cellPadding: { top: 0.35, bottom: 0.35, left: 1, right: 1 } },
    headStyles: { fontStyle: 'bold', halign: 'center' },
    columnStyles: { 0: { cellWidth: larguras[0], halign: 'left' }, 1: { cellWidth: larguras[1], halign: 'center' }, 2: { cellWidth: larguras[2], halign: 'center' }, 3: { halign: 'right' } },
    didParseCell: (d: CellHookData) => {
      const txt = d.cell.text.join('');
      if (d.section === 'head' && d.column.index === 0) d.cell.styles.halign = 'center';
      if (d.section === 'body') {
        if (d.row.index === n) d.cell.styles.fontStyle = 'bold';
        else if (d.column.index === 0 && txt !== TEXTO_SEM_CRESCIMENTO) d.cell.styles.fontStyle = 'italic';
        if (d.column.index > 0 && d.row.index < n) {
          d.cell.styles.font = FONTE;
          d.cell.styles.fontSize = 12;
        }
      }
      semQuebrarPalavra(doc, d, larguras[d.column.index]);
    },
    didDrawCell: (d: CellHookData) => {
      if (d.column.index !== 0) return;
      doc.setDrawColor(40, 40, 40);
      doc.setLineWidth(d.section === 'head' ? 0.35 : 0.2);
      doc.line(x0, d.cell.y, x1, d.cell.y);
      if (d.section === 'head' || (d.section === 'body' && d.row.index === n)) {
        doc.setLineWidth(0.35);
        doc.line(x0, d.cell.y + d.cell.height, x1, d.cell.y + d.cell.height);
      }
    },
  });
  return fimTabela(doc) + 16;
}

/** "Animal 255: tubo 10 (PE), tubo 11 (AE)" — de que animal e teto vieram as amostras do antibiograma. */
export function textoOrigem(origens: OrigemTubo[]): string {
  const porAnimal = new Map<string, OrigemTubo[]>();
  const ordenadas = [...origens].sort((a, b) => a.tubo.localeCompare(b.tubo, 'pt-BR', { numeric: true }));
  for (const o of ordenadas) porAnimal.set(o.animal, [...(porAnimal.get(o.animal) ?? []), o]);
  return [...porAnimal.entries()]
    .map(([animal, os]) => `Animal ${animal}: ${os.map((o) => `tubo ${o.tubo}${o.teto ? ` (${o.teto})` : ''}`).join(', ')}`)
    .join('; ');
}

function antibiogramas(doc: Doc, lista: SecaoLaudo['antibiogramas'], y: number) {
  if (!lista.length) return y;
  if (y + 40 > ALTURA - BASE_PAGINA) {
    doc.addPage();
    y = 20;
  }
  doc.setFont(FONTE, 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...PRETO);
  doc.text('ANTIBIOGRAMA', LARGURA / 2, y, { align: 'center' });
  const w = doc.getTextWidth('ANTIBIOGRAMA');
  doc.setLineWidth(0.35);
  doc.setDrawColor(20, 20, 20);
  doc.line(LARGURA / 2 - w / 2, y + 1, LARGURA / 2 + w / 2, y + 1);
  y += 7;
  const esquerda = 46.5;
  const direita = LARGURA - 153;
  lista.forEach((ab, i) => {
    // Microrganismo e amostra são opcionais: o título mostra o que houver.
    const amostras = rotuloAmostras(ab.tubos);
    const sufixo = ab.rotulo_microrganismo ? (amostras ? ` – ${amostras}` : '') : amostras || 'Antibiograma';
    autoTable(doc, {
      ...base(),
      startY: y,
      margin: { ...(base().margin as object), left: esquerda, right: direita },
      rowPageBreak: 'avoid',
      // Cada antibiograma fica inteiro numa página (não divide o quadro).
      pageBreak: 'avoid',
      head: [[{ content: `${ab.rotulo_microrganismo}${sufixo}`, colSpan: 2 }]],
      body: [
        ...(ab.origens.length ? [[{ content: textoOrigem(ab.origens), colSpan: 2, styles: { halign: 'center' as const, fontSize: 8.5, cellPadding: { top: 0.5, bottom: 0.5, left: 1, right: 1 } } }]] : []),
        ...ab.resultados.map((r) => [r.antibiotico, r.resultado]),
      ],
      styles: { ...base().styles, fontSize: 10, halign: 'left', lineWidth: 0.15, cellPadding: { top: 1.05, bottom: 1.05, left: 1.5, right: 1 } },
      columnStyles: { 0: { cellWidth: 53 } },
      didParseCell: (d: CellHookData) => {
        if (d.section === 'head') d.cell.styles.textColor = [255, 255, 255]; // desenhado à mão abaixo (itálico + normal)
        else semQuebrarPalavra(doc, d, d.cell.colSpan > 1 ? LARGURA - esquerda - direita : d.column.index === 0 ? 53 : LARGURA - esquerda - direita - 53);
      },
      didDrawCell: (d: CellHookData) => {
        if (d.section !== 'head') return;
        const cy = d.cell.y + d.cell.height / 2 + 1.2;
        doc.setFontSize(10.5);
        doc.setFont('times', 'bolditalic');
        const w1 = doc.getTextWidth(ab.rotulo_microrganismo);
        doc.setFont(FONTE, 'bold');
        doc.setFontSize(10);
        const w2 = doc.getTextWidth(sufixo);
        const x0 = d.cell.x + (d.cell.width - w1 - w2) / 2;
        doc.setTextColor(...PRETO);
        doc.setFont('times', 'bolditalic');
        doc.setFontSize(10.5);
        doc.text(ab.rotulo_microrganismo, x0, cy);
        doc.setFont(FONTE, 'bold');
        doc.setFontSize(10);
        doc.text(sufixo, x0 + w1, cy);
      },
    });
    // Como no modelo: espaço só depois do primeiro quadro; os seguintes ficam encostados.
    y = fimTabela(doc) + (i === 0 ? 5.5 : 0);
  });
  return y;
}

/**
 * Gera o PDF do laudo, idêntico ao laudo modelo da NAPROSA: página 1 com o cabeçalho cinza, a logo e os triângulos;
 * a nota do CMT; Tabelas 1 e 2 numa página com a marca-d'água da NAPROSA; Tabela 3 e antibiogramas na página seguinte.
 * Função sem acesso a banco: recebe o laudo já montado.
 */
export function gerarPdfLaudo(l: Laudo, opcoes: OpcoesPdf = {}): Blob {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: opcoes.comprimir ?? true }) as Doc;
  doc.setProperties({
    title: `Laudo ${l.propriedade?.nome ?? ''} ${formatarData(l.visita.data)}`.trim(),
    subject: 'Laudo de mastite',
    creator: APP.nome,
    author: APP.nome,
  });
  FONTE = (opcoes.fonteDoModelo ?? true) ? 'carlito' : 'helvetica';
  if (FONTE === 'carlito') registrarFontes(doc);
  fundo(doc, FUNDO_CAPA);
  cabecalho(doc, l);
  doc.setFont(FONTE, 'normal');
  doc.setFontSize(28);
  doc.setTextColor(...AZUL_TITULO);
  doc.text('Laudo', LARGURA / 2, 54, { align: 'center' });

  // Com vacas e cabras na mesma visita, o laudo vem separado: primeiro as vacas, depois as cabras, cada uma com seu título.
  const separado = l.secoes.length > 1;
  let y = 64;
  for (const sec of l.secoes) {
    if (separado) {
      if (y + 25 > ALTURA - BASE_PAGINA) {
        doc.addPage();
        y = 20;
      }
      tituloSecao(doc, sec.especie, y + 4, ESQ);
      y += 7;
    }
    y = tabelaAnimais(doc, sec.animais, y) + (separado ? 8 : 0);
  }
  nota(doc, y + (separado ? -2 : 6));

  // Para cada espécie: Tabelas de Tamis e CMT numa página com a marca-d'água da NAPROSA; microbiologia e antibiogramas na seguinte.
  // A numeração das tabelas continua de uma espécie para a outra (vacas: 1 a 3; cabras: 4 a 6).
  let numero = 1;
  for (const sec of l.secoes) {
    const t = sec.totais;
    doc.addPage();
    fundo(doc, FUNDO_TABELAS);
    let y2 = 27;
    if (separado) {
      tituloSecao(doc, sec.especie, 25);
      y2 = 31;
    }
    y2 = tabelaResumo(doc, `Tabela ${numero}: Resultado do teste de caneca (Tamis) para diagnóstico de Mastite Clínica, realizados em ${sec.tabela1.total} tetos de ${nEspecie(t.animais, sec.especie)} em lactação`, sec.tabela1, y2, 83, '100%', 2.3, 146);
    y2 = tabelaResumo(doc, `Tabela ${numero + 1}: Resultado do Califórnia Mastites Teste (CMT) para diagnóstico de Mastite Subclínica, realizado em ${sec.tabela2.total} Tetos de ${nEspecie(t.animais, sec.especie)} em lactação.`, sec.tabela2, y2, 96, '100', 1.3, 128);

    doc.addPage();
    let y3 = 40;
    if (separado) {
      tituloSecao(doc, sec.especie, 30);
      y3 = 42;
    }
    y3 = tabelaMicrobiologia(doc, sec, numero + 2, y3);
    antibiogramas(doc, sec.antibiogramas, y3);
    numero += 3;
  }
  void opcoes.emitidoEm;
  return doc.output('blob');
}

/** Rasteriza o logo SVG (arquivo único do app) para PNG, para entrar no PDF. Só no navegador. */
export async function logoComoPng(tamanho = 256): Promise<string | undefined> {
  try {
    const img = new Image();
    img.src = APP.logo;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = tamanho;
    const ctx = c.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(img, 0, 0, tamanho, tamanho);
    return c.toDataURL('image/png');
  } catch {
    return undefined;
  }
}
