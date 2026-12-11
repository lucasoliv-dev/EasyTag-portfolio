import figtreePesada from '@fontsource/figtree/files/figtree-latin-900-normal.woff?url';
import { TAMANHOS_FRAGIL, tamanhoFragilPorId, type TamanhoFragil } from '../core/fragil-tamanhos';
import type { Bobina } from '../core/tipos';
import { registroAvulso } from '../core/historico';
import { plural } from '../core/texto';
import { pedirObservacao, registrar } from './conta';
import { AVISO_10X15, baixar, lerPrefs, numeroEntre, salvarPrefs } from './util';

const DOTS_POR_MM = 8; // 203 dpi
const CHAVE = 'easytag:prefs-fragil';
interface Prefs {
  tamanho: string;
  formato: 'pdf' | 'zpl';
  quantidade: number;
  colunas: number;
  espaco: number;
}
const PADRAO: Prefs = { tamanho: '100x150', formato: 'pdf', quantidade: 10, colunas: 2, espaco: 3 };

/** Aba "Etiqueta de frágil": não depende do inbound. */
export function iniciarFragil() {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const el = {
    painel: $('painel-fragil'),
    tamanhos: $('f-tamanhos'),
    qtd: $<HTMLInputElement>('f-qtd'),
    colunas: $<HTMLSelectElement>('f-colunas'),
    espaco: $<HTMLInputElement>('f-espaco'),
    dica: $('f-dica'),
    gerar: $<HTMLButtonElement>('f-gerar'),
    status: $('f-status'),
    avisos: $('f-avisos'),
    previa: $<HTMLIFrameElement>('f-previa'),
  };
  let previaUrl: string | null = null;
  let fonte: Promise<Uint8Array> | null = null;

  const p = lerPrefs(CHAVE, PADRAO);
  el.tamanhos.innerHTML = TAMANHOS_FRAGIL.map(
    (t) => `<label class="opcao"><input type="radio" name="f-tamanho" value="${t.id}" ${t.id === p.tamanho ? 'checked' : ''} />
      <span><b>${t.nome}</b><small>${t.descricao}</small></span></label>`,
  ).join('');
  if (!el.painel.querySelector('input[name=f-tamanho]:checked')) (el.tamanhos.querySelector('input') as HTMLInputElement).checked = true;
  (el.painel.querySelector(`input[name=f-formato][value=${p.formato}]`) as HTMLInputElement).checked = true;
  el.qtd.value = String(p.quantidade);
  el.colunas.value = String(p.colunas);
  el.espaco.value = String(p.espaco);

  function atuais(): Prefs & { t: TamanhoFragil } {
    const tamanho = (el.painel.querySelector('input[name=f-tamanho]:checked') as HTMLInputElement).value;
    return {
      tamanho,
      t: tamanhoFragilPorId(tamanho),
      formato: (el.painel.querySelector('input[name=f-formato]:checked') as HTMLInputElement).value as 'pdf' | 'zpl',
      quantidade: Math.floor(numeroEntre(el.qtd.value, 1, 9999, 1)),
      colunas: Number(el.colunas.value),
      espaco: numeroEntre(el.espaco.value, 0, 20, 3),
    };
  }

  function atualizar() {
    const a = atuais();
    el.painel.querySelectorAll<HTMLElement>('.so-bobina').forEach((n) => (n.hidden = a.t.emPe));
    el.espaco.disabled = a.colunas === 1;
    if (a.t.emPe) {
      el.dica.textContent = 'Uma etiqueta de 10 × 15 cm por vez, em pé, como as etiquetas de envio.';
    } else {
      const largura = a.colunas * a.t.larguraMm + (a.colunas - 1) * a.espaco;
      const linhas = Math.ceil(a.quantidade / a.colunas);
      el.dica.textContent =
        `${linhas} linha${linhas > 1 ? 's' : ''} de bobina` +
        (a.colunas > 1 ? ` · largura útil ${largura.toLocaleString('pt-BR')} mm` : '') +
        (a.quantidade % a.colunas && a.formato === 'zpl' ? ' · no ZPL a última linha sai completa' : '');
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

  el.painel.addEventListener('change', () => {
    const a = atuais();
    el.qtd.value = String(a.quantidade);
    salvarPrefs(CHAVE, { tamanho: a.tamanho, formato: a.formato, quantidade: a.quantidade, colunas: a.colunas, espaco: a.espaco });
    atualizar();
    limpar();
  });
  el.qtd.addEventListener('input', atualizar);

  el.gerar.addEventListener('click', async () => {
    const a = atuais();
    const t = a.t;
    const bobina: Bobina = { colunas: a.colunas, espacoColunasMm: a.espaco };
    const obs = await pedirObservacao({ titulo: 'Etiqueta de frágil', exemplo: 'Ex.: etiqueta grande das caixas do envio' });
    if (!obs) return;
    let impressas = a.quantidade;
    el.gerar.disabled = true;
    limpar();
    el.status.textContent = 'Gerando…';
    try {
      fonte ??= fetch(figtreePesada).then(async (r) => new Uint8Array(await r.arrayBuffer()));
      const { gerarPdfFragil } = await import('../core/fragil');
      const nome = `fragil-${t.id}`;
      if (a.formato === 'pdf') {
        const r = await gerarPdfFragil(a.quantidade, t, bobina, await fonte);
        const blob = new Blob([r.bytes as BlobPart], { type: 'application/pdf' });
        baixar(blob, `${nome}.pdf`);
        if (!t.emPe) {
          previaUrl = URL.createObjectURL(blob);
          el.previa.src = previaUrl;
          el.previa.hidden = false;
        }
        el.status.textContent = `${a.quantidade} ${plural(a.quantidade, 'etiqueta')} em ${r.paginas} ${plural(r.paginas, 'página')}. ${t.emPe ? AVISO_10X15 : 'Imprima em tamanho real (100%).'}`;
      } else {
        // Todas as etiquetas são iguais: uma linha vira imagem e repete com ^PQ.
        const colunas = t.emPe ? 1 : bobina.colunas;
        const linha = await gerarPdfFragil(colunas, t, bobina, await fonte, 1);
        const larguraMm = colunas * t.larguraMm + (colunas - 1) * (t.emPe ? 0 : bobina.espacoColunasMm);
        const [{ rasterizarPrimeiraPagina }, { zplDeImagem }] = await Promise.all([
          import('../core/rasterizar'),
          import('../core/zpl-imagem'),
        ]);
        const bmp = await rasterizarPrimeiraPagina(linha.bytes, Math.round(larguraMm * DOTS_POR_MM), Math.round(t.alturaMm * DOTS_POR_MM));
        const copias = Math.ceil(a.quantidade / colunas);
        impressas = copias * colunas;
        baixar(new Blob([zplDeImagem(bmp, copias)], { type: 'text/plain;charset=utf-8' }), `${nome}.txt`);
        el.status.textContent = t.emPe
          ? `${copias} ${plural(copias, 'etiqueta')} em ZPL ${plural(copias, 'baixada')}.`
          : `${copias * colunas} etiquetas em ZPL baixadas (${copias} linha${copias > 1 ? 's' : ''} de bobina).`;
      }
      await registrar(
        registroAvulso({ tipo: 'fragil', ...obs, formato: a.formato, modelo: t.id, etiquetas: impressas }),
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
