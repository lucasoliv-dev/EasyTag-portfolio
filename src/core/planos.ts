/** Planos da assinatura (mesmos valores do BipProva). */

export type PlanoId = 'mensal' | 'trimestral' | 'semestral' | 'anual';

export interface Plano {
  id: PlanoId;
  nome: string;
  /** Valor cobrado a cada ciclo, em centavos. */
  valorCentavos: number;
  /** Duração do ciclo em meses. */
  meses: number;
}

export const PLANOS: readonly Plano[] = [
  { id: 'mensal', nome: 'Mensal', valorCentavos: 2990, meses: 1 },
  { id: 'trimestral', nome: 'Trimestral', valorCentavos: 8070, meses: 3 },
  { id: 'semestral', nome: 'Semestral', valorCentavos: 14940, meses: 6 },
  { id: 'anual', nome: 'Anual', valorCentavos: 23880, meses: 12 },
];

export const planoPorId = (id: unknown): Plano | undefined => PLANOS.find((p) => p.id === id);

export const reais = (centavos: number) =>
  (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/ /g, ' ');

/** Ex.: "R$ 26,90/mês". */
export const precoPorMes = (p: Plano) => `${reais(Math.round(p.valorCentavos / p.meses))}/mês`;

/** Ex.: "cobrado todo mês" ou "R$ 80,70 a cada 3 meses". */
export const cobranca = (p: Plano) => (p.meses === 1 ? 'cobrado todo mês' : `${reais(p.valorCentavos)} a cada ${p.meses} meses`);
