import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Bitmap } from './zpl-imagem';

GlobalWorkerOptions.workerSrc = workerUrl;

/** Renderiza a 1ª página do PDF em 1-bit com `larguraDots` de largura (navegador). */
export async function rasterizarPrimeiraPagina(pdf: Uint8Array, larguraDots: number, alturaDots: number): Promise<Bitmap> {
  const tarefa = getDocument({ data: pdf.slice() });
  try {
    const doc = await tarefa.promise;
    const pg = await doc.getPage(1);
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
  } finally {
    await tarefa.destroy();
  }
}
