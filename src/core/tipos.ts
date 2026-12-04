/** Como o ML pede para identificar o produto no inbound. */
export type Identificacao = 'etiquetagem' | 'universal' | 'outra';

/** Um produto lido do arquivo do inbound (envio Full). */
export interface Produto {
  /** Código ML (inventory id): vai no código de barras da etiqueta. */
  codigoMl: string;
  /** Código universal (EAN/GTIN) do fabricante; vazio se não houver. */
  codigoUniversal: string;
  /** SKU do vendedor; vazio se o inbound trouxer "-" ou nada. */
  sku: string;
  nome: string;
  categoria: string;
  quantidade: number;
  identificacao: Identificacao;
}

/** O que vai impresso numa etiqueta. */
export interface DadosEtiqueta {
  codigoMl: string;
  nome: string;
  sku: string;
  /** Validade já formatada (ex.: "31/12/2027" ou "12/2027"); vazia = modelo normal do ML. */
  validade?: string;
}

/** Bobina de etiquetas: quantas lado a lado e o espaço entre elas. */
export interface Bobina {
  colunas: number;
  /** Espaço horizontal entre colunas, em mm. */
  espacoColunasMm: number;
}

export const BOBINA_PADRAO: Bobina = { colunas: 2, espacoColunasMm: 3 };

export const PT_POR_MM = 72 / 25.4;
