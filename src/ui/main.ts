import figtreeRegular from '@fontsource/figtree/files/figtree-latin-400-normal.woff?url';
import figtreeNegrito from '@fontsource/figtree/files/figtree-latin-700-normal.woff?url';
import { expandirEtiquetas } from '../core/expandir';
import { interpretarInbound, type Inbound } from '../core/inbound';
import { MODELOS, modeloPorId } from '../core/modelos';
import type { Fontes } from '../core/pdf';
import type { Bobina, Produto } from '../core/tipos';
import { avisoValidade, formatarValidade, type FormatoData } from '../core/validade-datas';
import { gerarZpl } from '../core/zpl';
import { registroEnvio } from '../core/historico';
import { plural } from '../core/texto';
import { iniciarConta, registrar } from './conta';
import { iniciarFragil } from './fragil';
import { iniciarHistorico } from './historico';
import { iniciarValidade } from './validade';
import { iniciarVolumes } from './volumes';
import { baixar } from './util';

// ---------------------------------------------------------------- estado
interface Linha {
  produto: Produto;
  selecionado: boolean;
  quantidade: number;
  /** Data (aaaa-mm-dd) só deste produto; vazia = modelo normal do ML. */
  validade: string;
}
/** Botão "Validade" da barra: liga a coluna de data em todos os produtos. */
let comValidade = false;
const validadeDe = (l: Linha) => (comValidade ? l.validade : '');
let inbound: Inbound | null = null;
let linhas: Linha[] = [];
let previaUrl: string | null = null;

/** Só preferências de impressão ficam no navegador; nada do inbound é guardado. */
const CHAVE_PREFS = 'easytag:prefs';
interface Prefs {
  modelo: string;
  formato: 'pdf' | 'zpl';
  formatoData: FormatoData;
  colunas: number;
  espaco: number;
}
const prefsPadrao: Prefs = { modelo: '40x25', formato: 'pdf', formatoData: 'dia', colunas: 2, espaco: 3 };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const el = {
  arquivo: $<HTMLInputElement>('arquivo'),
  soltar: $<HTMLLabelElement>('soltar'),
  resumo: $('resumo'),
  avisos: $('avisos'),
  passo2: $('passo2'),
  passo3: $('passo3'),
  busca: $<HTMLInputElement>('busca'),
  todos: $<HTMLInputElement>('todos'),
  linhas: $('linhas'),
  contagem: $('contagem'),
  restaurar: $<HTMLButtonElement>('restaurar'),
  alternarValidade: $<HTMLButtonElement>('alternar-validade'),
  modelos: $('modelos'),
  colunas: $<HTMLSelectElement>('colunas'),
  espaco: $<HTMLInputElement>('espaco'),
  dicaBobina: $('dica-bobina'),
  campoValidade: $('campo-validade'),
  dicaValidade: $('dica-validade'),
  avisosValidade: $('avisos-validade'),
  gerar: $<HTMLButtonElement>('gerar'),
  status: $('status'),
  previa: $<HTMLIFrameElement>('previa'),
};

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

// ---------------------------------------------------------------- preferências
function lerPrefs(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(CHAVE_PREFS) ?? '{}');
    return { ...prefsPadrao, ...p };
  } catch {
    return prefsPadrao;
  }
}
function salvarPrefs() {
  try {
    localStorage.setItem(CHAVE_PREFS, JSON.stringify(prefsAtuais()));
  } catch {
    /* navegador sem armazenamento: segue sem lembrar */
  }
}
function prefsAtuais(): Prefs {
  const modelo = (document.querySelector('input[name=modelo]:checked') as HTMLInputElement)?.value ?? '40x25';
  const formato = (document.querySelector('input[name=formato]:checked') as HTMLInputElement).value as 'pdf' | 'zpl';
  const espaco = Number.parseFloat(el.espaco.value.replace(',', '.'));
  const formatoData = (document.querySelector('input[name=formato-data]:checked') as HTMLInputElement).value as FormatoData;
  return {
    modelo,
    formato,
    formatoData,
    colunas: Number(el.colunas.value),
    espaco: Number.isFinite(espaco) ? Math.min(20, Math.max(0, espaco)) : 3,
  };
}

