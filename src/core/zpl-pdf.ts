import fontkit from '@pdf-lib/fontkit';
import {
  concatTransformationMatrix,
  drawObject,
  PDFDocument,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import qrcode from 'qrcode-generator';
import { modulosCode128 } from './code128';
import { textoSeguro } from './pdf';

// a biblioteca só aceita Latin-1 por padrão; o ZPL do ML usa UTF-8 (^CI28)
qrcode.stringToBytes = (s: string) => [...new TextEncoder().encode(s)];

/**
 * ZPL (203 dpi) → PDF, desenhando cada comando como a impressora faria.
 * Suporta o que as etiquetas do ML usam: ^FO/^FT, ^LH, ^A (fonte 0), ^FB,
 * ^FH, ^FR/^LR (texto branco sobre preto), ^GB, ^GFA, ^BC, ^BQ, ^BY, ^PW/^LL, ^PQ.
 * O que não é desenhado (rotação, outros códigos de barras, imagens Z64…)
 * volta em `avisos`, para a pessoa conferir em vez de perder algo em silêncio.
 * A fonte 0 da Zebra é dela: o texto sai em Figtree negrito, mais estreita, no mesmo lugar e tamanho.
 */
const PT = 72 / 203.2; // 1 dot em pt (8 dots/mm)
const PRETO = rgb(0, 0, 0);
const BRANCO = rgb(1, 1, 1);
/** Figtree é mais larga que a fonte 0 (condensada) da Zebra. */
const ESTREITA = 0.85;
/** Linha de base da fonte 0: ~76% da altura da célula. */
const BASE = 0.76;
/** Tamanhos de etiqueta comuns (dots) para quando o ZPL não traz ^PW/^LL. */
const PADROES = [
  [320, 200],
  [400, 200],
  [480, 320],
  [640, 400],
  [800, 800],
  [800, 1200],
];

export interface ZplPdf {
  bytes: Uint8Array;
  etiquetas: number;
  /** Partes do ZPL que o EasyTag não desenhou (vazio = desenhou tudo). */
  avisos: string[];
}

/** Comandos que não mudam o desenho (configuração da impressora, comentários). */
const SEM_DESENHO = new Set(['FX', 'CI', 'MC', 'MM', 'MN', 'MT', 'MD', 'PR', 'JM', 'PM', 'SZ', 'JU', 'LT', 'LS']);

type Op =
  | { t: 'ret'; x: number; y: number; w: number; h: number; branco: boolean }
  | { t: 'txt'; x: number; base: number; texto: string; tam: number; sx: number; branco: boolean }
  | { t: 'img'; x: number; y: number; bytesLinha: number; linhas: number; dados: Uint8Array };

interface Etiqueta {
  ops: Op[];
  largura: number; // ^PW (0 = não veio)
  altura: number; // ^LL
  copias: number;
}

const num = (s: string | undefined, padrao: number) => {
  const n = Number.parseFloat(s ?? '');
  return Number.isFinite(n) ? n : padrao;
};

/** ^FH: _XX = byte em hexadecimal (UTF-8 com ^CI28). */
function decodificarFh(t: string, ind: string): string {
  const e = ind.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return t.replace(new RegExp(`(?:${e}[0-9A-Fa-f]{2})+`, 'g'), (s) => {
    const bytes = s.split(ind).slice(1).map((h) => Number.parseInt(h, 16));
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
    } catch {
      return String.fromCharCode(...bytes);
    }
  });
}

/** ^GFA em hexadecimal com a compressão ASCII da Zebra → bytes por linha. */
export function decodificarGfa(dados: string, total: number, bytesLinha: number): Uint8Array {
  if (/^:(Z64|B64):/.test(dados)) throw new Error('imagem compactada (Z64) no ZPL ainda não é suportada');
  const hexLinha = bytesLinha * 2;
  const linhas: string[] = [];
  let atual = '';
  let rep = 0;
  const fecha = () => {
    linhas.push(atual.slice(0, hexLinha).padEnd(hexLinha, '0'));
    atual = atual.slice(hexLinha);
  };
  for (const c of dados.replace(/\s/g, '')) {
    if (c >= 'G' && c <= 'Y') rep += c.charCodeAt(0) - 70;
    else if (c >= 'g' && c <= 'z') rep += (c.charCodeAt(0) - 102) * 20;
    else if (/[0-9A-Fa-f]/.test(c)) {
      atual += c.repeat(rep || 1);
      rep = 0;
      while (atual.length >= hexLinha) fecha();
    } else if (c === ',') {
      atual = atual.padEnd(hexLinha, '0');
      fecha();
    } else if (c === '!') {
      atual = atual.padEnd(hexLinha, 'F');
      fecha();
    } else if (c === ':') {
      linhas.push(linhas.at(-1) ?? '0'.repeat(hexLinha));
    }
  }
  if (atual) fecha();
  const n = Math.ceil(total / bytesLinha);
  const out = new Uint8Array(n * bytesLinha);
  for (let y = 0; y < n && y < linhas.length; y++)
    for (let b = 0; b < bytesLinha; b++) out[y * bytesLinha + b] = Number.parseInt(linhas[y].slice(b * 2, b * 2 + 2), 16);
  return out;
}

