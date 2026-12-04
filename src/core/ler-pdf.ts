import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { ItemTexto } from './inbound';

GlobalWorkerOptions.workerSrc = workerUrl;

/** Extrai os textos (com posição) de um PDF, no próprio navegador. */
export async function textosDoPdf(dados: ArrayBuffer | Uint8Array): Promise<ItemTexto[]> {
  const tarefa = getDocument({ data: dados instanceof Uint8Array ? dados : new Uint8Array(dados) });
  const doc = await tarefa.promise;
  const itens: ItemTexto[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const pg = await doc.getPage(p);
    const altura = pg.view[3];
    const tc = await pg.getTextContent();
    for (const it of tc.items) {
      if (!('str' in it) || !it.str.trim()) continue;
      itens.push({ pagina: p, x: it.transform[4], y: altura - it.transform[5], texto: it.str });
    }
  }
  await tarefa.destroy();
  return itens;
}