function montarOpcoes() {
  const p = lerPrefs();
  el.modelos.innerHTML = MODELOS.map(
    (m) => `<label class="opcao"><input type="radio" name="modelo" value="${m.id}" ${m.id === p.modelo ? 'checked' : ''} />
      <span><b>${esc(m.nome)}</b><small>Modelo do ML</small></span></label>`,
  ).join('');
  if (!document.querySelector('input[name=modelo]:checked')) (el.modelos.querySelector('input') as HTMLInputElement).checked = true;
  (document.querySelector(`input[name=formato][value=${p.formato}]`) as HTMLInputElement).checked = true;
  (document.querySelector(`input[name=formato-data][value=${p.formatoData}]`) as HTMLInputElement).checked = true;
  el.colunas.value = String(p.colunas);
  el.espaco.value = String(p.espaco);
  atualizarDica();
}

function atualizarDica() {
  const p = prefsAtuais();
  const m = modeloPorId(p.modelo);
  const largura = p.colunas * m.larguraMm + (p.colunas - 1) * p.espaco;
  el.dicaBobina.textContent =
    p.colunas > 1
      ? `Largura útil da bobina: ${largura.toLocaleString('pt-BR')} mm (${p.colunas} × ${m.larguraMm} mm + espaços).`
      : `Uma etiqueta por linha: ${m.larguraMm} × ${m.alturaMm} mm.`;
  el.espaco.disabled = p.colunas === 1;
}

// ---------------------------------------------------------------- leitura
async function carregar(arquivo: File) {
  el.avisos.innerHTML = '';
  el.resumo.hidden = true;
  if (!/\.pdf$/i.test(arquivo.name) && arquivo.type !== 'application/pdf') {
    mostrarAviso('Esse arquivo não é PDF. Use o PDF de instruções de preparação do envio Full.', true);
    return;
  }
  el.soltar.querySelector('strong')!.textContent = `Lendo ${arquivo.name}…`;
  try {
    const { textosDoPdf } = await import('../core/ler-pdf');
    const itens = await textosDoPdf(await arquivo.arrayBuffer());
    inbound = interpretarInbound(itens);
  } catch (e) {
    console.error(e);
    inbound = null;
    mostrarAviso('Não consegui abrir esse PDF. Confira se o arquivo não está corrompido ou protegido por senha.', true);
    el.soltar.querySelector('strong')!.textContent = 'Arraste o PDF aqui ou clique para escolher';
    return;
  }
  el.soltar.querySelector('strong')!.textContent = `${arquivo.name} · trocar arquivo`;
  inbound.avisos.forEach((a) => mostrarAviso(a, !inbound!.produtos.length));
  linhas = inbound.produtos.map((p) => ({ produto: p, selecionado: p.identificacao === 'etiquetagem', quantidade: p.quantidade, validade: '' }));
  // sem nenhum obrigatório, começa com todos marcados
  if (!linhas.some((l) => l.selecionado)) linhas.forEach((l) => (l.selecionado = true));

  const temProdutos = linhas.length > 0;
  el.passo2.hidden = el.passo3.hidden = !temProdutos;
  if (!temProdutos) return;
  comValidade = false;
  el.alternarValidade.setAttribute('aria-pressed', 'false');
  el.alternarValidade.textContent = 'Validade: não';
  const obrig = linhas.filter((l) => l.produto.identificacao === 'etiquetagem').length;
  const unidades = linhas.reduce((a, l) => a + l.produto.quantidade, 0);
  el.resumo.hidden = false;
  el.resumo.innerHTML = [
    inbound.envio ? `<span>Envio <b>#${esc(inbound.envio)}</b></span>` : '',
    `<span><b>${linhas.length}</b> ${plural(linhas.length, 'produto')}</span>`,
    `<span><b>${unidades}</b> ${plural(unidades, 'unidade')}</span>`,
    `<span><b>${obrig}</b> com etiquetagem obrigatória</span>`,
  ]
    .filter(Boolean)
    .join('<i aria-hidden="true">·</i>');
  el.busca.value = '';
  desenharTabela();
  atualizarValidade();
  limparPrevia();
}