/** Quebra por palavras em até `max` linhas; o que sobrar vai junto na última. */
function quebrar(texto: string, largura: number, medir: (t: string) => number, max: number): string[] {
  const linhas: string[] = [];
  for (const parte of texto.split('\\&')) {
    let linha = '';
    for (const p of parte.split(' ')) {
      const tenta = linha ? `${linha} ${p}` : p;
      if (linha && medir(tenta) > largura) {
        linhas.push(linha);
        linha = p;
      } else linha = tenta;
    }
    linhas.push(linha);
  }
  if (linhas.length > max) linhas.splice(max - 1, linhas.length, linhas.slice(max - 1).join(' '));
  return linhas;
}

function interpretar(zpl: string, fonte: PDFFont): { etiquetas: Etiqueta[]; avisos: Set<string> } {
  const etiquetas: Etiqueta[] = [];
  const avisos = new Set<string>();
  /** ^LRY: todos os campos invertem (preto vira branco sobre preto). */
  let lr = false;
  const girado = (o: string | undefined) => {
    const c = (o ?? '').trim().toUpperCase();
    if (c && c !== 'N') avisos.add('texto ou código girado');
  };
  let e: Etiqueta | null = null;
  let lh = [0, 0];
  let fonteAtual = { h: 30, w: 30 };
  let padraoFonte = { h: 30, w: 30 };
  let by = { w: 2, h: 10 };
  let pos = [0, 0];
  let ft = false;
  let fb: { w: number; linhas: number; esp: number; alin: string } | null = null;
  let fh: string | null = null;
  let fr = false;
  let campo: { t: 'bc'; h: number; legenda: boolean } | { t: 'qr'; mag: number } | null = null;
  const pretos: { x: number; y: number; w: number; h: number }[] = [];

  const sobrePreto = (x: number, y: number) => pretos.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  const ret = (x: number, y: number, w: number, h: number, branco = false) => e!.ops.push({ t: 'ret', x, y, w, h, branco });
  const medir = (t: string, h: number, w: number) => fonte.widthOfTextAtSize(t, h) * (w / h) * ESTREITA;

  const texto = (dado: string) => {
    const { h, w } = fonteAtual;
    const sx = (w / h) * ESTREITA;
    const t = textoSeguro(fonte, dado);
    const [x, y] = pos;
    const linhas = fb ? quebrar(t, fb.w, (s) => medir(s, h, w), Math.max(1, fb.linhas)) : [t];
    linhas.forEach((l, i) => {
      const larg = medir(l, h, w);
      const caixa = fb?.w ?? larg;
      const aperto = larg > caixa && caixa > 0 ? caixa / larg : 1;
      const dx = fb?.alin === 'C' ? (caixa - larg * aperto) / 2 : fb?.alin === 'R' ? caixa - larg * aperto : 0;
      const topo = y + i * (h + (fb?.esp ?? 0));
      const base = ft ? y + i * (h + (fb?.esp ?? 0)) : topo + h * BASE;
      e!.ops.push({ t: 'txt', x: x + dx, base, texto: l, tam: h, sx: sx * aperto, branco: fr && sobrePreto(x + dx + 1, base - h * 0.3) });
    });
  };

  const barras = (dado: string, c: { h: number; legenda: boolean }) => {
    const mods = modulosCode128(dado.replace(/^>[0-9:;<=>]/, ''));
    const [x0, y] = pos;
    const topo = ft ? y - c.h : y;
    let x = x0;
    mods.forEach((n, i) => {
      if (i % 2 === 0) ret(x, topo, n * by.w, c.h);
      x += n * by.w;
    });
    if (c.legenda) {
      const h = Math.max(18, by.w * 10);
      const larg = medir(dado, h, h);
      e!.ops.push({ t: 'txt', x: x0 + (x - x0 - larg) / 2, base: topo + c.h + h, texto: textoSeguro(fonte, dado), tam: h, sx: ESTREITA, branco: false });
    }
  };

  const qr = (dado: string, mag: number) => {
    // ^FD do ^BQ: nível de correção, modo e vírgula antes dos dados (ex.: "LA,texto")
    const m = /^([HQML])?([AM])?,(.*)$/s.exec(dado);
    const nivel = (m?.[1] ?? 'M') as 'L' | 'M' | 'Q' | 'H';
    const q = qrcode(0, nivel);
    q.addData(m ? m[3] : dado, 'Byte');
    q.make();
    const n = q.getModuleCount();
    const [x, y] = pos;
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; ) {
        if (!q.isDark(r, c)) {
          c++;
          continue;
        }
        let k = c;
        while (k < n && q.isDark(r, k)) k++;
        ret(x + c * mag, y + r * mag, (k - c) * mag, mag);
        c = k;
      }
  };

  for (const bruto of zpl.split('^').slice(1)) {
    const cmd = bruto[0] === 'A' && bruto[1] !== '@' ? 'A' : bruto.slice(0, 2).toUpperCase();
    const resto = bruto.slice(cmd.length);
    const args = resto.trim().split(',');
    if (cmd === 'XA') {
      e = { ops: [], largura: 0, altura: 0, copias: 1 };
      lh = [0, 0];
      pretos.length = 0;
      continue;
    }
    if (!e) continue;
    switch (cmd) {
      case 'XZ':
        etiquetas.push(e);
        e = null;
        break;
      case 'LH':
        lh = [num(args[0], 0), num(args[1], 0)];
        break;
      case 'FO':
      case 'FT':
        pos = [num(args[0], 0) + lh[0], num(args[1], 0) + lh[1]];
        ft = cmd === 'FT';
        break;
      case 'A': {
        // ^A0N,h,w: fonte, orientação, altura, largura
        const [ori, h, w] = resto.slice(1).trim().split(',');
        girado(ori);
        const altura = num(h, fonteAtual.h);
        fonteAtual = { h: altura, w: num(w, altura) };
        break;
      }
      case 'CF': {
        const altura = num(args[1], padraoFonte.h);
        padraoFonte = { h: altura, w: num(args[2], altura) };
        fonteAtual = padraoFonte;
        break;
      }
      case 'FB':
        fb = { w: num(args[0], 0), linhas: num(args[1], 1), esp: num(args[2], 0), alin: (args[3] ?? 'L').trim().toUpperCase() };
        break;
      case 'FH':
        fh = resto.trim()[0] ?? '_';
        break;
      case 'FR':
        fr = true;
        break;
      case 'LR':
        lr = args[0].trim().toUpperCase() === 'Y';
        fr = lr;
        break;
      case 'FW':
        girado(args[0]);
        break;
      case 'PO':
        if (args[0].trim().toUpperCase() === 'I') avisos.add('etiqueta de cabeça para baixo (^POI)');
        break;
      case 'BY':
        by = { w: num(args[0], by.w), h: num(args[2], by.h) };
        break;
      case 'BC':
        girado(args[0]);
        campo = { t: 'bc', h: num(args[1], by.h), legenda: (args[2] ?? 'Y').trim().toUpperCase() !== 'N' };
        break;
      case 'BQ':
        girado(args[0]);
        campo = { t: 'qr', mag: num(args[2], 2) };
        break;
      case 'GB': {
        const t = num(args[2], 1);
        const w = Math.max(num(args[0], t), t);
        const h = Math.max(num(args[1], t), t);
        const branco = (args[3] ?? 'B').trim().toUpperCase() === 'W';
        const [x, y] = pos;
        if (2 * t >= Math.min(w, h)) {
          // caixa invertida sobre preto vira branca
          const inverte = fr && sobrePreto(x + w / 2, y + h / 2);
          ret(x, y, w, h, branco || inverte);
          if (!branco && !inverte) pretos.push({ x, y, w, h });
        } else {
          ret(x, y, w, t, branco);
          ret(x, y + h - t, w, t, branco);
          ret(x, y, t, h, branco);
          ret(x + w - t, y, t, h, branco);
        }
        break;
      }
      case 'GF': {
        // ^GFA,total,total,bytes por linha,dados
        const [tipo, , total, bl, ...dados] = resto.split(',');
        if (tipo.trim().toUpperCase() !== 'A') {
          avisos.add('imagem binária (^GFB)');
          break;
        }
        const bytesLinha = num(bl, 1);
        let img: Uint8Array;
        try {
          img = decodificarGfa(dados.join(','), num(total, 0), bytesLinha);
        } catch {
          avisos.add('imagem compactada (Z64)');
          break;
        }
        e.ops.push({ t: 'img', x: pos[0], y: pos[1], bytesLinha, linhas: img.length / bytesLinha, dados: img });
        break;
      }
      case 'FD': {
        let dado = resto.replace(/[\r\n]+$/, '');
        if (fh) dado = decodificarFh(dado, fh);
        if (campo?.t === 'bc') barras(dado, campo);
        else if (campo?.t === 'qr') qr(dado, campo.mag);
        else texto(dado.replace(/[\r\n]+/g, ''));
        break;
      }
      case 'FS':
        fb = null;
        fh = null;
        fr = lr;
        campo = null;
        fonteAtual = padraoFonte;
        break;
      case 'PW':
        e.largura = num(args[0], 0);
        break;
      case 'LL':
        e.altura = num(args[0], 0);
        break;
      case 'PQ':
        e.copias = Math.min(9999, Math.max(1, num(args[0], 1)));
        break;
      default:
        if (!cmd.trim() || SEM_DESENHO.has(cmd)) break;
        avisos.add(cmd.startsWith('B') ? `código de barras ^${cmd}` : `comando ^${cmd}`);
    }
  }
  return { etiquetas, avisos };
}

