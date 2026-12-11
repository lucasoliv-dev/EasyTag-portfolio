import { existsSync, readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { separarVolumes } from '../src/core/volumes';
import { PT_POR_MM } from '../src/core/tipos';

// envio comum (entregar no Full) e envio com coleta: mesmo formato de 3 etiquetas por folha A4
const CASOS = [
  { envio: '83893456', etiquetas: 19 },
  { envio: '82865065', etiquetas: 15 },
];

describe('separarVolumes', () => {
  for (const { envio, etiquetas } of CASOS) {
    const arq = `exemplos/Envio-${envio}-Etiquetas-do-volumes.pdf`;
    it.skipIf(!existsSync(arq))(`separa as ${etiquetas} etiquetas do envio ${envio}, em ordem, uma por página 10 × 15`, async () => {
      const r = await separarVolumes(new Uint8Array(readFileSync(arq)));
      expect(r.etiquetas).toBe(etiquetas);
      const doc = await getDocument({ data: r.bytes.slice(), verbosity: 0 }).promise;
      expect(doc.numPages).toBe(etiquetas);
      for (let p = 1; p <= etiquetas; p++) {
        const pg = await doc.getPage(p);
        expect(pg.view[2]).toBeCloseTo(100 * PT_POR_MM, 1);
        expect(pg.view[3]).toBeCloseTo(150 * PT_POR_MM, 1);
        const itens = (await pg.getTextContent()).items;
        const textos = itens.map((i) => ('str' in i ? i.str : ''));
        expect(textos.filter((t) => t.startsWith('Envio:'))).toEqual([`Envio: ${envio}/${p}`, `Envio: ${envio}/${p}`]);
        // conteúdo dentro da página
        for (const i of itens) if ('transform' in i) expect(i.transform[4]).toBeGreaterThan(0);
      }
    });
  }

  it('recusa PDF sem etiqueta de volume', async () => {
    const { PDFDocument } = await import('pdf-lib');
    const d = await PDFDocument.create();
    d.addPage();
    await expect(separarVolumes(await d.save())).rejects.toThrow('não achei');
  });
});
