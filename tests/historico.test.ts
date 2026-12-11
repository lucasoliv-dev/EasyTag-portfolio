import { readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import {
  agruparPorEnvio,
  dataBr,
  filtrar,
  limparEnvio,
  registroAvulso,
  registroEnvio,
  situacao,
  temAcesso,
  textoSituacao,
  type Impressao,
} from '../src/core/historico';
import { cobranca, PLANOS, precoPorMes } from '../src/core/planos';
import { gerarRelatorio } from '../src/core/relatorio';
import type { Produto } from '../src/core/tipos';

const produto = (over: Partial<Produto> = {}): Produto => ({
  codigoMl: 'TEST12345',
  codigoUniversal: '',
  sku: 'SKU-1',
  nome: 'Produto Fictício de Teste',
  categoria: '',
  quantidade: 5,
  identificacao: 'etiquetagem',
  ...over,
});

const impressao = (over: Partial<Impressao> = {}): Impressao => ({
  id: crypto.randomUUID(),
  criado_em: '2026-12-01T10:00:00Z',
  tipo: 'envio',
  envio: '11112222',
  observacao: null,
  formato: 'pdf',
  modelo: '40x25',
  etiquetas: 3,
  validade: null,
  lote: null,
  impressao_itens: [{ codigo_ml: 'TEST12345', sku: 'SKU-1', nome: 'Produto Fictício', quantidade: 3, validade: '2027-12-31' }],
  ...over,
});

describe('registro do envio Full', () => {
  it('grava produtos, quantidades e validade por produto', () => {
    const r = registroEnvio({
      envio: '#11112222',
      formato: 'zpl',
      modelo: '40x25',
      itens: [
        { produto: produto(), quantidade: 3, validade: '2027-12-31' },
        { produto: produto({ codigoMl: 'TEST99999', sku: '' }), quantidade: 2, validade: '' },
        { produto: produto({ codigoMl: 'ZERO' }), quantidade: 0, validade: '' },
      ],
    })!;
    expect(r.tipo).toBe('envio');
    expect(r.envio).toBe('11112222');
    expect(r.etiquetas).toBe(5);
    expect(r.itens).toEqual([
      { codigoMl: 'TEST12345', sku: 'SKU-1', nome: 'Produto Fictício de Teste', quantidade: 3, validade: '2027-12-31' },
      { codigoMl: 'TEST99999', sku: '', nome: 'Produto Fictício de Teste', quantidade: 2, validade: '' },
    ]);
  });

  it('nada impresso, nada gravado', () => {
    expect(registroEnvio({ envio: '1', formato: 'pdf', modelo: '40x25', itens: [] })).toBeNull();
  });

  it('data de validade inválida não vai para o banco', () => {
    const r = registroEnvio({ envio: '', formato: 'pdf', modelo: '40x25', itens: [{ produto: produto(), quantidade: 1, validade: '31/12/2027' }] })!;
    expect(r.itens[0].validade).toBe('');
  });
});

describe('registro de validade e frágil', () => {
  it('frágil: quantidade só para o envio, sem produto', () => {
    const r = registroAvulso({ tipo: 'fragil', envio: ' 8389 3456 ', observacao: '  caixas   grandes ', formato: 'pdf', modelo: '100x150', etiquetas: 4 })!;
    expect(r).toMatchObject({ tipo: 'fragil', envio: '83893456', observacao: 'caixas grandes', etiquetas: 4, itens: [], validade: '', lote: '' });
  });

  it('volume: guarda envio e quantidade, sem validade nem lote', () => {
    const r = registroAvulso({ tipo: 'volume', envio: '82865065', observacao: '', formato: 'pdf', modelo: '100x150', etiquetas: 15, lote: 'x' })!;
    expect(r).toMatchObject({ tipo: 'volume', envio: '82865065', etiquetas: 15, modelo: '100x150', validade: '', lote: '', itens: [] });
  });

  it('validade: guarda data, lote e observação opcional', () => {
    const r = registroAvulso({ tipo: 'validade', envio: '', observacao: '', formato: 'zpl', modelo: '40x25', etiquetas: 10, validade: '2027-06-30', lote: 'L1' })!;
    expect(r).toMatchObject({ envio: '', observacao: '', validade: '2027-06-30', lote: 'L1' });
  });

  it('corta textos longos e ignora quantidade zero', () => {
    expect(registroAvulso({ tipo: 'fragil', envio: '', observacao: 'x'.repeat(500), formato: 'pdf', modelo: 'a', etiquetas: 1 })!.observacao).toHaveLength(300);
    expect(registroAvulso({ tipo: 'fragil', envio: '', observacao: '', formato: 'pdf', modelo: 'a', etiquetas: 0 })).toBeNull();
    expect(limparEnvio('Frete #123-456')).toBe('123456');
  });
});

describe('situação da conta', () => {
  const agora = new Date('2026-12-04T12:00:00Z');
  const base = { email: 'a@exemplo.test', plano: null, assinatura_status: null };

  it('teste grátis com dias restantes', () => {
    const s = situacao({ ...base, teste_ate: '2026-12-09T12:00:00Z', ativo_ate: null }, agora);
    expect(s).toEqual({ tipo: 'teste', diasRestantes: 5 });
    expect(textoSituacao(s)).toBe('Teste grátis: 5 dias');
    expect(temAcesso(s)).toBe(true);
  });

  it('fase de desenvolvimento: libera todo mundo', () => {
    const s = situacao({ ...base, teste_ate: '2026-01-01T12:00:00Z', ativo_ate: null }, agora, true);
    expect(s).toEqual({ tipo: 'gratis' });
    expect(temAcesso(s)).toBe(true);
    expect(textoSituacao(s)).toBe('Grátis na fase de desenvolvimento');
  });

  it('teste acabou sem assinatura: bloqueia', () => {
    const s = situacao({ ...base, teste_ate: '2026-12-01T12:00:00Z', ativo_ate: null }, agora);
    expect(s).toEqual({ tipo: 'bloqueada', tinhaAssinatura: false });
    expect(temAcesso(s)).toBe(false);
  });

  it('assinatura em dia vale mais que o teste', () => {
    const s = situacao({ ...base, teste_ate: '2026-12-01T12:00:00Z', ativo_ate: '2027-01-04T12:00:00Z' }, agora);
    expect(s.tipo).toBe('assinante');
    expect(textoSituacao(s)).toMatch(/^Assinatura ativa até/);
  });

  it('assinatura vencida: bloqueia e lembra que já assinou', () => {
    const s = situacao({ ...base, teste_ate: '2026-10-01T12:00:00Z', ativo_ate: '2026-11-30T12:00:00Z' }, agora);
    expect(s).toEqual({ tipo: 'bloqueada', tinhaAssinatura: true });
  });
});

describe('planos', () => {
  it('mesmos valores do BipProva', () => {
    expect(PLANOS.map((p) => [p.id, precoPorMes(p), cobranca(p)])).toEqual([
      ['mensal', 'R$ 29,90/mês', 'cobrado todo mês'],
      ['trimestral', 'R$ 26,90/mês', 'R$ 80,70 a cada 3 meses'],
      ['semestral', 'R$ 24,90/mês', 'R$ 149,40 a cada 6 meses'],
      ['anual', 'R$ 19,90/mês', 'R$ 238,80 a cada 12 meses'],
    ]);
  });
});

describe('tela de histórico', () => {
  const lista = [
    impressao({ criado_em: '2026-12-01T10:00:00Z' }),
    impressao({ criado_em: '2026-12-03T10:00:00Z', tipo: 'fragil', impressao_itens: [], observacao: 'Caixa grande' }),
    impressao({ criado_em: '2026-12-02T10:00:00Z', envio: null, tipo: 'validade', validade: '2027-01-31', impressao_itens: [] }),
  ];

  it('agrupa por envio, mais recente primeiro', () => {
    const g = agruparPorEnvio(lista);
    expect(g.map((x) => x.envio)).toEqual(['11112222', '']);
    expect(g[0].impressoes.map((i) => i.tipo)).toEqual(['fragil', 'envio']);
  });

  it('busca por envio, código, SKU e observação (sem acento)', () => {
    expect(filtrar(lista, '#11112222')).toHaveLength(2);
    expect(filtrar(lista, 'test12345')).toHaveLength(1);
    expect(filtrar(lista, 'caixa')).toHaveLength(1);
    expect(filtrar(lista, 'ficticio')).toHaveLength(1);
    expect(filtrar(lista, 'fragil')).toHaveLength(1);
    expect(filtrar(lista, '')).toHaveLength(3);
  });

  it('data sem fuso', () => {
    expect(dataBr('2027-12-31')).toBe('31/12/2027');
    expect(dataBr(null)).toBe('');
  });
});

describe('relatório em PDF', () => {
  const fonte = (peso: number) =>
    new Uint8Array(readFileSync(`node_modules/@fontsource/figtree/files/figtree-latin-${peso}-normal.woff`));

  it('lista envios, produtos e observações', async () => {
    const lista = [
      impressao(),
      impressao({ tipo: 'fragil', envio: null, observacao: 'Caixas do galpão', impressao_itens: [], etiquetas: 4 }),
    ];
    const r = await gerarRelatorio(lista, { regular: fonte(400), negrito: fonte(700) }, { email: 'a@exemplo.test' });
    expect(r.paginas).toBe(1);
    const doc = await getDocument({ data: r.bytes.slice(), verbosity: 0 }).promise;
    const tc = await (await doc.getPage(1)).getTextContent();
    const texto = tc.items.map((i) => ('str' in i ? i.str : '')).join(' ');
    for (const t of ['Envio #11112222', 'TEST12345', 'SKU-1', '31/12/2027', 'Sem envio', 'Caixas do galpão', 'a@exemplo.test'])
      expect(texto).toContain(t);
  });

  it('muitas linhas viram várias páginas', async () => {
    const itens = Array.from({ length: 120 }, (_, n) => ({ codigo_ml: `C${n}`, sku: '', nome: 'X', quantidade: 1, validade: null }));
    const r = await gerarRelatorio([impressao({ impressao_itens: itens })], { regular: fonte(400), negrito: fonte(700) }, { email: 'a@exemplo.test' });
    expect(r.paginas).toBeGreaterThan(1);
  });
});
