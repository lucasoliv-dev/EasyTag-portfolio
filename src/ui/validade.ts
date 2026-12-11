import figtreeNegrito from '@fontsource/figtree/files/figtree-latin-700-normal.woff?url';
import figtreePesada from '@fontsource/figtree/files/figtree-latin-900-normal.woff?url';
import { MODELOS, modeloPorId } from '../core/modelos';
import type { Bobina } from '../core/tipos';
import { plural } from '../core/texto';
import { avisoValidade, formatarValidade, type FormatoData } from '../core/validade-datas';
import { registroAvulso } from '../core/historico';
import { pedirObservacao, registrar } from './conta';
import { baixar, lerPrefs, numeroEntre, salvarPrefs } from './util';

const DOTS_POR_MM = 8; // 203 dpi
const CHAVE = 'easytag:prefs-validade';
/** Só o jeito de imprimir é lembrado; a data e o lote não. */
interface Prefs {
  tamanho: string;
  formatoData: FormatoData;
  formato: 'pdf' | 'zpl';
  quantidade: number;
  colunas: number;
  espaco: number;
}
const PADRAO: Prefs = { tamanho: '40x25', formatoData: 'dia', formato: 'pdf', quantidade: 10, colunas: 2, espaco: 3 };

/** Aba "Etiqueta de validade": não depende do inbound. */
export function iniciarValidade() {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const el = {
    painel: $('painel-validade'),
    data: $<HTMLInputElement>('v-data'),
    lote: $<HTMLInputElement>('v-lote'),
    alerta: $('v-alerta'),
    tamanhos: $('v-tamanhos'),
    qtd: $<HTMLInputElement>('v-qtd'),
    colunas: $<HTMLSelectElement>('v-colunas'),
    espaco: $<HTMLInputElement>('v-espaco'),
    dica: $('v-dica'),
    gerar: $<HTMLButtonElement>('v-gerar'),
    status: $('v-status'),
    avisos: $('v-avisos'),
    previa: $<HTMLIFrameElement>('v-previa'),
  };
  let previaUrl: string | null = null;
  let fontes: Promise<{ pesada: Uint8Array; negrito: Uint8Array }> | null = null;
  const radio = (nome: string) => el.painel.querySelector(`input[name=${nome}]:checked`) as HTMLInputElement;

  const p = lerPrefs(CHAVE, PADRAO);
  el.tamanhos.innerHTML = MODELOS.map(
    (m) => `<label class="opcao"><input type="radio" name="v-tamanho" value="${m.id}" ${m.id === p.tamanho ? 'checked' : ''} />
      <span><b>${m.nome}</b><small>Mesma bobina do produto</small></span></label>`,
  ).join('');
  if (!radio('v-tamanho')) (el.tamanhos.querySelector('input') as HTMLInputElement).checked = true;
  (el.painel.querySelector(`input[name=v-formato-data][value=${p.formatoData}]`) as HTMLInputElement).checked = true;
  (el.painel.querySelector(`input[name=v-formato][value=${p.formato}]`) as HTMLInputElement).checked = true;
  el.qtd.value = String(p.quantidade);
  el.colunas.value = String(p.colunas);
  el.espaco.value = String(p.espaco);

  function atuais(): Prefs {
    return {
      tamanho: radio('v-tamanho').value,
      formatoData: radio('v-formato-data').value as FormatoData,
      formato: radio('v-formato').value as 'pdf' | 'zpl',
      quantidade: Math.floor(numeroEntre(el.qtd.value, 1, 9999, 1)),
      colunas: Number(el.colunas.value),
      espaco: numeroEntre(el.espaco.value, 0, 20, 3),
    };
  }

  function atualizar() {
    const a = atuais();
    const t = modeloPorId(a.tamanho);
    el.espaco.disabled = a.colunas === 1;
    const largura = a.colunas * t.larguraMm + (a.colunas - 1) * a.espaco;
    const linhas = Math.ceil(a.quantidade / a.colunas);
    el.dica.textContent =
      `${linhas} linha${linhas > 1 ? 's' : ''} de bobina` +
      (a.colunas > 1 ? ` · largura útil ${largura.toLocaleString('pt-BR')} mm` : '') +
      (a.quantidade % a.colunas && a.formato === 'zpl' ? ' · no ZPL a última linha sai completa' : '');
    const aviso = avisoValidade(el.data.value, a.formatoData);
    el.alerta.innerHTML = '';
    if (aviso) {
      const d = document.createElement('div');
      d.className = 'aviso';
      d.textContent = aviso;
      el.alerta.append(d);
    }
  }

  function limpar() {
    if (previaUrl) URL.revokeObjectURL(previaUrl);
    previaUrl = null;
    el.previa.hidden = true;
    el.previa.removeAttribute('src');
    el.status.textContent = '';
    el.avisos.innerHTML = '';
  }

  el.painel.addEventListener('change', (e) => {
    const a = atuais();
    if (e.target !== el.data && e.target !== el.lote) {
      el.qtd.value = String(a.quantidade);
      salvarPrefs(CHAVE, a);
    }
    atualizar();
    limpar();
  });
  el.qtd.addEventListener('input', atualizar);

  el.gerar.addEventListener('click', async () => {
    const a = atuais();
    const validade = formatarValidade(el.data.value, a.formatoData);
    limpar();
    if (!validade) {
      el.data.focus();
      el.status.textContent = 'Informe a data de validade.';
      return;
    }
    const t = modeloPorId(a.tamanho);
    const bobina: Bobina = { colunas: a.colunas, espacoColunasMm: a.espaco };
    const dados = { validade, lote: el.lote.value.trim() };
    const obs = await pedirObservacao({ titulo: `Validade ${validade}`, exemplo: 'Ex.: validade do produto X no envio Y' });
    if (!obs) return;
    let impressas = a.quantidade;
    el.gerar.disabled = true;
    el.status.textContent = 'Gerando…';
    try {
      fontes ??= Promise.all([figtreePesada, figtreeNegrito].map((u) => fetch(u).then((r) => r.arrayBuffer()))).then(
        ([pesada, negrito]) => ({ pesada: new Uint8Array(pesada), negrito: new Uint8Array(negrito) }),
      );
      const { gerarPdfValidade } = await import('../core/validade');
      const nome = `validade-${validade.replace(/\//g, '-')}-${t.id}`;
      if (a.formato === 'pdf') {
        const r = await gerarPdfValidade(a.quantidade, t, bobina, dados, await fontes);
        const blob = new Blob([r.bytes as BlobPart], { type: 'application/pdf' });
        baixar(blob, `${nome}.pdf`);
        previaUrl = URL.createObjectURL(blob);
        el.previa.src = previaUrl;
        el.previa.hidden = false;
        el.status.textContent = `${a.quantidade} ${plural(a.quantidade, 'etiqueta')} em ${r.paginas} ${plural(r.paginas, 'página')}. Imprima em tamanho real (100%).`;
      } else {
        // Todas iguais: uma linha da bobina vira imagem e repete com ^PQ.
        const linha = await gerarPdfValidade(bobina.colunas, t, bobina, dados, await fontes, 1);
        const larguraMm = bobina.colunas * t.larguraMm + (bobina.colunas - 1) * bobina.espacoColunasMm;
        const [{ rasterizarPrimeiraPagina }, { zplDeImagem }] = await Promise.all([
          import('../core/rasterizar'),
          import('../core/zpl-imagem'),
        ]);
        const bmp = await rasterizarPrimeiraPagina(linha.bytes, Math.round(larguraMm * DOTS_POR_MM), Math.round(t.alturaMm * DOTS_POR_MM));
        const copias = Math.ceil(a.quantidade / bobina.colunas);
        impressas = copias * bobina.colunas;
        baixar(new Blob([zplDeImagem(bmp, copias)], { type: 'text/plain;charset=utf-8' }), `${nome}.txt`);
        el.status.textContent = `${copias * bobina.colunas} ${plural(copias * bobina.colunas, 'etiqueta')} em ZPL ${plural(copias * bobina.colunas, 'baixada')} (${copias} linha${copias > 1 ? 's' : ''} de bobina).`;
      }
      await registrar(
        registroAvulso({
          tipo: 'validade',
          ...obs,
          formato: a.formato,
          modelo: t.id,
          etiquetas: impressas,
          validade: el.data.value,
          lote: dados.lote,
        }),
        el.avisos,
      );
    } catch (e) {
      console.error(e);
      const d = document.createElement('div');
      d.className = 'aviso erro';
      d.textContent = `Não consegui gerar: ${(e as Error).message}`;
      el.avisos.append(d);
      el.status.textContent = '';
    } finally {
      el.gerar.disabled = false;
    }
  });

  atualizar();
}
