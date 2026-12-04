import type { DadosEtiqueta, Produto } from './tipos';

export interface ItemSelecionado {
  produto: Produto;
  quantidade: number;
  /** Validade formatada só para este produto (opcional). */
  validade?: string;
}

/** Uma etiqueta por unidade, na ordem da lista (produtos juntos). */
export function expandirEtiquetas(itens: ItemSelecionado[]): DadosEtiqueta[] {
  const saida: DadosEtiqueta[] = [];
  for (const { produto, quantidade, validade } of itens) {
    const n = Math.max(0, Math.floor(quantidade));
    for (let i = 0; i < n; i++) saida.push({ codigoMl: produto.codigoMl, nome: produto.nome, sku: produto.sku, ...(validade ? { validade } : {}) });
  }
  return saida;
}
