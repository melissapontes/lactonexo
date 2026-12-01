import { jsPDF } from 'jspdf';
import { autoTable, type CellHookData, type UserOptions } from 'jspdf-autotable';
import { APP } from '../../config/app';
import { formatarData } from '../../lib/datas';
import { TEXTO_SEM_CRESCIMENTO, NOME_ESPECIE } from './constantes';
import { rotuloAmostras } from './dados';
import type { Laudo } from './laudo';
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

function tabelaAnimais(doc: Doc, l: Laudo, y: number) {
  const corpo = l.animais.flatMap((a) =>
    a.linhas.map((r, i) => {
      const linha: (string | { content: string; rowSpan: number; styles?: object })[] = [];
      if (i === 0) {
        linha.push({ content: String(a.ordem), rowSpan: a.linhas.length });
        linha.push({ content: l.temCabra ? `${a.identificacao}\n${NOME_ESPECIE[a.especie]}` : a.identificacao, rowSpan: a.linhas.length });
      }
      linha.push(r.tubo, r.teto, r.tamis, r.cmt, r.resultado);
      return linha;
    }),
  );
  autoTable(doc, {
    ...base(),
    startY: y,
    head: [['', 'ANIMAL', 'TUBO', 'Teto', 'Tamis', 'CMT', 'Resultado']],
    body: corpo,
    rowPageBreak: 'avoid',
    styles: { ...base().styles, fontSize: 12, cellPadding: { top: 0.29, bottom: 0.29, left: 1, right: 1 } },
    columnStyles: {
      // Larguras medidas no laudo modelo (mm).
      0: { cellWidth: 7.5 },
      1: { cellWidth: 31.8 },
      2: { cellWidth: 14 },
      3: { cellWidth: 11.2 },
      4: { cellWidth: 13 },
      5: { cellWidth: 14.1 },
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
      if (d.column.index === 3 && d.cell.text.join(' ').startsWith('Composto')) {
        // Coluna estreita como no modelo: "Composto" quebra em duas linhas ("Compo" / "sto").
        d.cell.styles.fontSize = 8;
        d.cell.styles.fontStyle = 'bold';
        d.cell.styles.halign = 'left';
        d.cell.styles.cellPadding = { top: 0.6, bottom: 0.6, left: 0.6, right: 0.3 };
        d.cell.styles.minCellHeight = 9.6;
        if (d.cell.text.join('') === 'Composto') d.cell.text = ['Compo', 'sto'];
      }
      if (d.column.index === 5) d.cell.styles.fontStyle = 'bold';
      if (d.column.index === 6 && d.cell.text.join('')) {
        d.cell.styles.font = 'times';
        d.cell.styles.fontSize = 12;
        d.cell.styles.fontStyle = d.cell.text.join('') === TEXTO_SEM_CRESCIMENTO ? 'bold' : 'bolditalic';
      }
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
  doc.setFont(FONTE, 'normal');
  doc.setFontSize(11);
  doc.setTextColor(...PRETO);
  doc.text(`Tabela 3: Resultado microbiológico das ${l.tabela3.total} amostras de leite coletadas de ${l.totais.animaisComAmostra} animais`, 28, y, { maxWidth: 160 });
  const t = l.tabela3;
  const n = t.linhas.length;
  const x0 = 28;
  const x1 = 182;
  autoTable(doc, {
    ...base(),
    theme: 'plain',
    startY: y + 13,
    margin: { left: x0, right: LARGURA - x1 },
    head: [['Microrganismo', 'Número', '%']],
    body: [...t.linhas.map((x) => [x.rotulo, String(x.n), formatarPct(x.pct)]), ['Total', String(t.total), t.total ? '100' : '0']],
    // Como no modelo: nomes em Arial, números em Calibri.
    styles: { ...base().styles, font: 'helvetica', fontSize: 12, lineWidth: 0, cellPadding: { top: 0.35, bottom: 0.35, left: 1, right: 1 } },
    headStyles: { fontStyle: 'bold', halign: 'center' },
    columnStyles: { 0: { cellWidth: 98, halign: 'left' }, 1: { halign: 'center' }, 2: { halign: 'right' } },
    didParseCell: (d: CellHookData) => {
      const txt = d.cell.text.join('');
      if (d.section === 'head' && d.column.index === 0) d.cell.styles.halign = 'center';
      if (d.section !== 'body') return;
      if (d.row.index === n) d.cell.styles.fontStyle = 'bold';
      else if (d.column.index === 0 && txt !== TEXTO_SEM_CRESCIMENTO) d.cell.styles.fontStyle = 'italic';
      if (d.column.index > 0 && d.row.index < n) {
        d.cell.styles.font = FONTE;
        d.cell.styles.fontSize = 12;
      }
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
  return fimTabela(doc) + 23;
}

function antibiogramas(doc: Doc, l: Laudo, y: number) {
  if (!l.antibiogramas.length) return y;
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
  l.antibiogramas.forEach((ab, i) => {
    // Microrganismo e amostra são opcionais: o título mostra o que houver.
    const amostras = rotuloAmostras(ab.tubos);
    const sufixo = ab.rotulo_microrganismo ? (amostras ? ` – ${amostras}` : '') : amostras || 'Antibiograma';
    autoTable(doc, {
      ...base(),
      startY: y,
      margin: { ...(base().margin as object), left: esquerda, right: direita },
      rowPageBreak: 'avoid',
      head: [[{ content: `${ab.rotulo_microrganismo}${sufixo}`, colSpan: 2 }]],
      body: ab.resultados.map((r) => [r.antibiotico, r.resultado]),
      styles: { ...base().styles, fontSize: 10, halign: 'left', lineWidth: 0.15, cellPadding: { top: 1.05, bottom: 1.05, left: 1.5, right: 1 } },
      columnStyles: { 0: { cellWidth: 53 } },
      didParseCell: (d: CellHookData) => {
        if (d.section === 'head') d.cell.styles.textColor = [255, 255, 255]; // desenhado à mão abaixo (itálico + normal)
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

  const y = tabelaAnimais(doc, l, 64);
  nota(doc, y + 6);

  // Tabelas 1 e 2: página nova com a marca-d'água da NAPROSA.
  doc.addPage();
  fundo(doc, FUNDO_TABELAS);
  const t = l.totais;
  let y2 = tabelaResumo(doc, `Tabela 1: Resultado do teste de caneca (Tamis) para diagnóstico de Mastite Clínica, realizados em ${l.tabela1.total} tetos de ${t.animais} animais em lactação`, l.tabela1, 27, 83, '100%', 2.3, 146);
  y2 = tabelaResumo(doc, `Tabela 2: Resultado do Califórnia Mastites Teste (CMT) para diagnóstico de Mastite Subclínica, realizado em ${l.tabela2.total} Tetos de ${t.animais} animais em lactação.`, l.tabela2, y2, 96, '100', 1.3, 128);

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
