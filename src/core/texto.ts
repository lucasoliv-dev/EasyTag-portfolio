/** Mede a largura (pt) de um texto num tamanho de fonte. */
export type Medir = (texto: string, tamanhoPt: number) => number;

/** Singular quando n é 1: plural(1, 'etiqueta') → 'etiqueta'; plural(2, 'etiqueta') → 'etiquetas'. */
export const plural = (n: number, singular: string, plurais = `${singular}s`) => (n === 1 ? singular : plurais);

/** Junta espaços e tira as pontas. */
export const normalizarEspacos = (t: string) => t.replace(/\s+/g, ' ').trim();

/**
 * Quebra por palavras em até `maxLinhas`, como o nome aparece na etiqueta.
 * Palavra maior que a linha é partida. Se sobrar texto, a última linha
 * termina em "…" e `cortado` vem true.
 */
export function quebrarLinhas(
  texto: string,
  larguraMax: number,
  tamanho: number,
  maxLinhas: number,
  medir: Medir,
): { linhas: string[]; cortado: boolean } {
  const cabe = (s: string) => medir(s, tamanho) <= larguraMax;
  const linhas: string[] = [];
  let atual = '';
  for (let p of normalizarEspacos(texto).split(' ').filter(Boolean)) {
    while (!cabe(p)) {
      let k = p.length - 1;
      while (k > 1 && !cabe(p.slice(0, k))) k--;
      if (atual) linhas.push(atual);
      atual = '';
      linhas.push(p.slice(0, k));
      p = p.slice(k);
    }
    const teste = atual ? `${atual} ${p}` : p;
    if (cabe(teste)) atual = teste;
    else {
      linhas.push(atual);
      atual = p;
    }
  }
  if (atual) linhas.push(atual);
  if (linhas.length <= maxLinhas) return { linhas, cortado: false };
  linhas.length = maxLinhas;
  let ult = linhas[maxLinhas - 1];
  while (ult && !cabe(`${ult}…`)) ult = ult.slice(0, -1).trimEnd();
  linhas[maxLinhas - 1] = `${ult}…`;
  return { linhas, cortado: true };
}
