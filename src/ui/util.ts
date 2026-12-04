/** Baixa um arquivo gerado no navegador. */
export function baixar(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function lerPrefs<T extends object>(chave: string, padrao: T): T {
  try {
    return { ...padrao, ...JSON.parse(localStorage.getItem(chave) ?? '{}') };
  } catch {
    return padrao;
  }
}

export function salvarPrefs(chave: string, valor: object) {
  try {
    localStorage.setItem(chave, JSON.stringify(valor));
  } catch {
    /* navegador sem armazenamento: segue sem lembrar */
  }
}

export const numeroEntre = (texto: string, min: number, max: number, padrao: number) => {
  const n = Number.parseFloat(texto.replace(',', '.'));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao;
};