/** Tamanho da etiqueta: ^PW/^LL ou o padrão comum que contém o desenho. */
function tamanho(e: Etiqueta, fonte: PDFFont): [number, number] {
  let w = 0, h = 0;
  for (const o of e.ops) {
    if (o.t === 'ret') [w, h] = [Math.max(w, o.x + o.w), Math.max(h, o.y + o.h)];
    else if (o.t === 'img') [w, h] = [Math.max(w, o.x + o.bytesLinha * 8), Math.max(h, o.y + o.linhas)];
    else [w, h] = [Math.max(w, o.x + fonte.widthOfTextAtSize(o.texto, o.tam) * o.sx), Math.max(h, o.base + o.tam * 0.25)];
  }
  if (e.largura && e.altura) return [e.largura, e.altura];
  // 2% de folga: o ML desenha linhas de 800 dots com ^LH5 numa etiqueta de 800
  const p = PADROES.find(([pw, ph]) => (e.largura || w) <= pw * 1.02 && (e.altura || h) <= ph * 1.02);
  return [e.largura || p?.[0] || Math.ceil(w), e.altura || p?.[1] || Math.ceil(h)];
}

function desenhar(doc: PDFDocument, pg: PDFPage, e: Etiqueta, fonte: PDFFont, alturaDots: number) {
  const Y = (y: number) => (alturaDots - y) * PT;
  for (const o of e.ops) {
    if (o.t === 'ret') {
      pg.drawRectangle({ x: o.x * PT, y: Y(o.y + o.h), width: o.w * PT, height: o.h * PT, color: o.branco ? BRANCO : PRETO });
    } else if (o.t === 'txt') {
      if (!o.texto) continue;
      pg.pushOperators(pushGraphicsState(), concatTransformationMatrix(o.sx, 0, 0, 1, o.x * PT, Y(o.base)));
      pg.drawText(o.texto, { x: 0, y: 0, size: o.tam * PT, font: fonte, color: o.branco ? BRANCO : PRETO });
      pg.pushOperators(popGraphicsState());
    } else {
      // imagem 1-bit como máscara: bit 1 = preto (Decode [1 0])
      const ref = doc.context.register(
        doc.context.flateStream(o.dados, {
          Type: 'XObject',
          Subtype: 'Image',
          Width: o.bytesLinha * 8,
          Height: o.linhas,
          ImageMask: true,
          Decode: [1, 0],
        }),
      );
      const nome = pg.node.newXObject('Img', ref);
      const w = o.bytesLinha * 8 * PT, h = o.linhas * PT;
      pg.pushOperators(pushGraphicsState(), concatTransformationMatrix(w, 0, 0, h, o.x * PT, Y(o.y) - h), drawObject(nome), popGraphicsState());
    }
  }
}

export async function zplParaPdf(zpl: string, fonteNegrito: Uint8Array): Promise<ZplPdf> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setProducer('EasyTag');
  doc.setCreator('EasyTag');
  const fonte = await doc.embedFont(fonteNegrito, { subset: true });
  const lido = interpretar(zpl, fonte);
  const etiquetas = lido.etiquetas.filter((e) => e.ops.length);
  if (!etiquetas.length) throw new Error('não achei etiquetas nesse ZPL');
  let total = 0;
  for (const e of etiquetas) {
    const [w, h] = tamanho(e, fonte);
    for (let c = 0; c < e.copias; c++) {
      desenhar(doc, doc.addPage([w * PT, h * PT]), e, fonte, h);
      total++;
    }
  }
  return { bytes: await doc.save(), etiquetas: total, avisos: [...lido.avisos] };
}
