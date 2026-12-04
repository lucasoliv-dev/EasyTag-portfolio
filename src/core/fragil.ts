import fontkit from '@pdf-lib/fontkit';
import {
  closePath,
  concatTransformationMatrix,
  fill,
  lineTo,
  moveTo,
  PDFDocument,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setFillingGrayscaleColor,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import { PT_POR_MM, type Bobina } from './tipos';

import { type TamanhoFragil } from './fragil-tamanhos';
export { TAMANHOS_FRAGIL, tamanhoFragilPorId, type TamanhoFragil } from './fragil-tamanhos';

/** Desenho em vetor; ver fragil-tamanhos.ts. */
const CAIXA = { w: 150, h: 100 };
const SETAS_X = [57.3, 92.7];
const SETA = { ponta: 91.3, baseCabeca: 77.2, meiaCabeca: 8.05, meiaHaste: 3.9, baseHaste: 59.4 };
const BARRA = { x: 11.8, y: 48.1, w: 126.4, h: 5.2 };
const TEXTO = { base: 15.6, alturaMaiuscula: 22.2, larguraMax: 126 };
const MARGEM_PEQUENA_MM = 1.5;

function desenhar(pg: PDFPage, fonte: PDFFont, alturaMaiuscula1pt: number, matriz: [number, number, number, number, number, number]) {
  pg.pushOperators(pushGraphicsState(), concatTransformationMatrix(...matriz), setFillingGrayscaleColor(0));
  for (const cx of SETAS_X) {
    pg.pushOperators(
      moveTo(cx, SETA.ponta),
      lineTo(cx - SETA.meiaCabeca, SETA.baseCabeca),
      lineTo(cx + SETA.meiaCabeca, SETA.baseCabeca),
      closePath(),
      fill(),
    );
    pg.drawRectangle({ x: cx - SETA.meiaHaste, y: SETA.baseHaste, width: 2 * SETA.meiaHaste, height: SETA.baseCabeca - SETA.baseHaste + 0.05, color: rgb(0, 0, 0) });
  }
  pg.drawRectangle({ x: BARRA.x, y: BARRA.y, width: BARRA.w, height: BARRA.h, color: rgb(0, 0, 0) });
  // tamanho pela altura das maiúsculas, limitado pela largura disponível
  let tam = TEXTO.alturaMaiuscula / alturaMaiuscula1pt;
  const larg = (s: number) => fonte.widthOfTextAtSize('FRÁGIL', s);
  if (larg(tam) > TEXTO.larguraMax) tam = TEXTO.larguraMax / larg(1);
  pg.drawText('FRÁGIL', { x: CAIXA.w / 2 - larg(tam) / 2, y: TEXTO.base, size: tam, font: fonte, color: rgb(0, 0, 0) });
  pg.pushOperators(popGraphicsState());
}

/** Matriz que leva a caixa de desenho (mm, Y para cima) para a etiqueta na página (pt). */
function matriz(t: TamanhoFragil, x0: number, y0: number): [number, number, number, number, number, number] {
  const W = t.larguraMm * PT_POR_MM;
  const H = t.alturaMm * PT_POR_MM;
  if (t.emPe) {
    // eixo X do desenho sobe na página; o "para cima" do desenho aponta para a esquerda
    const k = Math.min(H / CAIXA.w, W / CAIXA.h);
    const e = x0 + (W + CAIXA.h * k) / 2;
    const f = y0 + (H - CAIXA.w * k) / 2;
    return [0, k, -k, 0, e, f];
  }
  const m = MARGEM_PEQUENA_MM * PT_POR_MM;
  const k = Math.min((W - 2 * m) / CAIXA.w, (H - 2 * m) / CAIXA.h);
  return [k, 0, 0, k, x0 + (W - CAIXA.w * k) / 2, y0 + (H - CAIXA.h * k) / 2];
}

export interface ResultadoFragil {
  bytes: Uint8Array;
  paginas: number;
}

/**
 * PDF de etiquetas de frágil: 10×15 uma por página; tamanhos pequenos em
 * linhas de bobina (como as etiquetas de produto). `linhas` limita o número
 * de páginas (o ZPL usa só a primeira linha como imagem).
 */
export async function gerarPdfFragil(
  quantidade: number,
  t: TamanhoFragil,
  bobina: Bobina,
  fontePesada: Uint8Array,
  linhas?: number,
): Promise<ResultadoFragil> {
  const qtd = Math.max(0, Math.floor(quantidade));
  if (!qtd) throw new Error('informe a quantidade de etiquetas');
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(`Etiqueta frágil ${t.nome}`);
  doc.setProducer('EasyTag');
  doc.setCreator('EasyTag');
  const fonte = await doc.embedFont(fontePesada, { subset: true });
  const capHeight = alturaMaiuscula(fontePesada);

  const colunas = t.emPe ? 1 : Math.max(1, Math.floor(bobina.colunas));
  const gap = t.emPe ? 0 : bobina.espacoColunasMm * PT_POR_MM;
  const W = t.larguraMm * PT_POR_MM;
  const H = t.alturaMm * PT_POR_MM;
  const totalLinhas = Math.min(Math.ceil(qtd / colunas), linhas ?? Infinity);
  for (let l = 0; l < totalLinhas; l++) {
    const pg = doc.addPage([colunas * W + (colunas - 1) * gap, H]);
    const nestaLinha = Math.min(colunas, qtd - l * colunas);
    for (let c = 0; c < nestaLinha; c++) desenhar(pg, fonte, capHeight, matriz(t, c * (W + gap), 0));
  }
  return { bytes: await doc.save(), paginas: totalLinhas };
}

/** Altura das maiúsculas a 1 pt, lida da própria fonte. */
function alturaMaiuscula(bytes: Uint8Array): number {
  const f = fontkit.create(bytes) as unknown as { capHeight: number; unitsPerEm: number };
  return f.capHeight / f.unitsPerEm;
}
