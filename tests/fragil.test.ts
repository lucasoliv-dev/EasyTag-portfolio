import { readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { gerarPdfFragil, TAMANHOS_FRAGIL, tamanhoFragilPorId } from '../src/core/fragil';
import { PT_POR_MM } from '../src/core/tipos';
import { bitmapParaGfa, zplDeImagem, type Bitmap } from '../src/core/zpl-imagem';

const pesada = new Uint8Array(readFileSync('node_modules/@fontsource/figtree/files/figtree-latin-900-normal.woff'));

/** Decodifica ^GFA comprimido de volta para pixels (para conferir a compressão). */
function decodificarGfa(campo: string, largura: number, altura: number): Uint8Array {
  const [, , , bpl, dados] = /^\^GFA,(\d+),(\d+),(\d+),(.*)$/s.exec(campo)!;
  const bytesLinha = Number(bpl);
  const hexLinha = bytesLinha * 2;
  const linhas: string[] = [];
  let atual = '';
  let rep = 0;
  for (const ch of dados) {
    if (ch >= 'G' && ch <= 'Y') rep += ch.charCodeAt(0) - 70;
    else if (ch >= 'g' && ch <= 'z') rep += (ch.charCodeAt(0) - 102) * 20;
    else if (ch === ',' || ch === '!') {
      linhas.push(atual.padEnd(hexLinha, ch === ',' ? '0' : 'F'));
      atual = '';
    } else if (ch === ':') linhas.push(linhas[linhas.length - 1]);
    else {
      atual += ch.repeat(rep || 1);
      rep = 0;
      if (atual.length === hexLinha) {
        linhas.push(atual);
        atual = '';
      }
    }
  }
  expect(linhas).toHaveLength(altura);
  const px = new Uint8Array(largura * altura);
  linhas.forEach((h, y) => {
    for (let x = 0; x < largura; x++) {
      const byte = parseInt(h.slice((x >> 3) * 2, (x >> 3) * 2 + 2), 16);
      px[y * largura + x] = (byte >> (7 - (x & 7))) & 1;
    }
  });
  return px;
}

describe('ZPL de imagem', () => {
  it('comprime e volta igual (bordas, faixas, linhas repetidas, largura não múltipla de 8)', () => {
    const largura = 803;
    const altura = 60;
    const px = new Uint8Array(largura * altura);
    for (let y = 0; y < altura; y++)
      for (let x = 0; x < largura; x++) {
        if (y < 5 || x < 3 || (y > 20 && y < 30 && x > 100 && x < 700) || (y === 40 && x % 7 === 0) || (y >= 50 && x > 400)) px[y * largura + x] = 1;
      }
    const b: Bitmap = { largura, altura, pixels: px };
    const gfa = bitmapParaGfa(b);
    expect(decodificarGfa(gfa, largura, altura)).toEqual(px);
    expect(gfa.length).toBeLessThan(((largura + 7) >> 3) * 2 * altura / 4); // comprime bem
  });

  it('bloco completo com tamanho e cópias', () => {
    const z = zplDeImagem({ largura: 16, altura: 2, pixels: new Uint8Array(32) }, 7);
    expect(z).toContain('^PW16');
    expect(z).toContain('^LL2');
    expect(z).toContain('^PQ7,0,1,Y');
  });
});

describe('PDF de frágil', () => {
  async function paginas(bytes: Uint8Array) {
    const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
    const out = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const pg = await doc.getPage(p);
      const tc = await pg.getTextContent();
      out.push({ w: pg.view[2], h: pg.view[3], texto: tc.items.map((i) => ('str' in i ? i.str : '')).join('') });
    }
    return out;
  }

  it('10×15: uma etiqueta em pé por página, com acento', async () => {
    const r = await gerarPdfFragil(3, tamanhoFragilPorId('100x150'), { colunas: 2, espacoColunasMm: 3 }, pesada);
    const pgs = await paginas(r.bytes);
    expect(pgs).toHaveLength(3);
    expect(pgs[0].w).toBeCloseTo(100 * PT_POR_MM, 1);
    expect(pgs[0].h).toBeCloseTo(150 * PT_POR_MM, 1);
    expect(pgs[0].texto).toBe('FRÁGIL');
  });

  it.each(TAMANHOS_FRAGIL.filter((t) => !t.emPe).map((t) => t.id))('%s: linhas de bobina, última incompleta', async (id) => {
    const t = tamanhoFragilPorId(id);
    const r = await gerarPdfFragil(5, t, { colunas: 2, espacoColunasMm: 3 }, pesada);
    const pgs = await paginas(r.bytes);
    expect(pgs).toHaveLength(3);
    expect(pgs[0].w).toBeCloseTo((2 * t.larguraMm + 3) * PT_POR_MM, 1);
    expect(pgs[0].texto.match(/FRÁGIL/g)).toHaveLength(2);
    expect(pgs[2].texto).toBe('FRÁGIL');
  });

  it('limita as linhas (usado para gerar a imagem do ZPL)', async () => {
    const r = await gerarPdfFragil(50, tamanhoFragilPorId('40x25'), { colunas: 2, espacoColunasMm: 3 }, pesada, 1);
    expect(r.paginas).toBe(1);
  });
});
