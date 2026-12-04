/**
 * Etiqueta "FRÁGIL" (duas setas para cima, barra e texto), redesenhada em
 * vetor a partir do modelo 10×15 do usuário. O desenho vive numa caixa de
 * 150 × 100 mm deitada (Y para cima) e é escalado para cada tamanho.
 */
export interface TamanhoFragil {
  id: string;
  nome: string;
  descricao: string;
  larguraMm: number;
  alturaMm: number;
  /** Etiqueta em pé (10×15): o desenho é girado e lido de baixo para cima. */
  emPe: boolean;
}

export const TAMANHOS_FRAGIL: TamanhoFragil[] = [
  { id: '100x150', nome: '10 × 15 cm', descricao: 'Para a caixa', larguraMm: 100, alturaMm: 150, emPe: true },
  { id: '80x50', nome: '80 × 50 mm', descricao: 'Produto grande', larguraMm: 80, alturaMm: 50, emPe: false },
  { id: '60x40', nome: '60 × 40 mm', descricao: 'Produto médio', larguraMm: 60, alturaMm: 40, emPe: false },
  { id: '50x25', nome: '50 × 25 mm', descricao: 'Produto pequeno', larguraMm: 50, alturaMm: 25, emPe: false },
  { id: '40x25', nome: '40 × 25 mm', descricao: 'Produto pequeno', larguraMm: 40, alturaMm: 25, emPe: false },
];

export function tamanhoFragilPorId(id: string): TamanhoFragil {
  const t = TAMANHOS_FRAGIL.find((x) => x.id === id);
  if (!t) throw new Error(`tamanho desconhecido: ${id}`);
  return t;
}
