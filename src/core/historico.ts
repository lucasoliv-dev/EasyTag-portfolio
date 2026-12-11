/**
 * Histórico de impressões: o que vai para o banco e o estado da conta.
 * Só dados do que foi impresso; o PDF do inbound nunca sai do navegador.
 */
import type { Produto } from './tipos';

export type TipoImpressao = 'envio' | 'validade' | 'fragil' | 'volume';
export type Formato = 'pdf' | 'zpl';

export interface ItemImpresso {
  codigoMl: string;
  sku: string;
  nome: string;
  quantidade: number;
  /** aaaa-mm-dd; vazia = sem validade. */
  validade: string;
}

/** Corpo de registrar_impressao (função do banco). */
export interface NovaImpressao {
  tipo: TipoImpressao;
  envio: string;
  observacao: string;
  formato: Formato;
  modelo: string;
  etiquetas: number;
  validade: string;
  lote: string;
  itens: ItemImpresso[];
}

/** Como vem do banco (impressoes + impressao_itens). */
export interface Impressao {
  id: string;
  criado_em: string;
  tipo: TipoImpressao;
  envio: string | null;
  observacao: string | null;
  formato: Formato;
  modelo: string;
  etiquetas: number;
  validade: string | null;
  lote: string | null;
  impressao_itens: { codigo_ml: string; sku: string; nome: string; quantidade: number; validade: string | null }[];
}

const corta = (s: string, max: number) => s.replace(/\s+/g, ' ').trim().slice(0, max);
/** Número do envio: só dígitos (o "#" e espaços saem). */
export const limparEnvio = (s: string) => s.replace(/\D/g, '').slice(0, 30);
const dataIso = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '');
const inteiro = (n: number) => Math.max(0, Math.floor(Number.isFinite(n) ? n : 0));

/** Envio Full: um item por produto impresso, com a validade de cada um. */
export function registroEnvio(d: {
  envio: string;
  formato: Formato;
  modelo: string;
  itens: { produto: Produto; quantidade: number; validade: string }[];
}): NovaImpressao | null {
  const itens: ItemImpresso[] = d.itens
    .map(({ produto, quantidade, validade }) => ({
      codigoMl: corta(produto.codigoMl, 30),
      sku: corta(produto.sku, 60),
      nome: corta(produto.nome, 300),
      quantidade: inteiro(quantidade),
      validade: dataIso(validade),
    }))
    .filter((i) => i.quantidade > 0 && i.codigoMl);
  const etiquetas = itens.reduce((a, i) => a + i.quantidade, 0);
  if (!etiquetas) return null;
  return { tipo: 'envio', envio: limparEnvio(d.envio), observacao: '', formato: d.formato, modelo: d.modelo, etiquetas, validade: '', lote: '', itens };
}

/** Abas Validade e Frágil: sem produto; envio e observação são opcionais. */
export function registroAvulso(d: {
  tipo: 'validade' | 'fragil' | 'volume';
  envio: string;
  observacao: string;
  formato: Formato;
  modelo: string;
  etiquetas: number;
  validade?: string;
  lote?: string;
}): NovaImpressao | null {
  const etiquetas = inteiro(d.etiquetas);
  if (!etiquetas) return null;
  return {
    tipo: d.tipo,
    envio: limparEnvio(d.envio),
    observacao: corta(d.observacao, 300),
    formato: d.formato,
    modelo: d.modelo,
    etiquetas,
    validade: d.tipo === 'validade' ? dataIso(d.validade ?? '') : '',
    lote: d.tipo === 'validade' ? corta(d.lote ?? '', 20) : '',
    itens: [],
  };
}

// ------------------------------------------------------------------ conta
export interface Conta {
  email: string;
  teste_ate: string;
  ativo_ate: string | null;
  plano: string | null;
  assinatura_status: string | null;
}

export type Situacao =
  | { tipo: 'gratis' }
  | { tipo: 'teste'; diasRestantes: number }
  | { tipo: 'assinante'; ate: Date; cancelada: boolean }
  | { tipo: 'bloqueada'; tinhaAssinatura: boolean };

const DIA = 86_400_000;

/** faseGratis: fase de desenvolvimento, todo mundo usa de graça. */
export function situacao(c: Conta, agora = new Date(), faseGratis = false): Situacao {
  if (faseGratis) return { tipo: 'gratis' };
  const ativo = c.ativo_ate ? new Date(c.ativo_ate) : null;
  if (ativo && ativo > agora) return { tipo: 'assinante', ate: ativo, cancelada: c.assinatura_status === 'cancelada' };
  const teste = new Date(c.teste_ate);
  if (teste > agora) return { tipo: 'teste', diasRestantes: Math.max(1, Math.ceil((teste.getTime() - agora.getTime()) / DIA)) };
  return { tipo: 'bloqueada', tinhaAssinatura: !!ativo };
}

export const temAcesso = (s: Situacao) => s.tipo !== 'bloqueada';

/** Texto curto para a barra da conta. */
export function textoSituacao(s: Situacao): string {
  if (s.tipo === 'gratis') return 'Grátis na fase de desenvolvimento';
  if (s.tipo === 'teste') return s.diasRestantes === 1 ? 'Teste grátis: último dia' : `Teste grátis: ${s.diasRestantes} dias`;
  if (s.tipo === 'assinante') return `${s.cancelada ? 'Cancelada, acesso' : 'Assinatura ativa'} até ${s.ate.toLocaleDateString('pt-BR')}`;
  return 'Sem acesso';
}

// ------------------------------------------------------------------ listagem
export const NOMES_TIPO: Record<TipoImpressao, string> = { envio: 'Envio Full', validade: 'Validade', fragil: 'Frágil', volume: 'Volume' };

/** aaaa-mm-dd → dd/mm/aaaa (sem passar por Date, para não mudar o dia). */
export const dataBr = (iso: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};

/** Filtro da tela de histórico: envio, código ML, SKU, nome ou observação. */
export function filtrar(lista: Impressao[], busca: string): Impressao[] {
  const termos = busca
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/\s+/)
    .filter(Boolean);
  if (!termos.length) return lista;
  return lista.filter((i) => {
    const texto = [i.envio, i.observacao, NOMES_TIPO[i.tipo], ...i.impressao_itens.flatMap((x) => [x.codigo_ml, x.sku, x.nome])]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '');
    return termos.every((t) => texto.includes(t.replace(/^#/, '')));
  });
}

/** Junta as impressões por envio (sem envio fica em "Sem envio"), mais recente primeiro. */
export function agruparPorEnvio(lista: Impressao[]): { envio: string; impressoes: Impressao[] }[] {
  const grupos = new Map<string, Impressao[]>();
  for (const i of [...lista].sort((a, b) => b.criado_em.localeCompare(a.criado_em))) {
    const k = i.envio ?? '';
    grupos.set(k, [...(grupos.get(k) ?? []), i]);
  }
  return [...grupos].map(([envio, impressoes]) => ({ envio, impressoes }));
}