function mostrarAviso(texto: string, erro = false) {
  const d = document.createElement('div');
  d.className = erro ? 'aviso erro' : 'aviso';
  d.textContent = texto;
  el.avisos.append(d);
}

// ---------------------------------------------------------------- tabela
function visiveis(): Linha[] {
  const q = el.busca.value.trim().toLowerCase();
  if (!q) return linhas;
  return linhas.filter(({ produto: p }) => `${p.nome} ${p.codigoMl} ${p.sku} ${p.codigoUniversal}`.toLowerCase().includes(q));
}

function desenharTabela() {
  const vis = visiveis();
  el.linhas.innerHTML = vis.length
    ? vis
        .map((l) => {
          const p = l.produto;
          const i = linhas.indexOf(l);
          const tag =
            p.identificacao === 'etiquetagem'
              ? '<span class="tag obrig" title="Etiquetagem obrigatória">Obrigatória</span>'
              : p.identificacao === 'universal'
                ? '<span class="tag" title="Basta o código universal (EAN) visível">Cód. universal</span>'
                : '<span class="tag">—</span>';
          return `<tr class="${l.selecionado ? 'sel' : ''}">
            <td><input type="checkbox" data-i="${i}" ${l.selecionado ? 'checked' : ''} aria-label="Gerar etiqueta de ${esc(p.nome)}" /></td>
            <td class="c-prod"><span class="nome">${esc(p.nome) || '<i>sem nome</i>'}</span><small>${p.sku ? `SKU ${esc(p.sku)}` : 'Sem SKU'}${p.categoria ? ` · ${esc(p.categoria)}` : ''}</small>${celulaValidade(l, i)}</td>
            <td><code>${esc(p.codigoMl)}</code></td>
            <td>${tag}</td>
            <td class="env">${p.quantidade}</td>
            <td><div class="imprimir">
              <input type="number" class="qtd" data-q="${i}" min="0" max="9999" step="1" value="${l.quantidade}" aria-label="Quantas etiquetas imprimir de ${esc(p.nome)} (no envio: ${p.quantidade})" />
              <span class="ajuste" data-ajuste="${i}"></span>
              <button type="button" class="usar-envio" data-r="${i}">usar ${p.quantidade}</button>
            </div></td>
          </tr>`;
        })
        .join('')
    : '<tr><td colspan="6" class="muted">Nenhum produto encontrado na busca.</td></tr>';
  vis.forEach((l) => atualizarAjuste(linhas.indexOf(l)));
  atualizarContagem();
  atualizarValidade();
}

/** Com o botão "Validade" ligado, cada produto ganha um campo de data (vazio = modelo normal). */
function celulaValidade(l: Linha, i: number): string {
  if (!comValidade) return '';
  return `<div class="validade-prod">
    <label>Validade <input type="date" data-d="${i}" value="${esc(l.validade)}" aria-label="Validade de ${esc(l.produto.nome)}" /></label>
    <span class="curta" data-curta="${i}"></span>
  </div>`;
}

