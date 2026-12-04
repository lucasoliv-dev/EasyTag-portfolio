import { readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { expandirEtiquetas } from '../src/core/expandir';
import { modeloPorId, MODELOS } from '../src/core/modelos';
import { gerarPdf } from '../src/core/pdf';
import { PT_POR_MM, type Produto } from '../src/core/tipos';
import { avisoValidade, diasAteValidade, formatarValidade, gerarPdfValidade } from '../src/core/validade';
import { cortarParaZpl, gerarZpl } from '../src/core/zpl';

const fonte = (p: number) => new Uint8Array(readFileSync(`node_modules/@fontsource/figtree/files/figtree-latin-${p}-normal.woff`));

async function textos(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const out = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const pg = await doc.getPage(p);
    const tc = await pg.getTextContent();
    out.push({ w: pg.view[2], h: pg.view[3], t: tc.items.map((i) => ('str' in i ? i.str : '')).filter((s) => s.trim()) });
  }
  return out;
}

const produto: Produto = {
  codigoMl: 'TEST12345', codigoUniversal: '', sku: 'SKU-1', nome: 'Produto Fictício Com Um Nome Bem Comprido Para Duas Linhas Inteiras',
  categoria: '', quantidade: 2, identificacao: 'etiquetagem',
};

describe('datas', () => {
  it('formata dia/mês/ano e mês/ano', () => {
    expect(formatarValidade('2027-12-31', 'dia')).toBe('31/12/2027');
    expect(formatarValidade('2027-12-31', 'mes')).toBe('12/2027');
    expect(formatarValidade('2027-03', 'dia')).toBe('03/2027');
    expect(formatarValidade('', 'dia')).toBe('');
  });
  it('conta dias até a validade (mês/ano vai até o fim do mês)', () => {
    const hoje = new Date(2026, 11, 4);
    expect(diasAteValidade('2026-12-05', hoje)).toBe(1);
    expect(diasAteValidade('2027-03-04', hoje)).toBe(90);
    expect(diasAteValidade('2026-12', hoje)).toBe(27);
    expect(diasAteValidade('xx', hoje)).toBeNull();
  });
  it('avisa validade vencida ou com menos de 90 dias', () => {
    const hoje = new Date(2026, 11, 4);
    expect(avisoValidade('2026-12-01', 'dia', hoje)).toMatch(/passou/);
    expect(avisoValidade('2027-01-10', 'dia', hoje)).toMatch(/Faltam 37 dias/);
    expect(avisoValidade('2027-03-04', 'dia', hoje)).toBe('');
    // mês/ano vale até o fim do mês: 01/03/2027 impresso como 03/2027 já passa dos 90 dias
    expect(avisoValidade('2027-03-01', 'dia', hoje)).not.toBe('');
    expect(avisoValidade('2027-03-01', 'mes', hoje)).toBe('');
    expect(avisoValidade('', 'dia', hoje)).toBe('');
  });
});

describe('validade dentro da etiqueta de produto', () => {
  it('só os produtos com validade ganham a linha; o nome cai para 1 linha', async () => {
    const etq = expandirEtiquetas([
      { produto, quantidade: 1, validade: '31/12/2027' },
      { produto: { ...produto, codigoMl: 'TEST67890' }, quantidade: 1 },
    ]);
    const r = await gerarPdf(etq, modeloPorId('40x25'), { colunas: 2, espacoColunasMm: 3 }, { regular: fonte(400), negrito: fonte(700) });
    const [pg] = await textos(r.bytes);
    expect(pg.t.filter((s) => s === 'Validade: 31/12/2027')).toHaveLength(1);
    // a etiqueta sem validade mantém as 2 linhas de nome
    expect(pg.t.filter((s) => s.startsWith('Produto Fictício'))).toHaveLength(2);
  });

  it.each(MODELOS.map((m) => m.id))('ZPL %s: linha de validade e nome em 1 linha', (id) => {
    const m = modeloPorId(id);
    const z = gerarZpl(expandirEtiquetas([{ produto, quantidade: 1, validade: '12/2027' }]), m, { colunas: 1, espacoColunasMm: 0 });
    expect(z.match(/\^FDValidade: 12\/2027\^FS/g)).toHaveLength(2); // negrito simulado
    expect(z).toMatch(new RegExp(`\\^FB${m.zplNome.largura},1,`));
    const nome = /\^FB\d+,1,\d,L\^FH\^FD(.+?)\^FS/.exec(z)![1];
    expect(nome.length).toBeLessThanOrEqual(Math.floor(m.zplNome.largura / (0.55 * m.zplNome.fonteL)));
  });

  it('sem validade o ZPL continua com 2 linhas de nome', () => {
    const z = gerarZpl(expandirEtiquetas([{ produto, quantidade: 1 }]), modeloPorId('40x25'), { colunas: 1, espacoColunasMm: 0 });
    expect(z).toContain('^FB300,2,0,L');
    expect(z).not.toContain('Validade');
  });

  it('não agrupa no ^PQ etiquetas do mesmo produto com validades diferentes', () => {
    const z = gerarZpl(
      expandirEtiquetas([{ produto, quantidade: 2, validade: '01/2027' }, { produto, quantidade: 3, validade: '02/2027' }]),
      modeloPorId('40x25'),
      { colunas: 1, espacoColunasMm: 0 },
    );
    expect(z).toContain('^PQ2,');
    expect(z).toContain('^PQ3,');
  });

  it('corta nome para o ZPL', () => {
    expect(cortarParaZpl('a'.repeat(100), 300, 18)).toHaveLength(30);
    expect(cortarParaZpl('curto', 300, 18)).toBe('curto');
  });
});

describe('etiqueta de validade separada', () => {
  const fontes = { pesada: fonte(900), negrito: fonte(700) };
  it.each(MODELOS.map((m) => m.id))('%s: bobina, com e sem lote', async (id) => {
    const t = modeloPorId(id);
    const com = await textos((await gerarPdfValidade(3, t, { colunas: 2, espacoColunasMm: 3 }, { validade: '31/12/2027', lote: 'L123' }, fontes)).bytes);
    expect(com).toHaveLength(2);
    expect(com[0].w).toBeCloseTo((2 * t.larguraMm + 3) * PT_POR_MM, 1);
    expect(com[0].t).toEqual(['VALIDADE', '31/12/2027', 'LOTE: L123', 'VALIDADE', '31/12/2027', 'LOTE: L123']);
    expect(com[1].t).toEqual(['VALIDADE', '31/12/2027', 'LOTE: L123']);
    const sem = await textos((await gerarPdfValidade(1, t, { colunas: 1, espacoColunasMm: 0 }, { validade: '12/2027' }, fontes)).bytes);
    expect(sem[0].t).toEqual(['VALIDADE', '12/2027']);
  });
  it('exige data', async () => {
    await expect(gerarPdfValidade(1, modeloPorId('40x25'), { colunas: 1, espacoColunasMm: 0 }, { validade: '' }, fontes)).rejects.toThrow();
  });
});
