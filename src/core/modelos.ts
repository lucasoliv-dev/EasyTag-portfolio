/**
 * Modelos de etiqueta de produto do Mercado Livre (Full).
 *
 * Geometria do PDF medida nos PDFs que o próprio ML gera (pt, a partir do
 * canto superior esquerdo da etiqueta). ZPL copiado dos arquivos .txt do ML
 * (203 dpi), trocando só os dados.
 */
export interface GeometriaPdf {
  /** Tamanho da etiqueta no PDF do ML (pt). */
  largura: number;
  altura: number;
  barras: { x: number; y: number; largura: number; altura: number };
  /** Código ML em negrito, centralizado. */
  codigo: { tamanho: number; base: number };
  /** Nome (até 2 linhas) e a linha do SKU. */
  texto: { tamanho: number; x: number; bases: [number, number]; baseSku: number };
}

export interface ModeloEtiqueta {
  id: string;
  nome: string;
  larguraMm: number;
  alturaMm: number;
  pdf: GeometriaPdf;
  /** Comandos ZPL (203 dpi) de uma etiqueta, sem ^XA/^XZ; dx desloca em dots. */
  zpl: (d: CamposZpl, dx: number) => string[];
  /** Bloco do nome no ZPL (dots) e largura da fonte, para cortar o nome em 1 linha. */
  zplNome: { largura: number; fonteL: number };
}

const fo = (x: number, dx: number) => x + dx;

/** Campos já escapados para ^FH. validade vazia = modelo normal do ML. */
export interface CamposZpl {
  codigo: string;
  nome: string;
  sku: string;
  validade: string;
}

/** Linha de validade em negrito (impressa duas vezes, 1 dot ao lado, como o ML faz no código). */
const linhaValidade = (x: number, y: number, fonte: string, v: string, dx: number) =>
  v ? [`^FO${fo(x, dx)},${y}${fonte}^FH^FD${v}^FS`, `^FO${fo(x + 1, dx)},${y}${fonte}^FH^FD${v}^FS`] : [];

export const MODELOS: ModeloEtiqueta[] = [
  {
    id: '40x25',
    nome: '40 × 25 mm',
    larguraMm: 40,
    alturaMm: 25,
    pdf: {
      largura: 113.95,
      altura: 71.01,
      barras: { x: 14.46, y: 4.54, largura: 85.04, altura: 25.51 },
      codigo: { tamanho: 7, base: 37.91 },
      texto: { tamanho: 5.4, x: 5.95, bases: [44.34, 50.3], baseSku: 56.25 },
    },
    zpl: (d, dx) => [
      `^FO${fo(25, dx)},15^BY2,,0^BCN,55,N,N^FD${d.codigo}^FS`,
      `^FT${fo(110, dx)},98^A0N,22,22^FH^FD${d.codigo}^FS`,
      `^FT${fo(109, dx)},98^A0N,22,22^FH^FD${d.codigo}^FS`,
      `^FO${fo(22, dx)},115^A0N,18,18^FB300,${d.validade ? 1 : 2},0,L^FH^FD${d.nome}^FS`,
      ...linhaValidade(22, 134, '^A0N,18,18', d.validade, dx),
      `^FO${fo(22, dx)},175^A0N,18,18^FH^FD${d.sku}^FS`,
    ],
    zplNome: { largura: 300, fonteL: 18 },
  },
  {
    id: '50x25',
    nome: '50 × 25 mm',
    larguraMm: 50,
    alturaMm: 25,
    pdf: {
      largura: 142.3,
      altura: 71.01,
      barras: { x: 14.45, y: 4.53, largura: 113.39, altura: 25.51 },
      codigo: { tamanho: 7, base: 37.9 },
      texto: { tamanho: 6, x: 5.95, bases: [44.66, 50.9], baseSku: 56.57 },
    },
    zpl: (d, dx) => [
      `^FO${fo(65, dx)},18^BY2^BCN,54,N,N^FD${d.codigo}^FS`,
      `^FT${fo(150, dx)},98^A0N,22,22^FH^FD${d.codigo}^FS`,
      `^FT${fo(149, dx)},98^A0N,22,22^FH^FD${d.codigo}^FS`,
      `^FO${fo(22, dx)},115^A0N,18,18^FB370,${d.validade ? 1 : 2},0,L^FH^FD${d.nome}^FS`,
      ...linhaValidade(22, 134, '^A0N,18,18', d.validade, dx),
      `^FO${fo(22, dx)},170^A0N,18,18^FH^FD${d.sku}^FS`,
    ],
    zplNome: { largura: 370, fonteL: 18 },
  },
  {
    id: '60x40',
    nome: '60 × 40 mm',
    larguraMm: 60,
    alturaMm: 40,
    pdf: {
      largura: 170.65,
      altura: 113.44,
      barras: { x: 28.63, y: 8.78, largura: 113.39, altura: 32.4 },
      codigo: { tamanho: 12, base: 52.22 },
      texto: { tamanho: 9, x: 8.79, bases: [69.69, 78.2], baseSku: 89.54 },
    },
    zpl: (d, dx) => [
      `^FO${fo(40, dx)},40^BY3,,0^BCN,80,N,N^FD${d.codigo}^FS`,
      `^FT${fo(159, dx)},160^A0N,30,35^FH^FD${d.codigo}^FS`,
      `^FT${fo(160, dx)},160^A0N,30,35^FH^FD${d.codigo}^FS`,
      `^FO${fo(40, dx)},185^A0N,25,25^FB410,${d.validade ? 1 : 2},2,L^FH^FD${d.nome}^FS`,
      ...linhaValidade(40, 213, '^A0N,25,25', d.validade, dx),
      `^FO${fo(40, dx)},268^A0N,25,25^FH^FD${d.sku}^FS`,
    ],
    zplNome: { largura: 410, fonteL: 25 },
  },
  {
    id: '80x50',
    nome: '80 × 50 mm',
    larguraMm: 80,
    alturaMm: 50,
    pdf: {
      largura: 228.27,
      altura: 143.23,
      barras: { x: 31.93, y: 9.25, largura: 170.08, altura: 56.69 },
      codigo: { tamanho: 14, base: 78.82 },
      texto: { tamanho: 11.5, x: 12.09, bases: [96.45, 107.79], baseSku: 121.96 },
    },
    zpl: (d, dx) => [
      `^FO${fo(120, dx)},50^BY3,,0^BCN,80,N,N^FD${d.codigo}^FS`,
      `^FT${fo(245, dx)},170^A0N,30,35^FH^FD${d.codigo}^FS`,
      `^FT${fo(244, dx)},170^A0N,30,35^FH^FD${d.codigo}^FS`,
      `^FO${fo(43, dx)},212^A0N,32,32^FB540,${d.validade ? 1 : 2},2,L^FH^FD${d.nome}^FS`,
      ...linhaValidade(43, 248, '^A0N,32,32', d.validade, dx),
      `^FO${fo(43, dx)},322^A0N,32,32^FH^FD${d.sku}^FS`,
    ],
    zplNome: { largura: 540, fonteL: 32 },
  },
];

export function modeloPorId(id: string): ModeloEtiqueta {
  const m = MODELOS.find((x) => x.id === id);
  if (!m) throw new Error(`modelo desconhecido: ${id}`);
  return m;
}

/** Linha do SKU como o ML imprime; vazia quando o produto não tem SKU. */
export const linhaSku = (sku: string) => (sku ? `SKU: ${sku}` : '');
