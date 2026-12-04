/**
 * Bitmap 1-bit → campo ZPL ^GFA com a compressão ASCII da Zebra
 * (contagens G..Y / g..z, "," = resto da linha branco, "!" = resto preto,
 * ":" = repete a linha anterior).
 */
export interface Bitmap {
  largura: number;
  altura: number;
  /** 1 = preto, linha a linha. */
  pixels: Uint8Array;
}

const HEX = '0123456789ABCDEF';

function contagem(n: number): string {
  let s = '';
  while (n >= 20) {
    const k = Math.min(20, Math.floor(n / 20)); // g=20 … z=400
    s += String.fromCharCode('g'.charCodeAt(0) + k - 1);
    n -= k * 20;
  }
  if (n > 0) s += String.fromCharCode('G'.charCodeAt(0) + n - 1); // G=1 … Y=19
  return s;
}

function comprimirLinha(hex: string): string {
  const fimBranco = hex.replace(/0+$/, '');
  const fimPreto = hex.replace(/F+$/, '');
  let corpo = hex;
  let sufixo = '';
  if (fimBranco.length < hex.length && fimBranco.length <= fimPreto.length) {
    corpo = fimBranco;
    sufixo = ',';
  } else if (fimPreto.length < hex.length) {
    corpo = fimPreto;
    sufixo = '!';
  }
  let s = '';
  for (let i = 0; i < corpo.length; ) {
    let j = i + 1;
    while (j < corpo.length && corpo[j] === corpo[i]) j++;
    const n = j - i;
    s += n > 1 ? contagem(n) + corpo[i] : corpo[i];
    i = j;
  }
  return s + sufixo;
}

export function bitmapParaGfa(b: Bitmap): string {
  const bytesLinha = Math.ceil(b.largura / 8);
  const linhas: string[] = [];
  let anterior = '';
  for (let y = 0; y < b.altura; y++) {
    let hex = '';
    for (let bx = 0; bx < bytesLinha; bx++) {
      let byte = 0;
      for (let bit = 0; bit < 8; bit++) {
        const x = bx * 8 + bit;
        if (x < b.largura && b.pixels[y * b.largura + x]) byte |= 0x80 >> bit;
      }
      hex += HEX[byte >> 4] + HEX[byte & 15];
    }
    linhas.push(hex === anterior ? ':' : comprimirLinha(hex));
    anterior = hex;
  }
  const total = bytesLinha * b.altura;
  return `^GFA,${total},${total},${bytesLinha},${linhas.join('')}`;
}

/** Um bloco ^XA…^XZ com a imagem inteira da etiqueta, repetido `copias` vezes. */
export function zplDeImagem(b: Bitmap, copias: number): string {
  return ['^XA', `^PW${b.largura}`, `^LL${b.altura}`, '^LH0,0', `^FO0,0${bitmapParaGfa(b)}^FS`, `^PQ${Math.max(1, copias)},0,1,Y`, '^XZ', ''].join('\n');
}
