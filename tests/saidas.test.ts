import { existsSync, readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { expandirEtiquetas } from '../src/core/expandir';
import { MODELOS, modeloPorId } from '../src/core/modelos';
import { gerarPdf } from '../src/core/pdf';
import { escaparZpl, gerarZpl } from '../src/core/zpl';
import { PT_POR_MM, type Produto } from '../src/core/tipos';

const fonte = (peso: number) =>
  new Uint8Array(readFileSync(`node_modules/@fontsource/figtree/files/figtree-latin-${peso}-normal.woff`));
const fontes = { regular: fonte(400), negrito: fonte(700) };

const produto = (over: Partial<Produto> = {}): Produto => ({
  codigoMl: 'TEST12345',
  codigoUniversal: '7890000000001',
  sku: '7890000000001',
  nome: 'Kit 3 Ampolas Fictícias Para Teste Avançado 6ml',
  categoria: '',
  quantidade: 1,
  identificacao: 'etiquetagem',
  ...over,
});

async function textosPdf(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const paginas = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const pg = await doc.getPage(p);
    const tc = await pg.getTextContent();
    paginas.push({ w: pg.view[2], h: pg.view[3], textos: tc.items.map((i) => ('str' in i ? i.str : '')).filter(Boolean) });
  }
  return paginas;
}

describe('expansão por quantidade', () => {
  it('gera uma etiqueta por unidade, na ordem', () => {
    const e = expandirEtiquetas([
      { produto: produto({ codigoMl: 'AAAA11111' }), quantidade: 2 },
      { produto: produto({ codigoMl: 'BBBB22222' }), quantidade: 0 },
      { produto: produto({ codigoMl: 'CCCC33333' }), quantidade: 1 },
    ]);
    expect(e.map((x) => x.codigoMl)).toEqual(['AAAA11111', 'AAAA11111', 'CCCC33333']);
  });
});

describe('PDF da bobina', () => {
  it.each(MODELOS.map((m) => m.id))('modelo %s: página no tamanho da linha da bobina', async (id) => {
    const m = modeloPorId(id);
    const etq = expandirEtiquetas([{ produto: produto(), quantidade: 3 }]);
    const r = await gerarPdf(etq, m, { colunas: 2, espacoColunasMm: 3 }, fontes);
    const pgs = await textosPdf(r.bytes);
    expect(r.paginas).toBe(2); // 3 etiquetas em 2 colunas
    expect(pgs).toHaveLength(2);
    expect(pgs[0].w).toBeCloseTo((2 * m.larguraMm + 3) * PT_POR_MM, 1);
    expect(pgs[0].h).toBeCloseTo(m.alturaMm * PT_POR_MM, 1);
    expect(pgs[0].textos.filter((t) => t === 'TEST12345')).toHaveLength(2);
    expect(pgs[1].textos.filter((t) => t === 'TEST12345')).toHaveLength(1);
    expect(pgs[0].textos).toContain('SKU: 7890000000001');
  });

  it('mantém acentos e corta nome comprido com reticências', async () => {
    const nome = 'Óleo Capilar Máscara Nutrição Intensiva Para Cabelos Secos E Danificados Com Queratina 500ml';
    const r = await gerarPdf(expandirEtiquetas([{ produto: produto({ nome }), quantidade: 1 }]), modeloPorId('40x25'), { colunas: 1, espacoColunasMm: 0 }, fontes);
    const [pg] = await textosPdf(r.bytes);
    expect(pg.textos.join(' ')).toMatch(/^.*Óleo Capilar Máscara/);
    expect(pg.textos.some((t) => t.endsWith('…'))).toBe(true);
    expect(r.nomesCortados).toEqual(['TEST12345']);
  });

  it('sem SKU não imprime a linha', async () => {
    const r = await gerarPdf(expandirEtiquetas([{ produto: produto({ sku: '' }), quantidade: 1 }]), modeloPorId('50x25'), { colunas: 1, espacoColunasMm: 0 }, fontes);
    const [pg] = await textosPdf(r.bytes);
    expect(pg.textos.some((t) => t.startsWith('SKU'))).toBe(false);
  });
});

describe('ZPL', () => {
  it('escapa _ ^ ~ para ^FH', () => {
    expect(escaparZpl('KIT_A^B~C')).toBe('KIT_5FA_5EB_7EC');
  });

  it('uma coluna: agrupa a quantidade em ^PQ', () => {
    const z = gerarZpl(expandirEtiquetas([{ produto: produto(), quantidade: 5 }]), modeloPorId('40x25'), { colunas: 1, espacoColunasMm: 0 });
    expect(z.match(/\^XA/g)).toHaveLength(1);
    expect(z).toContain('^PQ5,0,1,Y^XZ');
    expect(z).not.toContain('^PW');
  });

  it('duas colunas: segunda etiqueta deslocada de (largura + espaço) em dots', () => {
    const z = gerarZpl(expandirEtiquetas([{ produto: produto(), quantidade: 3 }]), modeloPorId('40x25'), { colunas: 2, espacoColunasMm: 3 });
    const blocos = z.trim().split('^XZ').filter((b) => b.trim());
    expect(blocos).toHaveLength(2);
    expect(blocos[0]).toContain('^PW664'); // (40+3+40) mm × 8
    expect(blocos[0]).toContain('^FO25,15^BY2'); // 1ª coluna
    expect(blocos[0]).toContain('^FO369,15^BY2'); // 25 + 43 mm × 8
    expect(blocos[1].match(/\^BC/g)).toHaveLength(1);
  });

  // Confere com o ZPL que o próprio ML gerou (arquivo fora do git): os dados
  // vêm do próprio arquivo, então nenhum produto real fica versionado.
  const real = 'exemplos/Etiquetas-de-produto-ZTXX75086.txt';
  it.runIf(existsSync(real))('40x25 igual ao ZPL do ML (sem os campos vazios)', () => {
    const ml = readFileSync(real, 'utf8')
      .split(/\r?\n/)
      .filter((l) => l && !/\^FD\^FS$/.test(l));
    const campo = (re: RegExp) => ml.map((l) => re.exec(l)?.[1]).find(Boolean)!;
    const p = produto({
      codigoMl: campo(/\^BCN.*\^FD(.+)\^FS/),
      nome: campo(/\^FB300,2.*\^FD(.+)\^FS/),
      sku: campo(/\^FDSKU: (.+)\^FS/),
    });
    const nosso = gerarZpl(expandirEtiquetas([{ produto: p, quantidade: 1 }]), modeloPorId('40x25'), { colunas: 1, espacoColunasMm: 0 })
      .trim()
      .split('\n');
    expect(nosso).toEqual(ml);
  });
});

describe('SKU longo', () => {
  it('cabe inteiro reduzindo a fonte', async () => {
    const r = await gerarPdf(
      expandirEtiquetas([{ produto: produto({ sku: 'KIT_TESTE_COM_NOME_BEM_LONGO' }), quantidade: 1 }]),
      modeloPorId('40x25'),
      { colunas: 1, espacoColunasMm: 0 },
      fontes,
    );
    const [pg] = await textosPdf(r.bytes);
    expect(pg.textos).toContain('SKU: KIT_TESTE_COM_NOME_BEM_LONGO');
  });
});
