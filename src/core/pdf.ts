import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { modulosCode128, totalModulos } from './code128';
import type { ModeloEtiqueta } from './modelos';
import { linhaSku } from './modelos';
import { normalizarEspacos, quebrarLinhas } from './texto';
import { PT_POR_MM, type Bobina, type DadosEtiqueta } from './tipos';

export interface Fontes {
  regular: Uint8Array;
  negrito: Uint8Array;
}

export interface ResultadoPdf {
  bytes: Uint8Array;
  paginas: number;
  /** Códigos ML cujo nome não coube inteiro (terminou em "…"). */
  nomesCortados: string[];
}

const PRETO = rgb(0, 0, 0);

/** Tira o que a fonte não tem (troca por letra sem acento quando der). */
export function textoSeguro(fonte: PDFFont, texto: string): string {
  const tem = new Set(fonte.getCharacterSet());
  let s = '';
  for (const ch of normalizarEspacos(texto)) {
    if (tem.has(ch.codePointAt(0)!)) s += ch;
    else for (const c of ch.normalize('NFD')) if (tem.has(c.codePointAt(0)!)) s += c;
  }
  return s;
}

function desenharEtiqueta(
  pg: PDFPage,
  x: number,
  topo: number,
  m: ModeloEtiqueta,
  d: DadosEtiqueta,
  f: { regular: PDFFont; negrito: PDFFont },
): boolean {
  const g = m.pdf;
  const H = pg.getHeight();
  const y = (yTopo: number) => H - topo - yTopo; // pdf-lib: origem embaixo

  const mods = modulosCode128(d.codigoMl);
  const mw = g.barras.largura / totalModulos(mods);
  let cx = x + g.barras.x;
  mods.forEach((n, i) => {
    if (i % 2 === 0) pg.drawRectangle({ x: cx, y: y(g.barras.y + g.barras.altura), width: n * mw, height: g.barras.altura, color: PRETO });
    cx += n * mw;
  });

  const cod = textoSeguro(f.negrito, d.codigoMl);
  const wc = f.negrito.widthOfTextAtSize(cod, g.codigo.tamanho);
  pg.drawText(cod, { x: x + (g.largura - wc) / 2, y: y(g.codigo.base), size: g.codigo.tamanho, font: f.negrito, color: PRETO });

  const larguraTexto = g.largura - 2 * g.texto.x;
  const medir = (t: string, s: number) => f.regular.widthOfTextAtSize(t, s);
  // Com validade, o nome fica em 1 linha e a 2ª linha vira "Validade: …" (em negrito).
  const validade = d.validade ? textoSeguro(f.negrito, `Validade: ${d.validade}`) : '';
  const { linhas, cortado } = quebrarLinhas(textoSeguro(f.regular, d.nome), larguraTexto, g.texto.tamanho, validade ? 1 : 2, medir);
  linhas.forEach((l, i) => pg.drawText(l, { x: x + g.texto.x, y: y(g.texto.bases[i]), size: g.texto.tamanho, font: f.regular, color: PRETO }));
  if (validade) pg.drawText(validade, { x: x + g.texto.x, y: y(g.texto.bases[1]), size: g.texto.tamanho, font: f.negrito, color: PRETO });

  const sku = textoSeguro(f.regular, linhaSku(d.sku));
  if (sku) {
    // SKU longo: diminui a fonte até 70%; se ainda não couber, corta no fim com "…"
    let tam = g.texto.tamanho;
    while (tam > g.texto.tamanho * 0.7 && medir(sku, tam) > larguraTexto) tam -= 0.1;
    let s = sku;
    if (medir(s, tam) > larguraTexto) {
      while (s.length > 1 && medir(`${s}…`, tam) > larguraTexto) s = s.slice(0, -1);
      s = `${s}…`;
    }
    pg.drawText(s, { x: x + g.texto.x, y: y(g.texto.baseSku), size: tam, font: f.regular, color: PRETO });
  }
  return cortado;
}

export async function gerarPdf(
  etiquetas: DadosEtiqueta[],
  modelo: ModeloEtiqueta,
  bobina: Bobina,
  fontes: Fontes,
): Promise<ResultadoPdf> {
  if (!etiquetas.length) throw new Error('nenhuma etiqueta para gerar');
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(`Etiquetas ${modelo.nome}`);
  doc.setProducer('EasyTag');
  doc.setCreator('EasyTag');
  const f = {
    regular: await doc.embedFont(fontes.regular, { subset: true }),
    negrito: await doc.embedFont(fontes.negrito, { subset: true }),
  };
  const cortados = new Set<string>();
  let paginas = 0;

  // Cada página é uma "linha" da bobina, no tamanho nominal.
  const { colunas, espacoColunasMm } = bobina;
  const w = modelo.larguraMm * PT_POR_MM;
  const h = modelo.alturaMm * PT_POR_MM;
  const gap = espacoColunasMm * PT_POR_MM;
  const larguraPagina = colunas * w + (colunas - 1) * gap;
  // o desenho do ML é 0,2 mm maior que o nominal: centraliza na etiqueta
  const ajusteX = (w - modelo.pdf.largura) / 2;
  const ajusteY = (h - modelo.pdf.altura) / 2;
  let pg!: PDFPage;
  etiquetas.forEach((d, i) => {
    const c = i % colunas;
    if (c === 0) {
      pg = doc.addPage([larguraPagina, h]);
      paginas++;
    }
    if (desenharEtiqueta(pg, c * (w + gap) + ajusteX, ajusteY, modelo, d, f)) cortados.add(d.codigoMl);
  });
  return { bytes: await doc.save(), paginas, nomesCortados: [...cortados] };
}
