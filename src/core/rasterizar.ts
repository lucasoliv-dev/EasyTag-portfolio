import { getDocument, GlobalWorkerOptions, type PDFPageProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Bitmap } from './zpl-imagem';

GlobalWorkerOptions.workerSrc = workerUrl;

/** Renderiza a 1ª página do PDF em 1-bit com `larguraDots` de largura (navegador). */
export async function rasterizarPrimeiraPagina(pdf: Uint8Array, larguraDots: number, alturaDots: number): Promise<Bitmap> {
  return (await rasterizarPaginas(pdf, larguraDots, alturaDots, 1))[0];
}

/** Renderiza as páginas do PDF (até `max`) em 1-bit, cada uma com `larguraDots` de largura. */
export async function rasterizarPaginas(pdf: Uint8Array, larguraDots: number, alturaDots: number, max = Infinity): Promise<Bitmap[]> {
  const tarefa = getDocument({ data: pdf.slice() });
  try {
    const doc = await tarefa.promise;
    const bitmaps: Bitmap[] = [];
    for (let n = 1; n <= Math.min(max, doc.numPages); n++) bitmaps.push(await rasterizar(await doc.getPage(n), larguraDots, alturaDots));
    return bitmaps;
  } finally {
    await tarefa.destroy();
  }
}

async function rasterizar(pg: PDFPageProxy, larguraDots: number, alturaDots: number): Promise<Bitmap> {
  const base = pg.getViewport({ scale: 1 });
  const viewport = pg.getViewport({ scale: larguraDots / base.width });
  const canvas = document.createElement('canvas');
  canvas.width = larguraDots;
  canvas.height = alturaDots;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, larguraDots, alturaDots);
  await pg.render({ canvas, canvasContext: ctx, viewport }).promise;
  const { data } = ctx.getImageData(0, 0, larguraDots, alturaDots);
  const pixels = new Uint8Array(larguraDots * alturaDots);
  for (let i = 0; i < pixels.length; i++) {
    const lum = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    pixels[i] = lum < 128 ? 1 : 0;
  }
  return { largura: larguraDots, altura: alturaDots, pixels };
}
