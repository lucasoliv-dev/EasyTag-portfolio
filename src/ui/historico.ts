/** Aba "Histórico": lista as impressões por envio e baixa o relatório em PDF. */
import figtreeRegular from '@fontsource/figtree/files/figtree-latin-400-normal.woff?url';
import figtreeNegrito from '@fontsource/figtree/files/figtree-latin-700-normal.woff?url';
import { agruparPorEnvio, dataBr, filtrar, NOMES_TIPO, type Impressao } from '../core/historico';
import { plural } from '../core/texto';
import { emailDaConta, supabase } from './conta';
import { baixar } from './util';

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const dataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });

let lista: Impressao[] = [];

export function iniciarHistorico() {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const el = {
    busca: $<HTMLInputElement>('h-busca'),
    lista: $('h-lista'),
    status: $('h-status'),
    relatorio: $<HTMLButtonElement>('h-relatorio'),
    atualizar: $<HTMLButtonElement>('h-atualizar'),
  };

  function desenhar() {
    const achadas = filtrar(lista, el.busca.value);
    el.status.textContent = lista.length
      ? `${achadas.length} de ${lista.length} ${plural(lista.length, 'impressão', 'impressões')}`
      : 'Nenhuma impressão ainda. Tudo o que você gerar nas outras abas aparece aqui.';
    el.lista.innerHTML = agruparPorEnvio(achadas)
      .map(
        (g) => `<section class="h-grupo">
        <h3>${g.envio ? `Envio <b>#${esc(g.envio)}</b>` : 'Sem envio'}</h3>
        ${g.impressoes.map(cartao).join('')}
      </section>`,
      )
      .join('');
  }

  function cartao(i: Impressao): string {
    const extra = [
      i.tipo === 'validade' && i.validade ? `validade ${dataBr(i.validade)}` : '',
      i.lote ? `lote ${esc(i.lote)}` : '',
    ].filter(Boolean);
    const itens = i.impressao_itens.length
      ? `<details><summary>${i.impressao_itens.length} produto${i.impressao_itens.length > 1 ? 's' : ''}</summary>
          <table class="h-itens"><thead><tr><th>Código ML</th><th>SKU</th><th>Produto</th><th>Qtd.</th><th>Validade</th></tr></thead><tbody>
          ${i.impressao_itens
            .map(
              (x) =>
                `<tr><td>${esc(x.codigo_ml)}</td><td>${esc(x.sku || '-')}</td><td>${esc(x.nome)}</td><td>${x.quantidade}</td><td>${dataBr(x.validade) || '-'}</td></tr>`,
            )
            .join('')}
          </tbody></table></details>`
      : '';
    return `<article class="h-item">
      <div class="h-linha"><span class="h-tipo" data-tipo="${i.tipo}">${NOMES_TIPO[i.tipo]}</span>
        <b>${i.etiquetas} ${plural(i.etiquetas, 'etiqueta')}</b>
        <span class="muted">${i.formato.toUpperCase()} ${esc(i.modelo)}${extra.length ? ` · ${extra.join(' · ')}` : ''}</span>
        <time class="muted" datetime="${esc(i.criado_em)}">${dataHora(i.criado_em)}</time></div>
      ${i.observacao ? `<p class="h-obs">${esc(i.observacao)}</p>` : ''}
      ${itens}
    </article>`;
  }

  async function carregar() {
    el.status.textContent = 'Carregando…';
    const { data, error } = await supabase()
      .from('impressoes')
      .select('id, criado_em, tipo, envio, observacao, formato, modelo, etiquetas, validade, lote, impressao_itens(codigo_ml, sku, nome, quantidade, validade)')
      .order('criado_em', { ascending: false })
      .limit(2000);
    if (error) {
      console.error(error);
      el.status.textContent = 'Não consegui carregar o histórico. Confira sua internet.';
      return;
    }
    lista = (data ?? []) as Impressao[];
    desenhar();
  }

  el.busca.addEventListener('input', desenhar);
  el.atualizar.addEventListener('click', carregar);
  el.relatorio.addEventListener('click', async () => {
    el.relatorio.disabled = true;
    try {
      await carregar();
      await baixarRelatorio(filtrar(lista, el.busca.value));
    } finally {
      el.relatorio.disabled = false;
    }
  });

  return { carregar };
}

/** Relatório do histórico em PDF (também usado ao cancelar a assinatura). */
export async function baixarRelatorio(itens: Impressao[] = lista) {
  const [{ gerarRelatorio }, regular, negrito] = await Promise.all([
    import('../core/relatorio'),
    fetch(figtreeRegular).then((r) => r.arrayBuffer()),
    fetch(figtreeNegrito).then((r) => r.arrayBuffer()),
  ]);
  const r = await gerarRelatorio(itens, { regular: new Uint8Array(regular), negrito: new Uint8Array(negrito) }, { email: emailDaConta() });
  baixar(new Blob([r.bytes as BlobPart], { type: 'application/pdf' }), `easytag-historico-${new Date().toISOString().slice(0, 10)}.pdf`);
}
