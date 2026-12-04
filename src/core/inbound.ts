import { normalizarEspacos } from './texto';
import type { Identificacao, Produto } from './tipos';

/** Pedaço de texto de uma página do PDF (y = linha de base medida do topo). */
export interface ItemTexto {
  pagina: number;
  x: number;
  y: number;
  texto: string;
}

export interface Inbound {
  /** Número do frete/envio, ex. "11112222". */
  envio: string;
  produtos: Produto[];
  /** Totais impressos no cabeçalho, para conferir a leitura. */
  totalProdutos: number | null;
  totalUnidades: number | null;
  avisos: string[];
}

/** Espaço entre linhas do mesmo parágrafo é ~8,6 pt; entre blocos, 11 pt ou mais. */
const QUEBRA_DE_BLOCO = 10;
const TOLERANCIA_LINHA = 4;

interface Colunas {
  produto: number;
  unidades: number;
  identificacao: number;
  instrucoes: number;
  cabecalhoY: number;
}

const semAcento = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();

function acharColunas(itens: ItemTexto[]): Colunas | null {
  const h = (re: RegExp) => itens.find((i) => re.test(semAcento(i.texto.trim())));
  const produto = h(/^PRODUTO$/);
  const unidades = h(/^UNIDADES$/);
  const ident = h(/^IDENTIFI/);
  const instr = h(/^INSTRU/);
  if (!produto || !unidades || !ident) return null;
  return {
    produto: produto.x,
    unidades: unidades.x,
    identificacao: ident.x,
    instrucoes: instr?.x ?? Infinity,
    cabecalhoY: produto.y,
  };
}

const RE_CODIGOS = /C[oó]digo ML:\s*(\S+)\s*C[oó]digo universal:\s*(.*?)\s*SKU:\s*(.*)$/i;

function lerCelula(linhas: ItemTexto[]): Omit<Produto, 'quantidade' | 'identificacao'> | null {
  // separa em blocos pelo espaçamento: códigos / nome / categoria
  const blocos: string[][] = [];
  let ultimoY = -Infinity;
  for (const l of linhas) {
    if (l.y - ultimoY > QUEBRA_DE_BLOCO) blocos.push([]);
    blocos[blocos.length - 1].push(l.texto.trim());
    ultimoY = l.y;
  }
  const codigos = normalizarEspacos(blocos[0]?.join(' ') ?? '');
  const m = RE_CODIGOS.exec(codigos);
  if (!m) return null;
  const limpar = (v: string) => (v.trim() === '-' ? '' : v.trim());
  return {
    codigoMl: m[1].trim(),
    codigoUniversal: limpar(m[2]),
    sku: limpar(m[3]),
    nome: normalizarEspacos(blocos[1]?.join(' ') ?? ''),
    categoria: normalizarEspacos(blocos.slice(2).flat().join(' ')),
  };
}

function lerIdentificacao(t: string): Identificacao {
  const s = semAcento(t);
  if (s.includes('ETIQUETAGEM')) return 'etiquetagem';
  if (s.includes('UNIVERSAL')) return 'universal';
  return 'outra';
}

/** Lê o PDF "preparation instructions" do inbound Full a partir dos textos. */
export function interpretarInbound(itens: ItemTexto[]): Inbound {
  const avisos: string[] = [];
  const todo = itens.map((i) => i.texto).join(' ');
  const envio = /Frete\s*#\s*(\d+)/i.exec(todo)?.[1] ?? '';
  const totais = /Produtos do envio:\s*(\d+)\s*\|\s*Total de unidades:\s*(\d+)/i.exec(normalizarEspacos(todo));

  const produtos: Produto[] = [];
  const paginas = [...new Set(itens.map((i) => i.pagina))].sort((a, b) => a - b);
  for (const p of paginas) {
    const daPagina = itens.filter((i) => i.pagina === p && i.texto.trim());
    const col = acharColunas(daPagina);
    if (!col) continue; // página sem a tabela (ex.: anexo)
    const corpo = daPagina.filter((i) => i.y > col.cabecalhoY + 2).sort((a, b) => a.y - b.y || a.x - b.x);
    const naColuna = (i: ItemTexto, de: number, ate: number) => i.x >= de - 2 && i.x < ate - 2;

    // cada produto começa na linha "Código ML:"
    const textoProd = corpo.filter((i) => naColuna(i, col.produto, col.unidades));
    const inicios = textoProd.filter((i) => /^C[oó]digo ML:/i.test(i.texto.trim())).map((i) => i.y);
    inicios.forEach((y0, k) => {
      const y1 = inicios[k + 1] ?? Infinity;
      const naLinha = (i: ItemTexto) => i.y >= y0 - TOLERANCIA_LINHA && i.y < y1 - TOLERANCIA_LINHA;
      const cel = lerCelula(textoProd.filter(naLinha));
      if (!cel) {
        avisos.push(`Página ${p}: não consegui ler um produto (linha ${Math.round(y0)}).`);
        return;
      }
      const unid = corpo.filter((i) => naColuna(i, col.unidades, col.identificacao) && naLinha(i));
      const qtd = Number.parseInt(unid.map((i) => i.texto).join('').replace(/\D/g, ''), 10);
      if (!Number.isFinite(qtd)) avisos.push(`${cel.codigoMl}: quantidade não encontrada.`);
      const ident = corpo
        .filter((i) => naColuna(i, col.identificacao, col.instrucoes) && naLinha(i))
        .map((i) => i.texto)
        .join(' ');
      produtos.push({ ...cel, quantidade: Number.isFinite(qtd) ? qtd : 0, identificacao: lerIdentificacao(ident) });
    });
  }

  const totalProdutos = totais ? Number(totais[1]) : null;
  const totalUnidades = totais ? Number(totais[2]) : null;
  if (!produtos.length) {
    avisos.push('Nenhum produto encontrado. Confira se é o PDF de instruções de preparação do envio Full.');
  } else {
    if (totalProdutos !== null && totalProdutos !== produtos.length) {
      avisos.push(`O arquivo diz ${totalProdutos} produtos, mas li ${produtos.length}. Confira a lista.`);
    }
    const soma = produtos.reduce((a, p) => a + p.quantidade, 0);
    if (totalUnidades !== null && totalUnidades !== soma) {
      avisos.push(`O arquivo diz ${totalUnidades} unidades, mas a soma lida é ${soma}. Confira as quantidades.`);
    }
  }
  return { envio, produtos, totalProdutos, totalUnidades, avisos };
}
