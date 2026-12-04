/**
 * Code128 com troca automática B/C (pares de dígitos em C ocupam menos espaço).
 * A mesma segmentação alimenta o PDF (barras desenhadas) e o ZPL (^BC com
 * subconjuntos explícitos), então as duas saídas codificam igual.
 */
const PADROES = (
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 ' +
  '221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 ' +
  '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 ' +
  '212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 ' +
  '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 ' +
  '231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 ' +
  '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 ' +
  '112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 ' +
  '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 ' +
  '214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 ' +
  '114131 311141 411131 211412 211214 211232 2331112'
).split(' ');

export const PADROES_CODE128: readonly string[] = PADROES;

const START = { B: 104, C: 105 } as const;
const TROCA = { B: 100, C: 99 } as const;
const STOP = 106;

export interface Segmento {
  modo: 'B' | 'C';
  texto: string;
}

const ehDigito = (c: string) => c >= '0' && c <= '9';

function digitosAPartir(t: string, i: number): number {
  let n = 0;
  while (i + n < t.length && ehDigito(t[i + n])) n++;
  return n;
}

/** Divide o texto em trechos B e C (C só para pares de dígitos que compensam). */
export function segmentosCode128(texto: string): Segmento[] {
  if (!texto) throw new Error('código vazio');
  for (const c of texto) {
    const cc = c.charCodeAt(0);
    if (cc < 32 || cc > 126) throw new Error(`caractere "${c}" não pode ir no código de barras`);
  }
  const segs: Segmento[] = [];
  const add = (modo: 'B' | 'C', s: string) => {
    const ult = segs[segs.length - 1];
    if (ult && ult.modo === modo) ult.texto += s;
    else segs.push({ modo, texto: s });
  };
  let i = 0;
  while (i < texto.length) {
    const n = digitosAPartir(texto, i);
    const inicio = i === 0;
    const fim = i + n === texto.length;
    const compensa = n >= 6 || ((inicio || fim) && n >= 4) || (inicio && fim && n >= 2);
    if (compensa) {
      const par = n - (n % 2);
      // sobra ímpar: no começo do texto vai no fim do trecho; no meio, antes dele
      if (n % 2 === 1 && !inicio) {
        add('B', texto[i]);
        i++;
      }
      add('C', texto.slice(i, i + par));
      i += par;
      continue;
    }
    add('B', texto[i]);
    i++;
  }
  return segs;
}

/** Símbolos Code128, incluindo start, checksum e stop. */
export function simbolosCode128(texto: string): number[] {
  const segs = segmentosCode128(texto);
  const vals: number[] = [START[segs[0].modo]];
  segs.forEach((seg, k) => {
    if (k > 0) vals.push(TROCA[seg.modo]);
    if (seg.modo === 'C') {
      for (let j = 0; j < seg.texto.length; j += 2) vals.push(Number(seg.texto.slice(j, j + 2)));
    } else {
      for (const c of seg.texto) vals.push(c.charCodeAt(0) - 32);
    }
  });
  let soma = vals[0];
  for (let k = 1; k < vals.length; k++) soma += vals[k] * k;
  vals.push(soma % 103, STOP);
  return vals;
}

/** Larguras em módulos, alternando barra e espaço (começa por barra). */
export function modulosCode128(texto: string): number[] {
  return simbolosCode128(texto).flatMap((v) => PADROES[v].split('').map(Number));
}

export function totalModulos(larguras: number[]): number {
  return larguras.reduce((a, b) => a + b, 0);
}
