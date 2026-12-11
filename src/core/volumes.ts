import {
  concatTransformationMatrix,
  decodePDFRawStream,
  drawObject,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFObjectCopier,
  PDFRawStream,
  PDFRef,
  popGraphicsState,
  pushGraphicsState,
} from 'pdf-lib';
import { PT_POR_MM } from './tipos';

export interface Volumes {
  bytes: Uint8Array;
  etiquetas: number;
}

const LARGURA = 100 * PT_POR_MM;
const ALTURA = 150 * PT_POR_MM;
// contorno do ML (guia de corte na folha A4): dois retângulos preenchidos em par-ímpar, no início do desenho
const CONTORNO = /^\s*(?:-?[\d.]+\s+){4}re\s+(?:-?[\d.]+\s+){4}re\s+f\*/;

/** Tira o contorno de corte da etiqueta copiada; a térmica (e o ZPL do ML) não tem esse contorno. */
function semContorno(doc: PDFDocument, ref: PDFRef): PDFRef {
  const form = doc.context.lookup(ref);
  if (!(form instanceof PDFRawStream)) return ref;
  const texto = new TextDecoder('latin1').decode(decodePDFRawStream(form).decode());
  if (!CONTORNO.test(texto)) return ref;
  const limpo = doc.context.flateStream(Uint8Array.from(texto.replace(CONTORNO, ''), (c) => c.charCodeAt(0)));
  for (const [k, v] of form.dict.entries()) if (!['/Filter', '/DecodeParms', '/Length'].includes(k.toString())) limpo.dict.set(k, v);
  doc.context.assign(ref, limpo);
  return ref;
}

/**
 * PDF de "Etiquetas dos volumes" do ML (3 etiquetas por folha A4) → uma
 * etiqueta por página de 10 × 15 cm. Cada etiqueta do ML é um Form XObject
 * próprio; ele é copiado como está (vetor, sem redesenhar), centralizado.
 */
export async function separarVolumes(pdf: Uint8Array): Promise<Volumes> {
  const orig = await PDFDocument.load(pdf);
  const novo = await PDFDocument.create();
  novo.setProducer('EasyTag');
  novo.setCreator('EasyTag');
  const copiar = PDFObjectCopier.for(orig.context, novo.context);
  let etiquetas = 0;

  for (const pg of orig.getPages()) {
    const xobjs = pg.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict);
    if (!xobjs) continue;
    // ordem de desenho = ordem dos "/Nome Do" no conteúdo da página
    const conteudo = pg.node.Contents();
    const streams = conteudo instanceof PDFArray ? conteudo.asArray().map((r) => orig.context.lookup(r)) : [conteudo];
    let texto = '';
    for (const s of streams) if (s instanceof PDFRawStream) texto += new TextDecoder('latin1').decode(decodePDFRawStream(s).decode());
    for (const [, nome] of texto.matchAll(/\/([^\s/\[\]()<>{}%]+)\s+Do\b/g)) {
      const ref = xobjs.get(PDFName.of(nome));
      const form = ref instanceof PDFRef ? orig.context.lookup(ref) : undefined;
      if (!(ref instanceof PDFRef) || !(form instanceof PDFRawStream)) continue;
      if (form.dict.get(PDFName.of('Subtype')) !== PDFName.of('Form')) continue;
      const bbox = form.dict.lookupMaybe(PDFName.of('BBox'), PDFArray)?.asArray().map((n) => Number(n.toString()));
      if (!bbox || bbox.length !== 4) continue;
      const [x0, y0, x1, y1] = bbox;
      const w = x1 - x0, h = y1 - y0;
      // etiqueta: em pé e de tamanho de etiqueta (ignora logos e imagens pequenas)
      if (w < 150 || h < 250 || h < w) continue;
      const W = Math.max(LARGURA, w), H = Math.max(ALTURA, h);
      const nova = novo.addPage([W, H]);
      const tag = nova.node.newXObject('Etq', semContorno(novo, copiar.copy(ref)));
      nova.pushOperators(
        pushGraphicsState(),
        concatTransformationMatrix(1, 0, 0, 1, (W - w) / 2 - x0, (H - h) / 2 - y0),
        drawObject(tag),
        popGraphicsState(),
      );
      etiquetas++;
    }
  }
  if (!etiquetas) throw new Error('não achei etiquetas de volume nesse PDF');
  return { bytes: await novo.save(), etiquetas };
}
