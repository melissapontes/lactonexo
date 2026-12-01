import { jsPDF } from 'jspdf';
import { autoTable, type CellHookData, type UserOptions } from 'jspdf-autotable';
import { APP } from '../../config/app';
import { formatarData } from '../../lib/datas';
import { TEXTO_SEM_CRESCIMENTO, NOME_ESPECIE } from './constantes';
import { rotuloAmostras } from './dados';
import type { Laudo } from './laudo';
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
}

/** Primeira linha do cabeçalho quando a visita não informa a instituição (igual ao laudo modelo). */
export const INSTITUICAO_PADRAO = 'Núcleo Aplicado à Produção e Sanidade da Glândula mamária (NAPROSA) - UFPB';

const AZUL_NOTA = [219, 229, 241] as const;
const AZUL_TITULO = [31, 56, 100] as const;
const PRETO = [20, 20, 20] as const;
const LARGURA = 210;
const ALTURA = 297;
/** Margens medidas no laudo modelo. */
const ESQ = 21;
const DIR = 20;
const TOPO = 14;
const BASE_PAGINA = 22;

type Doc = jsPDF & { lastAutoTable?: { finalY: number } };
const fimTabela = (doc: Doc) => doc.lastAutoTable?.finalY ?? TOPO;

const BASE: Partial<UserOptions> = {
  theme: 'grid',
  margin: { left: ESQ, right: DIR, top: TOPO, bottom: BASE_PAGINA },
  styles: { font: 'helvetica', fontSize: 9, cellPadding: { top: 1.2, bottom: 1.2, left: 1, right: 1 }, lineColor: [0, 0, 0], lineWidth: 0.2, textColor: [...PRETO], valign: 'middle', halign: 'center' },
  headStyles: { fillColor: [255, 255, 255], textColor: [...PRETO], fontStyle: 'normal', halign: 'center' },
};

/** Fundo do modelo: página inteira (A4), atrás de tudo. */
function fundo(doc: Doc, imagem: string) {
  doc.addImage(imagem, 'JPEG', 0, 0, LARGURA, ALTURA, undefined, 'FAST');
}

function cabecalho(doc: Doc, l: Laudo) {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(30, 30, 30);
  const x1 = 10.5;
  const x2 = 102;
  doc.text(doc.splitTextToSize(l.visita.instituicao || INSTITUICAO_PADRAO, 148)[0], x1, 11.5);
  doc.text(`Propriedade: ${l.propriedade?.nome || '-'}`, x1, 21, { maxWidth: x2 - x1 - 3 });
  doc.text(`Município: ${[l.propriedade?.municipio, l.propriedade?.uf].filter(Boolean).join('-') || '-'}`, x2, 21, { maxWidth: 56 });
  doc.text(`Proprietário: ${l.propriedade?.proprietario_nome ?? ''}`, x1, 31.5, { maxWidth: x2 - x1 - 3 });
  doc.text(`Data: ${formatarData(l.visita.data)}`, x2 + 1, 31.5);
}

function tabelaAnimais(doc: Doc, l: Laudo, y: number) {
  const corpo = l.animais.flatMap((a) =>
    a.linhas.map((r, i) => {
      const linha: (string | { content: string; rowSpan: number; styles?: object })[] = [];
      if (i === 0) {
        linha.push({ content: String(a.ordem), rowSpan: a.linhas.length, styles: { halign: 'left' } });
        linha.push({ content: l.temCabra ? `${a.identificacao}\n${NOME_ESPECIE[a.especie]}` : a.identificacao, rowSpan: a.linhas.length });
      }
      linha.push(r.tubo, r.teto, r.tamis, r.cmt, r.resultado);
      return linha;
    }),
  );
  autoTable(doc, {
    ...BASE,
    startY: y,
    head: [['', 'ANIMAL', 'TUBO', 'Teto', 'Tamis', 'CMT', 'Resultado']],
    body: corpo,
    rowPageBreak: 'avoid',
    styles: { ...BASE.styles, fontSize: 9.5 },
    columnStyles: {
      0: { cellWidth: 7.5 },
      1: { cellWidth: 30 },
      2: { cellWidth: 14 },
      3: { cellWidth: 17 },
      4: { cellWidth: 10 },
      5: { cellWidth: 14 },
    },
    didParseCell: (d: CellHookData) => {
      // Como no modelo: nº do tubo e resultado em fonte serifada; "Sem crescimento" em negrito, agentes em negrito itálico.
      if (d.section === 'head' && d.column.index === 6) {
        d.cell.styles.font = 'times';
        d.cell.styles.fontStyle = 'bold';
      }
      if (d.section === 'head' && d.column.index === 4) d.cell.styles.cellPadding = 0.3;
      if (d.section !== 'body') return;
      if (d.column.index === 2) d.cell.styles.font = 'times';
      if (d.column.index === 3 && d.cell.text.join(' ').startsWith('Composto')) d.cell.styles.fontSize = 7;
      if (d.column.index === 6 && d.cell.text.join('')) {
        d.cell.styles.font = 'times';
        d.cell.styles.fontSize = 10;
        d.cell.styles.fontStyle = d.cell.text.join('') === TEXTO_SEM_CRESCIMENTO ? 'bold' : 'bolditalic';
      }
    },
  });
  return fimTabela(doc);
}

