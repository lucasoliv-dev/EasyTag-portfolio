import figtreeNegrito from '@fontsource/figtree/files/figtree-latin-700-normal.woff?url';
import { registroAvulso } from '../core/historico';
import { plural } from '../core/texto';
import { pedirObservacao, registrar } from './conta';
import { AVISO_10X15, baixar, lerPrefs, salvarPrefs } from './util';

const DOTS_POR_MM = 8; // 203 dpi
const CHAVE = 'easytag:prefs-volumes';

/** Aba "Etiquetas de volume": separa o PDF do ML (3 por folha) em etiquetas 10 × 15. */
export function iniciarVolumes() {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const el = {
    painel: $('painel-volumes'),
    arquivo: $<HTMLInputElement>('vol-arquivo'),
    soltar: $<HTMLLabelElement>('vol-soltar'),
    gerar: $<HTMLButtonElement>('vol-gerar'),
    status: $('vol-status'),
    avisos: $('vol-avisos'),
  };
  let arquivo: { nome: string; bytes: Uint8Array; zpl: boolean } | null = null;
  let fonte: Promise<Uint8Array> | null = null;
  const formato = () => (el.painel.querySelector('input[name=vol-formato]:checked') as HTMLInputElement).value as 'pdf' | 'zpl';
  (el.painel.querySelector(`input[name=vol-formato][value=${lerPrefs(CHAVE, { formato: 'pdf' }).formato}]`) as HTMLInputElement).checked = true;

  function limpar() {
    el.status.textContent = '';
    el.avisos.innerHTML = '';
  }
  function erro(texto: string) {
    const d = document.createElement('div');
    d.className = 'aviso erro';
    d.textContent = texto;
    el.avisos.append(d);
  }

  async function carregar(f: File) {
    limpar();
    const zpl = /\.(txt|zpl)$/i.test(f.name) || f.type === 'text/plain';
    if (!zpl && !/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') {
      erro('Use o PDF ou o .txt (ZPL) “Etiquetas dos volumes” do ML.');
      return;
    }
    arquivo = { nome: f.name, bytes: new Uint8Array(await f.arrayBuffer()), zpl };
    // o .txt já é ZPL: daqui ele só sai em PDF
    const opcaoZpl = el.painel.querySelector('input[name=vol-formato][value=zpl]') as HTMLInputElement;
    opcaoZpl.disabled = zpl;
    if (zpl) (el.painel.querySelector('input[name=vol-formato][value=pdf]') as HTMLInputElement).checked = true;
    el.soltar.querySelector('strong')!.textContent = `${f.name} · trocar arquivo`;
    el.gerar.disabled = false;
  }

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
  el.painel.addEventListener('change', (e) => {
    if (!(e.target as HTMLElement).matches('input[name=vol-formato]')) return;
    salvarPrefs(CHAVE, { formato: formato() });
    limpar();
  });

  el.gerar.addEventListener('click', async () => {
    if (!arquivo) return;
    // o ML nomeia o arquivo "Envio-83893456-Etiquetas-do-volumes": já sugere o número do envio
    const obs = await pedirObservacao({ titulo: 'Etiquetas de volume', exemplo: 'Ex.: caixas da coleta de segunda', envio: /Envio-(\d+)/i.exec(arquivo.nome)?.[1] ?? '' });
    if (!obs) return;
    el.gerar.disabled = true;
    limpar();
    el.status.textContent = 'Gerando…';
    try {
      let r: { bytes: Uint8Array; etiquetas: number };
      if (arquivo.zpl) {
        fonte ??= fetch(figtreeNegrito).then(async (x) => new Uint8Array(await x.arrayBuffer()));
        const { zplParaPdf } = await import('../core/zpl-pdf');
        const z = await zplParaPdf(new TextDecoder().decode(arquivo.bytes), await fonte);
        r = z;
        if (z.avisos.length) {
          const d = document.createElement('div');
          d.className = 'aviso';
          d.textContent = `Atenção: o .txt tem partes que o EasyTag ainda não desenha (${z.avisos.join(', ')}). Confira o PDF antes de imprimir e, se faltar algo, use o PDF do ML ou mande o .txt para ajustarmos.`;
          el.avisos.append(d);
        }
      } else {
        const { separarVolumes } = await import('../core/volumes');
        r = await separarVolumes(arquivo.bytes);
      }
      const base = arquivo.nome.replace(/\.(pdf|txt|zpl)$/i, '') + '-10x15';
      if (formato() === 'pdf') {
        const blob = new Blob([r.bytes as BlobPart], { type: 'application/pdf' });
        baixar(blob, `${base}.pdf`);
        el.status.textContent = `${r.etiquetas} ${plural(r.etiquetas, 'etiqueta')} de 10 × 15 cm. ${AVISO_10X15}`;
      } else {
        const [{ rasterizarPaginas }, { zplDeImagem }] = await Promise.all([import('../core/rasterizar'), import('../core/zpl-imagem')]);
        const imagens = await rasterizarPaginas(r.bytes, 100 * DOTS_POR_MM, 150 * DOTS_POR_MM);
        baixar(new Blob([imagens.map((b) => zplDeImagem(b, 1)).join('')], { type: 'text/plain;charset=utf-8' }), `${base}.txt`);
        el.status.textContent = `${r.etiquetas} ${plural(r.etiquetas, 'etiqueta')} em ZPL ${plural(r.etiquetas, 'baixada')}.`;
      }
      await registrar(registroAvulso({ tipo: 'volume', ...obs, formato: formato(), modelo: '100x150', etiquetas: r.etiquetas }), el.avisos);
    } catch (e) {
      console.error(e);
      erro(`Não consegui gerar: ${(e as Error).message}. Confira se é o arquivo “Etiquetas dos volumes” do ML.`);
      el.status.textContent = '';
    } finally {
      el.gerar.disabled = false;
    }
  });
}
