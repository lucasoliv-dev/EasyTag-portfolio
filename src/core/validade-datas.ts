/** Datas de validade, sem pdf-lib (fica no pacote inicial da página). */
export type FormatoData = 'dia' | 'mes';

const RE_ISO = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/;

/** "2027-12-31" → "31/12/2027" (dia) ou "12/2027" (mês). Aceita também "2027-12". */
export function formatarValidade(iso: string, formato: FormatoData): string {
  const m = RE_ISO.exec(iso.trim());
  if (!m) return '';
  const [, ano, mes, dia] = m;
  return formato === 'dia' && dia ? `${dia}/${mes}/${ano}` : `${mes}/${ano}`;
}

/** Dias da data de hoje até a validade (mês/ano conta até o último dia do mês). */
export function diasAteValidade(iso: string, hoje = new Date()): number | null {
  const m = RE_ISO.exec(iso.trim());
  if (!m) return null;
  const ano = Number(m[1]);
  const mes = Number(m[2]) - 1;
  const fim = m[3] ? new Date(ano, mes, Number(m[3])) : new Date(ano, mes + 1, 0);
  const base = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  return Math.round((fim.getTime() - base.getTime()) / 86_400_000);
}

/** O inbound do Full pede validade pelo menos 90 dias depois do envio. */
export const DIAS_MINIMOS_FULL = 90;

/** Alerta para validade vencida ou curta para o Full; vazio quando está tudo certo. */
export function avisoValidade(iso: string, formato: FormatoData, hoje = new Date()): string {
  // impressa como mês/ano, a validade vale até o fim do mês
  const dias = diasAteValidade(formato === 'mes' ? iso.trim().slice(0, 7) : iso, hoje);
  if (dias === null) return '';
  if (dias < 0) return 'Essa data já passou.';
  if (dias < DIAS_MINIMOS_FULL) {
    return `Faltam ${dias} dia${dias === 1 ? '' : 's'} para essa validade. O Full pede pelo menos ${DIAS_MINIMOS_FULL} dias depois da data do envio.`;
  }
  return '';
}