/** Alerta curto na linha e o resumo do passo 3. */
function atualizarValidade() {
  const fmt = prefsAtuais().formatoData;
  linhas.forEach((l, i) => {
    const s = el.linhas.querySelector<HTMLElement>(`[data-curta="${i}"]`);
    if (!s) return;
    const a = validadeDe(l) ? avisoValidade(l.validade, fmt) : '';
    s.textContent = !a ? '' : a.startsWith('Essa data') ? 'já vencida' : 'menos de 90 dias';
  });
  const com = linhas.filter((l) => validadeDe(l));
  el.campoValidade.hidden = com.length === 0;
  const sel = com.filter((l) => l.selecionado);
  el.dicaValidade.textContent = com.length
    ? `${sel.length} produto${sel.length === 1 ? '' : 's'} selecionado${sel.length === 1 ? '' : 's'} com validade na etiqueta (nome do produto em 1 linha). Produtos sem data saem no modelo normal.`
    : '';
  el.avisosValidade.innerHTML = '';
  for (const l of sel) {
    const a = avisoValidade(l.validade!, fmt);
    if (!a) continue;
    const d = document.createElement('div');
    d.className = 'aviso';
    d.textContent = `${l.produto.nome || l.produto.codigoMl}: ${a}`;
    el.avisosValidade.append(d);
  }
}

/** Mostra "+3" / "−11" quando a quantidade difere do envio, com atalho para voltar. */
function atualizarAjuste(i: number) {
  const l = linhas[i];
  const dif = l.quantidade - l.produto.quantidade;
  const badge = el.linhas.querySelector<HTMLElement>(`[data-ajuste="${i}"]`);
  const botao = el.linhas.querySelector<HTMLElement>(`[data-r="${i}"]`);
  if (!badge || !botao) return;
  badge.hidden = botao.hidden = dif === 0;
  badge.textContent = dif > 0 ? `+${dif} a mais` : `${-dif} a menos`;
}

function atualizarContagem() {
  const sel = linhas.filter((l) => l.selecionado);
  const etq = sel.reduce((a, l) => a + l.quantidade, 0);
  const alterados = linhas.filter((l) => l.quantidade !== l.produto.quantidade).length;
  el.contagem.innerHTML =
    `<b>${sel.length}</b> de ${linhas.length} ${plural(linhas.length, 'produto')} ${plural(linhas.length, 'selecionado')} · <b>${etq}</b> ${plural(etq, 'etiqueta')}` +
    (alterados ? ` · quantidade alterada em ${alterados} produto${alterados > 1 ? 's' : ''}` : '');
  el.restaurar.hidden = alterados === 0;
  const vis = visiveis();
  el.todos.checked = vis.length > 0 && vis.every((l) => l.selecionado);
  el.todos.indeterminate = !el.todos.checked && vis.some((l) => l.selecionado);
  el.gerar.disabled = etq === 0;
}

el.linhas.addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.dataset.i !== undefined) {
    const l = linhas[Number(t.dataset.i)];
    l.selecionado = t.checked;
    t.closest('tr')!.classList.toggle('sel', t.checked);
  } else if (t.dataset.q !== undefined) {
    const n = Math.max(0, Math.min(9999, Math.floor(Number(t.value) || 0)));
    t.value = String(n);
    definirQuantidade(Number(t.dataset.q), n, t);
  } else if (t.dataset.d !== undefined) {
    definirValidade(Number(t.dataset.d), t);
  }
  atualizarContagem();
  atualizarValidade();
  limparPrevia();
});
el.linhas.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.dataset.q === undefined) return;
  definirQuantidade(Number(t.dataset.q), Math.max(0, Math.min(9999, Math.floor(Number(t.value) || 0))), t);
  atualizarContagem();
});
el.linhas.addEventListener('click', (e) => {
  const alvo = e.target as HTMLElement;
  const b = alvo.closest<HTMLButtonElement>('[data-r]');
  if (!b) return;
  const i = Number(b.dataset.r);
  const input = el.linhas.querySelector<HTMLInputElement>(`[data-q="${i}"]`)!;
  input.value = String(linhas[i].produto.quantidade);
  definirQuantidade(i, linhas[i].produto.quantidade, input);
  input.focus();
  atualizarContagem();
  limparPrevia();
});
el.restaurar.addEventListener('click', () => {
  linhas.forEach((l) => (l.quantidade = l.produto.quantidade));
  desenharTabela();
  limparPrevia();
});

