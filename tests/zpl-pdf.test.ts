import { existsSync, readFileSync } from 'node:fs';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { PT_POR_MM } from '../src/core/tipos';
import { decodificarGfa, zplParaPdf } from '../src/core/zpl-pdf';

const negrito = new Uint8Array(readFileSync('node_modules/@fontsource/figtree/files/figtree-latin-700-normal.woff'));

async function textos(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const paginas = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const pg = await doc.getPage(p);
    const t = (await pg.getTextContent()).items.map((i) => ('str' in i ? i.str : '')).filter(Boolean);
    paginas.push({ w: pg.view[2], h: pg.view[3], t });
  }
  return paginas;
}

/** Cor de preenchimento de cada texto da 1ª página, na ordem. */
async function coresDosTextos(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const ops = await (await doc.getPage(1)).getOperatorList();
  let cor = '';
  const cores: string[] = [];
  ops.fnArray.forEach((f, i) => {
    if (f === OPS.setFillRGBColor || f === OPS.setFillGray) cor = JSON.stringify(ops.argsArray[i]);
    if (f === OPS.showText) cores.push(cor);
  });
  return cores;
}

describe('decodificarGfa', () => {
  it('entende a compressão ASCII da Zebra', () => {
    // 2 bytes por linha: "I0" = 3 zeros; "," = linha branca; "!" = linha preta; ":" = repete
    expect([...decodificarGfa('I0F,!:', 8, 2)]).toEqual([0x00, 0x0f, 0x00, 0x00, 0xff, 0xff, 0xff, 0xff]);
    // "g" = 20 repetições
    expect([...decodificarGfa('gA', 10, 10)]).toEqual(new Array(10).fill(0xaa));
  });
});

describe('zplParaPdf', () => {
  it('desenha texto, caixa, código de barras, QR e respeita ^PW/^LL e ^PQ', async () => {
    const z = '^XA^PW400^LL200^FO10,10^GB100,50,3^FS^FO10,70^A0N,30,30^FH^FDA_C3_A7_C3_A3o^FS^FO200,10^BY2^BCN,50,N,N^FDAB12^FS^FO300,100^BQN,2,3^FDLA,teste^FS^PQ2^XZ';
    const r = await zplParaPdf(z, negrito);
    expect(r.etiquetas).toBe(2);
    const p = await textos(r.bytes);
    expect(p).toHaveLength(2);
    expect(p[0].w).toBeCloseTo(50 * PT_POR_MM, 1);
    expect(p[0].h).toBeCloseTo(25 * PT_POR_MM, 1);
    expect(p[0].t).toEqual(['Ação']);
  });

  it('texto invertido (^FR ou ^LRY) sai branco sobre a faixa preta e preto fora dela', async () => {
    const faixa = '^FO0,0^GB200,50,50^FS';
    const fr = await zplParaPdf(`^XA${faixa}^FO10,10^A0N,30,30^FR^FDSSP22^FS^FO10,100^A0N,30,30^FR^FD06:00^FS^XZ`, negrito);
    const lr = await zplParaPdf(`^XA^LRY${faixa}^FO10,10^A0N,30,30^FDSSP22^FS^LRN^FO10,100^A0N,30,30^FD06:00^FS^XZ`, negrito);
    for (const r of [fr, lr]) {
      const [dentro, fora] = await coresDosTextos(r.bytes);
      expect(dentro).not.toBe(fora);
      expect(fora).toMatch(/"#000000"|\[0,0,0\]|^\[0\]$/);
      expect(r.avisos).toEqual([]);
    }
  });

  it('avisa o que não desenha em vez de sumir em silêncio', async () => {
    const r = await zplParaPdf('^XA^MCY^FX comentário^FS^FO10,10^B3N,N,50^FDABC^FS^FO10,100^A0R,30,30^FDgirado^FS^FO1,1^GC50,2^FS^XZ', negrito);
    expect(r.avisos).toEqual(expect.arrayContaining(['código de barras ^B3', 'texto ou código girado', 'comando ^GC']));
    expect(r.avisos).toHaveLength(3);
  });

  it('recusa arquivo sem etiqueta', async () => {
    await expect(zplParaPdf('oi', negrito)).rejects.toThrow('não achei');
  });

  for (const envio of ['83893456', '83893455'])
    it.skipIf(!existsSync(`exemplos/Envio-${envio}-Etiquetas-do-volumes.txt`))(`etiquetas de volume reais do envio ${envio}`, async () => {
      const zpl = readFileSync(`exemplos/Envio-${envio}-Etiquetas-do-volumes.txt`, 'utf8');
      const n = (zpl.match(/\^XA/g) ?? []).length;
      const r = await zplParaPdf(zpl, negrito);
      expect(r.etiquetas).toBe(n);
      expect(r.avisos).toEqual([]);
      const p = await textos(r.bytes);
      p.forEach((pg, i) => {
        expect(pg.w).toBeCloseTo(100 * PT_POR_MM, 1);
        expect(pg.h).toBeCloseTo(150 * PT_POR_MM, 1);
        expect(pg.t).toContain(`Envio: ${envio}/${i + 1}`);
        expect(pg.t).toContain('NÃO VÁLIDA PARA COLETA');
        expect(pg.t).toContain('Centro logístico Perus - BRRC01');
        expect(pg.t).toContain('BRRC01');
      });
    });
});
