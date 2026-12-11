import { existsSync, readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { interpretarInbound, type ItemTexto } from '../src/core/inbound';

/** Monta uma página sintética no mesmo desenho do PDF do ML (dados fictícios). */
function paginaFicticia(): ItemTexto[] {
  const t = (y: number, x: number, texto: string): ItemTexto => ({ pagina: 1, x, y, texto });
  return [
    t(57, 509, 'Frete #11112222'),
    t(72, 419, 'Produtos do envio:'), t(72, 480, '3'), t(72, 489, '| Total de unidades:'), t(72, 551, '7'),
    t(210, 37.6, 'PRODUTO'), t(210, 237, 'UNIDADES'), t(210, 290.6, 'IDENTIFIÇÃO'), t(210, 376, 'INSTRUÇÕES DE PREPARAÇÃO'),
    // produto 1: nome em 2 linhas, sem categoria
    t(239.4, 37.6, 'Código ML: AAAA11111 Código universal:'), t(248, 37.6, '7890000000001 SKU: SKU-1'),
    t(259.4, 37.6, 'Produto Fictício Um Com Nome'), t(268.1, 37.6, 'Comprido'),
    t(236.5, 237, '4'), t(239.4, 290.6, 'Etiquetagem'), t(248, 290.6, 'obrigatória'),
    t(236.5, 387, 'A data de validade deve estar impressa'),
    // produto 2: SKU "-" e categoria
    t(326.2, 37.6, 'Código ML: BBBB22222 Código universal:'), t(334.8, 37.6, '7890000000002 SKU: -'),
    t(346.3, 37.6, 'Produto Dois'), t(360.6, 37.6, 'SUPERMERCADO'),
    t(323.3, 237, '2'), t(326.2, 290.6, 'Código universal'),
    // produto 3: universal na 1ª linha e SKU quebrado em outra linha
    t(421.6, 37.6, 'Código ML: CCCC33333 Código universal: 7890000000003'), t(430.2, 37.6, 'SKU:'),
    t(438.8, 37.6, 'KIT_COM_NOME_LONGO'), t(450.3, 37.6, 'Kit Três Itens'), t(464.6, 37.6, 'SUPERMERCADO'),
    t(418.7, 237, '1'), t(421.6, 290.6, 'Etiquetagem'), t(430.2, 290.6, 'obrigatória'),
  ];
}

describe('leitura do inbound', () => {
  it('lê produtos, quantidades e identificação por coluna', () => {
    const r = interpretarInbound(paginaFicticia());
    expect(r.envio).toBe('11112222');
    expect(r.avisos).toEqual([]);
    expect(r.produtos).toEqual([
      { codigoMl: 'AAAA11111', codigoUniversal: '7890000000001', sku: 'SKU-1', nome: 'Produto Fictício Um Com Nome Comprido', categoria: '', quantidade: 4, identificacao: 'etiquetagem' },
      { codigoMl: 'BBBB22222', codigoUniversal: '7890000000002', sku: '', nome: 'Produto Dois', categoria: 'SUPERMERCADO', quantidade: 2, identificacao: 'universal' },
      { codigoMl: 'CCCC33333', codigoUniversal: '7890000000003', sku: 'KIT_COM_NOME_LONGO', nome: 'Kit Três Itens', categoria: 'SUPERMERCADO', quantidade: 1, identificacao: 'etiquetagem' },
    ]);
  });

  it('avisa quando os totais não batem', () => {
    const itens = paginaFicticia().filter((i) => !(i.x === 237 && i.texto === '1'));
    const r = interpretarInbound(itens);
    expect(r.avisos.join(' ')).toMatch(/7 unidades/);
  });

  it('avisa quando não é um inbound', () => {
    const r = interpretarInbound([{ pagina: 1, x: 10, y: 10, texto: 'qualquer coisa' }]);
    expect(r.produtos).toEqual([]);
    expect(r.avisos[0]).toMatch(/Nenhum produto/);
  });

  // Arquivo real (fora do git): só roda na máquina que tem a pasta exemplos/.
  const real = 'exemplos/Inbound-83893456-preparation-instructions.pdf';
  it.runIf(existsSync(real))('lê o inbound real de exemplo inteiro', async () => {
    const doc = await getDocument({ data: new Uint8Array(readFileSync(real)), verbosity: 0 }).promise;
    const itens: ItemTexto[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const pg = await doc.getPage(p);
      const tc = await pg.getTextContent();
      for (const it of tc.items) {
        if ('str' in it && it.str.trim()) itens.push({ pagina: p, x: it.transform[4], y: pg.view[3] - it.transform[5], texto: it.str });
      }
    }
    const r = interpretarInbound(itens);
    // os totais do cabeçalho batem com o que foi lido (sem avisos)
    expect(r.avisos).toEqual([]);
    expect(r.produtos.length).toBe(r.totalProdutos);
    expect(r.produtos.reduce((a, p) => a + p.quantidade, 0)).toBe(r.totalUnidades);
    for (const p of r.produtos) {
      expect(p.codigoMl).toMatch(/^[A-Z]{4}\d{5}$/);
      expect(p.nome.length).toBeGreaterThan(3);
      expect(p.nome).not.toMatch(/SUPERMERCADO|Código/);
      expect(p.sku).not.toBe('-');
      expect(['etiquetagem', 'universal']).toContain(p.identificacao);
    }
  });
});