/** Digitar uma quantidade num produto desmarcado já marca o produto (ex.: repor 1 etiqueta). */
function definirQuantidade(i: number, n: number, input: HTMLInputElement) {
  const l = linhas[i];
  l.quantidade = n;
  if (n > 0 && !l.selecionado) {
    l.selecionado = true;
    const tr = input.closest('tr')!;
    tr.classList.add('sel');
    (tr.querySelector('[data-i]') as HTMLInputElement).checked = true;
  }
  atualizarAjuste(i);
}
/** Pôr a data num produto desmarcado já marca o produto. */
function definirValidade(i: number, input: HTMLInputElement) {
  const l = linhas[i];
  l.validade = input.value;
  if (input.value && !l.selecionado) {
    l.selecionado = true;
    const tr = input.closest('tr')!;
    tr.classList.add('sel');
    (tr.querySelector('[data-i]') as HTMLInputElement).checked = true;
  }
}
el.alternarValidade.addEventListener('click', () => {
  comValidade = !comValidade;
  el.alternarValidade.setAttribute('aria-pressed', String(comValidade));
  el.alternarValidade.textContent = comValidade ? 'Validade: sim' : 'Validade: não';
  desenharTabela();
  limparPrevia();
  if (comValidade) el.linhas.querySelector<HTMLElement>('[data-d]')?.focus();
});
el.todos.addEventListener('change', () => {
  visiveis().forEach((l) => (l.selecionado = el.todos.checked));
  desenharTabela();
  atualizarValidade();
  limparPrevia();
});
el.busca.addEventListener('input', () => {
  desenharTabela();
  atualizarValidade();
});
document.querySelectorAll<HTMLButtonElement>('[data-sel]').forEach((b) =>
  b.addEventListener('click', () => {
    const modo = b.dataset.sel;
    linhas.forEach((l) => (l.selecionado = modo === 'todos' || (modo === 'obrigatorios' && l.produto.identificacao === 'etiquetagem')));
    desenharTabela();
    atualizarValidade();
    limparPrevia();
  }),
);

// ---------------------------------------------------------------- arquivo
el.arquivo.addEventListener('change', () => {
  const f = el.arquivo.files?.[0];
  if (f) void carregar(f);
  el.arquivo.value = '';
});
['dragenter', 'dragover'].forEach((ev) =>
  el.soltar.addEventListener(ev, (e) => {
    e.preventDefault();
    el.soltar.classList.add('arrastando');
  }),
);
['dragleave', 'drop'].forEach((ev) => el.soltar.addEventListener(ev, () => el.soltar.classList.remove('arrastando')));
el.soltar.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = (e as DragEvent).dataTransfer?.files?.[0];
  if (f) void carregar(f);
});

// ---------------------------------------------------------------- geração
let fontesCache: Promise<Fontes> | null = null;
function fontes(): Promise<Fontes> {
  fontesCache ??= Promise.all([figtreeRegular, figtreeNegrito].map((u) => fetch(u).then((r) => r.arrayBuffer()))).then(
    ([regular, negrito]) => ({ regular: new Uint8Array(regular), negrito: new Uint8Array(negrito) }),
  );
  return fontesCache;
}

function limparPrevia() {
  if (previaUrl) URL.revokeObjectURL(previaUrl);
  previaUrl = null;
  el.previa.hidden = true;
  el.previa.removeAttribute('src');
  el.status.textContent = '';
}

