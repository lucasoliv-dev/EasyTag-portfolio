import type { CamposZpl, ModeloEtiqueta } from './modelos';
import { linhaSku } from './modelos';
import { normalizarEspacos } from './texto';
import type { Bobina, DadosEtiqueta } from './tipos';

const DOTS_POR_MM_203 = 8;

/** Escapa para ^FH: _ ^ ~ viram hexadecimal (o ML não escapa e quebra SKUs com _). */
export function escaparZpl(texto: string): string {
  return normalizarEspacos(texto).replace(/[_^~]/g, (c) => `_${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * ZPL 203 dpi no mesmo desenho do ML. Uma coluna: um bloco por produto com
 * ^PQ (quantidade). Várias colunas: um bloco por linha da bobina.
 */
export function gerarZpl(etiquetas: DadosEtiqueta[], modelo: ModeloEtiqueta, bobina: Bobina): string {
  if (!etiquetas.length) throw new Error('nenhuma etiqueta para gerar');
  const campos = (d: DadosEtiqueta): CamposZpl => {
    const validade = d.validade ? `Validade: ${d.validade}` : '';
    // com validade o nome cabe em 1 linha: corta antes de escapar (a impressora não mede)
    const nome = validade ? cortarParaZpl(d.nome, modelo.zplNome.largura, modelo.zplNome.fonteL) : d.nome;
    return { codigo: escaparZpl(d.codigoMl), nome: escaparZpl(nome), sku: escaparZpl(linhaSku(d.sku)), validade: escaparZpl(validade) };
  };
  const blocos: string[] = [];
  const colunas = Math.max(1, Math.floor(bobina.colunas));

  if (colunas === 1) {
    // agrupa repetições seguidas do mesmo produto num ^PQ
    for (let i = 0; i < etiquetas.length; ) {
      let n = 1;
      while (i + n < etiquetas.length && mesmo(etiquetas[i + n], etiquetas[i])) n++;
      blocos.push(['^XA', '^CI28', '^LH0,0', ...modelo.zpl(campos(etiquetas[i]), 0), `^PQ${n},0,1,Y^XZ`].join('\n'));
      i += n;
    }
  } else {
    const passo = Math.round((modelo.larguraMm + bobina.espacoColunasMm) * DOTS_POR_MM_203);
    const larguraTotal = Math.round(
      (colunas * modelo.larguraMm + (colunas - 1) * bobina.espacoColunasMm) * DOTS_POR_MM_203,
    );
    for (let i = 0; i < etiquetas.length; i += colunas) {
      const linha = etiquetas.slice(i, i + colunas);
      const cmds = linha.flatMap((d, c) => modelo.zpl(campos(d), c * passo));
      blocos.push(['^XA', '^CI28', `^PW${larguraTotal}`, '^LH0,0', ...cmds, '^PQ1,0,1,Y^XZ'].join('\n'));
    }
  }
  return blocos.join('\n') + '\n';
}

const mesmo = (a: DadosEtiqueta, b: DadosEtiqueta) =>
  a.codigoMl === b.codigoMl && a.nome === b.nome && a.sku === b.sku && (a.validade ?? '') === (b.validade ?? '');

/**
 * Corta o texto para 1 linha do bloco ^FB. A fonte 0 da Zebra é condensada:
 * ~0,55 × largura da fonte por caractere é uma estimativa folgada.
 */
export function cortarParaZpl(texto: string, larguraDots: number, fonteL: number): string {
  const t = normalizarEspacos(texto);
  const max = Math.floor(larguraDots / (0.55 * fonteL));
  if (t.length <= max) return t;
  return `${t.slice(0, max - 3).trimEnd()}...`;
}
