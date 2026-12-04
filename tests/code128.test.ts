import { describe, expect, it } from 'vitest';
import { modulosCode128, PADROES_CODE128, segmentosCode128, simbolosCode128 } from '../src/core/code128';

/** Decodifica as larguras de volta para texto, conferindo checksum. */
function decodificar(larguras: number[]): string {
  const tabela = new Map(PADROES_CODE128.map((p, v) => [p, v]));
  const vals: number[] = [];
  let i = 0;
  while (i < larguras.length) {
    const n = larguras.length - i === 7 ? 7 : 6;
    const v = tabela.get(larguras.slice(i, i + n).join(''));
    if (v === undefined) throw new Error(`padrão inválido em ${i}`);
    vals.push(v);
    i += n;
  }
  const dados = vals.slice(0, -2);
  let soma = dados[0];
  for (let k = 1; k < dados.length; k++) soma += dados[k] * k;
  expect(vals.at(-2)).toBe(soma % 103);
  expect(vals.at(-1)).toBe(106);
  let modo = dados[0] === 105 ? 'C' : 'B';
  let s = '';
  for (const v of dados.slice(1)) {
    if (v === 99) modo = 'C';
    else if (v === 100) modo = 'B';
    else s += modo === 'C' ? String(v).padStart(2, '0') : String.fromCharCode(v + 32);
  }
  return s;
}

describe('Code128', () => {
  it('tabela íntegra: 107 padrões únicos de 11 módulos (stop com 13)', () => {
    expect(PADROES_CODE128).toHaveLength(107);
    expect(new Set(PADROES_CODE128).size).toBe(107);
    PADROES_CODE128.forEach((p, v) => {
      const soma = [...p].reduce((a, c) => a + Number(c), 0);
      expect(soma, `valor ${v}`).toBe(v === 106 ? 13 : 11);
    });
    expect(PADROES_CODE128[0]).toBe('212222');
    expect(PADROES_CODE128[104]).toBe('211214');
    expect(PADROES_CODE128[105]).toBe('211232');
  });

  it.each(['ABCD12345', 'WXYZ67890', 'KIT_TESTE_COM_UNDERLINE', '7890000000001', 'A1', '12345678', 'AB123456CD7'])(
    'codifica e decodifica %s',
    (t) => expect(decodificar(modulosCode128(t))).toBe(t),
  );

  it('usa o subconjunto C só onde economiza', () => {
    expect(segmentosCode128('ABCD12345')).toEqual([
      { modo: 'B', texto: 'ABCD1' },
      { modo: 'C', texto: '2345' },
    ]);
    expect(segmentosCode128('12345678')).toEqual([{ modo: 'C', texto: '12345678' }]);
    expect(segmentosCode128('A12B')).toEqual([{ modo: 'B', texto: 'A12B' }]);
    expect(simbolosCode128('12345678')[0]).toBe(105);
  });

  it('recusa caracteres fora do ASCII', () => {
    expect(() => modulosCode128('ÇÃO')).toThrow();
    expect(() => modulosCode128('')).toThrow();
  });
});