el.gerar.addEventListener('click', async () => {
  const p = prefsAtuais();
  salvarPrefs();
  const modelo = modeloPorId(p.modelo);
  const bobina: Bobina = { colunas: p.colunas, espacoColunasMm: p.espaco };
  const etiquetas = expandirEtiquetas(
    linhas
      .filter((l) => l.selecionado)
      .map((l) => ({ produto: l.produto, quantidade: l.quantidade, validade: validadeDe(l) ? formatarValidade(l.validade, p.formatoData) : '' })),
  );
  if (!etiquetas.length) return;
  const base = `etiquetas${inbound?.envio ? `-${inbound.envio}` : ''}-${modelo.id}`;
  el.gerar.disabled = true;
  el.status.textContent = 'Gerando…';
  limparPrevia();
  try {
    if (p.formato === 'zpl') {
      const zpl = gerarZpl(etiquetas, modelo, bobina);
      baixar(new Blob([zpl], { type: 'text/plain;charset=utf-8' }), `${base}.txt`);
      el.status.textContent = `${etiquetas.length} ${plural(etiquetas.length, 'etiqueta')} em ZPL ${plural(etiquetas.length, 'baixada')}. Envie o arquivo para a Zebra (ex.: Zebra Setup Utilities ou cópia direta para a impressora).`;
    } else {
      const { gerarPdf } = await import('../core/pdf');
      const r = await gerarPdf(etiquetas, modelo, bobina, await fontes());
      const blob = new Blob([r.bytes as BlobPart], { type: 'application/pdf' });
      baixar(blob, `${base}.pdf`);
      previaUrl = URL.createObjectURL(blob);
      el.previa.src = previaUrl;
      el.previa.hidden = false;
      el.status.textContent = `${etiquetas.length} ${plural(etiquetas.length, 'etiqueta')} em ${r.paginas} ${plural(r.paginas, 'página')}. Imprima em tamanho real (100%, sem “ajustar à página”).`;
    }
    await registrar(
      registroEnvio({
        envio: inbound?.envio ?? '',
        formato: p.formato,
        modelo: modelo.id,
        itens: linhas.filter((l) => l.selecionado).map((l) => ({ produto: l.produto, quantidade: l.quantidade, validade: validadeDe(l) })),
      }),
      el.avisos,
    );
  } catch (e) {
    console.error(e);
    mostrarAviso(`Não consegui gerar: ${(e as Error).message}`, true);
    el.status.textContent = '';
  } finally {
    el.gerar.disabled = false;
  }
});

el.passo3.addEventListener('change', (e) => {
  const t = e.target as HTMLElement;
  if (t.matches('input[name=modelo], input[name=formato], input[name=formato-data], #colunas, #espaco')) {
    atualizarDica();
    atualizarValidade();
    salvarPrefs();
    limparPrevia();
  }
});

// ---------------------------------------------------------------- abas
const ABAS = ['envio', 'volumes', 'fragil', 'validade', 'historico'] as const;
type Aba = (typeof ABAS)[number];
function abrirAba(id: Aba, foco = false) {
  for (const nome of ABAS) {
    const b = document.getElementById(`aba-${nome}`)!;
    const ativa = nome === id;
    b.setAttribute('aria-selected', String(ativa));
    b.tabIndex = ativa ? 0 : -1;
    document.getElementById(b.getAttribute('aria-controls')!)!.hidden = !ativa;
    if (ativa && foco) b.focus();
  }
  if (id === 'historico') void historico.carregar();
  history.replaceState(null, '', id === 'envio' ? location.pathname : `#${id}`);
}
ABAS.forEach((nome, i) => {
  const b = document.getElementById(`aba-${nome}`)!;
  b.addEventListener('click', () => abrirAba(nome));
  b.addEventListener('keydown', (e) => {
    const passo = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (passo) abrirAba(ABAS[(i + passo + ABAS.length) % ABAS.length], true);
  });
});

const historico = iniciarHistorico();
montarOpcoes();
iniciarVolumes();
iniciarFragil();
iniciarValidade();
void iniciarConta();
const abaDoEndereco = () => {
  const h = location.hash.slice(1);
  abrirAba((ABAS as readonly string[]).includes(h) ? (h as Aba) : 'envio');
};
window.addEventListener('hashchange', abaDoEndereco);
if (location.hash) abaDoEndereco();
