import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { PT_POR_MM, type Bobina } from './tipos';
import { normalizarEspacos } from './texto';

export * from './validade-datas';

export interface TamanhoSimples {
  id: string;
  nome: string;
  larguraMm: number;
  alturaMm: number;
}

export interface DadosValidade {
  /** Já formatada (ex.: "31/12/2027"). */
  validade: string;
  lote?: string;
}

export interface FontesValidade {
  pesada: Uint8Array;
  negrito: Uint8Array;
}

const MARGEM_MM = 1.5;
const PRETO = rgb(0, 0, 0);

function capHeight(bytes: Uint8Array): number {
  const f = fontkit.create(bytes) as unknown as { capHeight: number; unitsPerEm: number };
  return f.capHeight / f.unitsPerEm;
}

/** Tamanho de fonte para a altura de maiúscula pedida, sem passar da largura. */
function ajustar(fonte: PDFFont, cap1: number, texto: string, alturaCap: number, larguraMax: number): number {
  let tam = alturaCap / cap1;
  const w = fonte.widthOfTextAtSize(texto, tam);
  if (w > larguraMax) tam *= larguraMax / w;
  return tam;
}

function desenhar(
  pg: PDFPage,
  x0: number,
  W: number,
  H: number,
  d: DadosValidade,
  f: { pesada: PDFFont; negrito: PDFFont; capPesada: number; capNegrito: number },
) {
  const m = MARGEM_MM * PT_POR_MM;
  const w = W - 2 * m;
  const h = H - 2 * m;
  const lote = d.lote ? `LOTE: ${normalizarEspacos(d.lote)}` : '';
  // proporções das linhas (altura de maiúscula) e espaços, em fração da altura útil
  const linhas = [
    { texto: 'VALIDADE', fonte: f.negrito, cap1: f.capNegrito, alt: 0.17 },
    { texto: d.validade, fonte: f.pesada, cap1: f.capPesada, alt: lote ? 0.36 : 0.42 },
    ...(lote ? [{ texto: lote, fonte: f.negrito, cap1: f.capNegrito, alt: 0.15 }] : []),
  ];
  const espaco = 0.1 * h;
  const tamanhos = linhas.map((l) => ajustar(l.fonte, l.cap1, l.texto, l.alt * h, w));
  const caps = linhas.map((l, i) => l.cap1 * tamanhos[i]);
  const total = caps.reduce((a, b) => a + b, 0) + espaco * (linhas.length - 1);
  // de cima para baixo; pdf-lib mede y de baixo
  let topo = m + (h - total) / 2;
  linhas.forEach((l, i) => {
    const largura = l.fonte.widthOfTextAtSize(l.texto, tamanhos[i]);
    const base = topo + caps[i];
    pg.drawText(l.texto, { x: x0 + (W - largura) / 2, y: H - base, size: tamanhos[i], font: l.fonte, color: PRETO });
    topo = base + espaco;
  });
}

/** PDF de etiquetas de validade em linhas de bobina (todas iguais). */
export async function gerarPdfValidade(
  quantidade: number,
  t: TamanhoSimples,
  bobina: Bobina,
  dados: DadosValidade,
  fontes: FontesValidade,
  linhas?: number,
): Promise<{ bytes: Uint8Array; paginas: number }> {
  const qtd = Math.max(0, Math.floor(quantidade));
  if (!qtd) throw new Error('informe a quantidade de etiquetas');
  if (!dados.validade) throw new Error('informe a data de validade');
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(`Etiqueta de validade ${t.nome}`);
  doc.setProducer('EasyTag');
  doc.setCreator('EasyTag');
  const f = {
    pesada: await doc.embedFont(fontes.pesada, { subset: true }),
    negrito: await doc.embedFont(fontes.negrito, { subset: true }),
    capPesada: capHeight(fontes.pesada),
    capNegrito: capHeight(fontes.negrito),
  };
  const colunas = Math.max(1, Math.floor(bobina.colunas));
  const W = t.larguraMm * PT_POR_MM;
  const H = t.alturaMm * PT_POR_MM;
  const gap = bobina.espacoColunasMm * PT_POR_MM;
  const total = Math.min(Math.ceil(qtd / colunas), linhas ?? Infinity);
  for (let l = 0; l < total; l++) {
    const pg = doc.addPage([colunas * W + (colunas - 1) * gap, H]);
    const nestaLinha = Math.min(colunas, qtd - l * colunas);
    for (let c = 0; c < nestaLinha; c++) desenhar(pg, c * (W + gap), W, H, dados, f);
  }
  return { bytes: await doc.save(), paginas: total };
}