function nota(doc: Doc, y: number) {
  const linhas = ['Nota 1:', 'N- Negativo', 'T- Traços', '1-  +', '2- ++', '3- +++'];
  const altura = linhas.length * 4.5 + 5;
  if (y + altura > ALTURA - BASE_PAGINA) {
    doc.addPage();
    y = 11;
  }
  doc.setFillColor(...AZUL_NOTA);
  doc.rect(20, y, 159, altura, 'F');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(30, 30, 30);
  linhas.forEach((t, i) => doc.text(t, 23, y + 4 + i * 4.5));
  return y + altura;
}

/** Tabelas 1 e 2: título centralizado e só linhas horizontais, como no modelo. */
function tabelaResumo(doc: Doc, titulo: string, t: Tabela, y: number, largura: number, totalPct: string) {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(...PRETO);
  const linhasTitulo = doc.splitTextToSize(titulo, 128);
  const precisa = linhasTitulo.length * 5 + (t.linhas.length + 2) * 7 + 10;
  if (y + precisa > ALTURA - BASE_PAGINA) {
    doc.addPage();
    y = 27;
  }
  doc.text(linhasTitulo, LARGURA / 2, y, { align: 'center' });
  y += linhasTitulo.length * 5 + 3;
  const x0 = LARGURA / 2 - largura / 2;
  const x1 = LARGURA / 2 + largura / 2;
  const nLinhas = t.linhas.length;
  autoTable(doc, {
    ...BASE,
    theme: 'plain',
    startY: y,
    margin: { left: x0, right: LARGURA - x1 },
    head: [['', 'Número', '%']],
    body: [...t.linhas.map((x) => [x.rotulo, String(x.n), formatarPct(x.pct)]), ['TOTAL', String(t.total), totalPct]],
    styles: { ...BASE.styles, fontSize: 10, lineWidth: 0, cellPadding: 1.8 },
    headStyles: { fontStyle: 'bold', halign: 'center' },
    columnStyles: { 0: { cellWidth: largura * 0.42, fontStyle: 'bold' }, 1: { halign: 'center' }, 2: { halign: 'right' } },
    didParseCell: (d: CellHookData) => {
      if (d.section === 'body' && d.row.index === nLinhas) d.cell.styles.fontStyle = d.column.index === 0 ? 'bold' : 'normal';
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

/** Tabela 3: cabeçalho "Microrganismo / Número / %", linhas entre as linhas, agentes em itálico. */
function tabelaMicrobiologia(doc: Doc, l: Laudo, y: number) {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(...PRETO);
  doc.text(`Tabela 3: Resultado microbiológico das ${l.tabela3.total} amostras de leite coletadas de ${l.totais.animaisComAmostra} animais`, 28, y, { maxWidth: 160 });
  const t = l.tabela3;
  const n = t.linhas.length;
  const x0 = 28;
  const x1 = 182;
  autoTable(doc, {
    ...BASE,
    theme: 'plain',
    startY: y + 10,
    margin: { left: x0, right: LARGURA - x1 },
    head: [['Microrganismo', 'Número', '%']],
    body: [...t.linhas.map((x) => [x.rotulo, String(x.n), formatarPct(x.pct)]), ['Total', String(t.total), t.total ? '100' : '0']],
    styles: { ...BASE.styles, fontSize: 10.5, lineWidth: 0, cellPadding: { top: 0.6, bottom: 0.6, left: 1, right: 1 } },
    headStyles: { fontStyle: 'bold', halign: 'center' },
    columnStyles: { 0: { cellWidth: 98, halign: 'left' }, 1: { halign: 'center' }, 2: { halign: 'right' } },
    didParseCell: (d: CellHookData) => {
      const txt = d.cell.text.join('');
      if (d.section === 'head' && d.column.index === 0) d.cell.styles.halign = 'center';
      if (d.section !== 'body') return;
      if (d.row.index === n) d.cell.styles.fontStyle = 'bold';
      else if (d.column.index === 0 && txt !== TEXTO_SEM_CRESCIMENTO) d.cell.styles.fontStyle = 'italic';
      if (d.column.index > 0 && d.row.index < n) d.cell.styles.fontSize = 9.5;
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
  return fimTabela(doc) + 18;
}

function antibiogramas(doc: Doc, l: Laudo, y: number) {
  if (!l.antibiogramas.length) return y;
  if (y + 40 > ALTURA - BASE_PAGINA) {
    doc.addPage();
    y = 20;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...PRETO);
  doc.text('ANTIBIOGRAMA', LARGURA / 2, y, { align: 'center' });
  const w = doc.getTextWidth('ANTIBIOGRAMA');
  doc.setLineWidth(0.35);
  doc.setDrawColor(20, 20, 20);
  doc.line(LARGURA / 2 - w / 2, y + 1, LARGURA / 2 + w / 2, y + 1);
  y += 6;
  const esquerda = 46.5;
  const direita = LARGURA - 153;
  for (const ab of l.antibiogramas) {
    // Microrganismo e amostra são opcionais: o título mostra o que houver.
    const amostras = rotuloAmostras(ab.tubos);
    const sufixo = ab.rotulo_microrganismo ? (amostras ? ` – ${amostras}` : '') : amostras || 'Antibiograma';
    autoTable(doc, {
      ...BASE,
      startY: y,
      margin: { ...(BASE.margin as object), left: esquerda, right: direita },
      rowPageBreak: 'avoid',
      head: [[{ content: `${ab.rotulo_microrganismo}${sufixo}`, colSpan: 2 }]],
      body: ab.resultados.map((r) => [r.antibiotico, r.resultado]),
      styles: { ...BASE.styles, fontSize: 8.5, halign: 'left', lineWidth: 0.15, cellPadding: { top: 1.3, bottom: 1.3, left: 1.5, right: 1 } },
      columnStyles: { 0: { cellWidth: 53 } },
      didParseCell: (d: CellHookData) => {
        if (d.section === 'head') d.cell.styles.textColor = [255, 255, 255]; // desenhado à mão abaixo (itálico + normal)
      },
      didDrawCell: (d: CellHookData) => {
        if (d.section !== 'head') return;
        const cy = d.cell.y + d.cell.height / 2 + 1.2;
        doc.setFontSize(9.5);
        doc.setFont('times', 'bolditalic');
        const w1 = doc.getTextWidth(ab.rotulo_microrganismo);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        const w2 = doc.getTextWidth(sufixo);
        const x0 = d.cell.x + (d.cell.width - w1 - w2) / 2;
        doc.setTextColor(...PRETO);
        doc.setFont('times', 'bolditalic');
        doc.setFontSize(9.5);
        doc.text(ab.rotulo_microrganismo, x0, cy);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.text(sufixo, x0 + w1, cy);
      },
    });
    y = fimTabela(doc) + 4;
  }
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
  fundo(doc, FUNDO_CAPA);
  cabecalho(doc, l);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(22);
  doc.setTextColor(...AZUL_TITULO);
  doc.text('Laudo', LARGURA / 2, 52, { align: 'center' });

  const y = tabelaAnimais(doc, l, 64);
  nota(doc, y + 6);

  // Tabelas 1 e 2: página nova com a marca-d'água da NAPROSA.
  doc.addPage();
  fundo(doc, FUNDO_TABELAS);
  const t = l.totais;
  let y2 = tabelaResumo(doc, `Tabela 1: Resultado do teste de caneca (Tamis) para diagnóstico de Mastite Clínica, realizados em ${l.tabela1.total} tetos de ${t.animais} animais em lactação`, l.tabela1, 27, 83, '100%');
  y2 = tabelaResumo(doc, `Tabela 2: Resultado do Califórnia Mastites Teste (CMT) para diagnóstico de Mastite Subclínica, realizado em ${l.tabela2.total} Tetos de ${t.animais} animais em lactação.`, l.tabela2, y2, 96, '100');

  // Tabela 3 e antibiogramas: página seguinte, sem fundo.
  doc.addPage();
  const y3 = tabelaMicrobiologia(doc, l, 40);
  antibiogramas(doc, l, y3);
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
