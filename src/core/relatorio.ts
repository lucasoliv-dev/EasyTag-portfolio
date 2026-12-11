/** Relatório do histórico em PDF (A4), gerado no navegador. */
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { agruparPorEnvio, dataBr, NOMES_TIPO, type Impressao } from './historico';
import type { Fontes } from './pdf';
import { normalizarEspacos, plural } from './texto';

const A4 = { w: 595.28, h: 841.89 };
const MARGEM = 40;
const CINZA = rgb(0.36, 0.41, 0.5);
const PRETO = rgb(0.016, 0.11, 0.26);

function seguro(f: PDFFont, t: string): string {
  const tem = new Set(f.getCharacterSet());
  let s = '';
  for (const ch of normalizarEspacos(t)) {
    if (tem.has(ch.codePointAt(0)!)) s += ch;
    else for (const c of ch.normalize('NFD')) if (tem.has(c.codePointAt(0)!)) s += c;
  }
  return s;
}

/** Corta o texto com "…" para caber na largura. */
function caber(f: PDFFont, t: string, tam: number, largura: number): string {
  let s = seguro(f, t);
  if (f.widthOfTextAtSize(s, tam) <= largura) return s;
  while (s && f.widthOfTextAtSize(`${s}…`, tam) > largura) s = s.slice(0, -1);
  return `${s}…`;
}

const dataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export async function gerarRelatorio(
  lista: Impressao[],
  fontes: Fontes,
  cabecalho: { email: string; geradoEm?: Date },
): Promise<{ bytes: Uint8Array; paginas: number }> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle('EasyTag - Relatório de impressões');
  const reg = await doc.embedFont(fontes.regular, { subset: true });
  const neg = await doc.embedFont(fontes.negrito, { subset: true });

  let pg: PDFPage = doc.addPage([A4.w, A4.h]);
  let y = A4.h - MARGEM;
  const largura = A4.w - 2 * MARGEM;
  const novaPagina = () => {
    pg = doc.addPage([A4.w, A4.h]);
    y = A4.h - MARGEM;
  };
  const linha = (t: string, o: { tam?: number; f?: PDFFont; x?: number; cor?: typeof PRETO; largura?: number } = {}) => {
    const tam = o.tam ?? 9;
    if (y - tam * 1.5 < MARGEM) novaPagina();
    y -= tam * 1.45;
    const x = MARGEM + (o.x ?? 0);
    pg.drawText(caber(o.f ?? reg, t, tam, o.largura ?? largura - (o.x ?? 0)), { x, y, size: tam, font: o.f ?? reg, color: o.cor ?? PRETO });
  };
  const colunas = (vals: [string, number, number][], o: { f?: PDFFont; cor?: typeof PRETO } = {}) => {
    if (y - 14 < MARGEM) novaPagina();
    y -= 13;
    for (const [t, x, w] of vals) pg.drawText(caber(o.f ?? reg, t, 8.5, w), { x: MARGEM + x, y, size: 8.5, font: o.f ?? reg, color: o.cor ?? PRETO });
  };

  linha('EasyTag · Relatório de impressões', { tam: 16, f: neg });
  linha(`${cabecalho.email} · gerado em ${dataHora((cabecalho.geradoEm ?? new Date()).toISOString())}`, { cor: CINZA });
  const total = lista.reduce((a, i) => a + i.etiquetas, 0);
  linha(`${lista.length} ${plural(lista.length, 'impressão', 'impressões')} · ${total.toLocaleString('pt-BR')} ${plural(total, 'etiqueta')}`, { cor: CINZA });
  y -= 8;

  if (!lista.length) linha('Nenhuma impressão registrada.');

  for (const g of agruparPorEnvio(lista)) {
    y -= 10;
    linha(g.envio ? `Envio #${g.envio}` : 'Sem envio', { tam: 12, f: neg });
    for (const i of g.impressoes) {
      y -= 3;
      const extra = [
        i.tipo === 'validade' && i.validade ? `validade ${dataBr(i.validade)}` : '',
        i.lote ? `lote ${i.lote}` : '',
      ].filter(Boolean);
      linha(
        `${dataHora(i.criado_em)} · ${NOMES_TIPO[i.tipo]} · ${i.etiquetas} ${plural(i.etiquetas, 'etiqueta')} · ${i.formato.toUpperCase()} ${i.modelo}${extra.length ? ` · ${extra.join(' · ')}` : ''}`,
        { f: neg, tam: 9.5 },
      );
      if (i.observacao) linha(`Obs.: ${i.observacao}`, { x: 10, cor: CINZA });
      if (i.impressao_itens.length) {
        colunas(
          [
            ['Código ML', 10, 70],
            ['SKU', 85, 85],
            ['Produto', 175, 255],
            ['Qtd.', 435, 35],
            ['Validade', 470, 55],
          ],
          { f: neg, cor: CINZA },
        );
        for (const it of i.impressao_itens)
          colunas([
            [it.codigo_ml, 10, 70],
            [it.sku || '-', 85, 85],
            [it.nome, 175, 255],
            [String(it.quantidade), 435, 35],
            [dataBr(it.validade) || '-', 470, 55],
          ]);
      }
    }
  }

  const paginas = doc.getPageCount();
  doc.getPages().forEach((p, n) =>
    p.drawText(`${n + 1}/${paginas}`, { x: A4.w - MARGEM - 20, y: MARGEM / 2, size: 8, font: reg, color: CINZA }),
  );
  return { bytes: await doc.save(), paginas };
}
