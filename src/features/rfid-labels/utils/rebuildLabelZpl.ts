import type { EtiquetaRFIDDetalle } from "../interfaces/rfid-label.interface";

/**
 * Reconstruye el ZPL de una etiqueta del historial (EC-1156).
 *
 * El backend solo guarda el ZPL de UNA etiqueta del lote (`zpl_enviado`). Entre
 * etiquetas del mismo lote solo cambia el EPC, en dos líneas
 * (`RFIDLabelService._build_zpl_rfid` en nucleo-erp):
 *
 *   ^RFW,H,,,E^FD<EPC de 24 hex>^FS                        ← lo que graba el chip
 *   ^FO40,360^A0N,18,18^FDEPC: <primeros 16>...<últimos 8>^FS  ← lo que se lee
 *
 * Todo lo que no cuadre con esa forma se RECHAZA: enviar el ZPL guardado en su
 * lugar grabaría el EPC de otra etiqueta en el chip nuevo.
 */

type LabelRef = Pick<EtiquetaRFIDDetalle, "epc" | "estado">;

export type LabelZplRejection =
  | "sin-zpl"
  | "sin-etiquetas"
  | "zpl-sin-epc"
  | "epc-de-otra-impresion"
  | "cancelada"
  | "epc-invalido"
  | "zpl-no-coincide";

/** Motivo de cada rechazo, para mostrarlo tal cual. */
export const LABEL_ZPL_REJECTION_MESSAGE: Record<LabelZplRejection, string> = {
  "sin-zpl": "Sin ZPL registrado para esta impresión.",
  "sin-etiquetas": "Esta impresión no tiene etiquetas RFID registradas.",
  "zpl-sin-epc": "El ZPL guardado no trae un EPC que se pueda leer.",
  "epc-de-otra-impresion": "El EPC del ZPL guardado no es de ninguna etiqueta de esta impresión.",
  cancelada: "La etiqueta está cancelada.",
  "epc-invalido": "El EPC de la etiqueta no tiene 24 caracteres hexadecimales.",
  "zpl-no-coincide": "El ZPL guardado no tiene el formato esperado.",
};

export type LabelZplResult = { ok: true; zpl: string } | { ok: false; reason: LabelZplRejection };

const RFW_EPC = /\^RFW,H,[^\n]*?\^FD([0-9A-Fa-f]+)\^FS/g;
const EPC_96_BITS = /^[0-9A-F]{24}$/;

/** El EPC como lo imprime la etiqueta: "0000314B37F10005...EEE8DC1B". */
export const printedEpc = (epc: string) => `${epc.slice(0, 16)}...${epc.slice(-8)}`;

/**
 * ¿Coincide el EPC con lo que se buscó? Admite el EPC completo, un tramo (sus
 * últimos 8) o el texto copiado de la etiqueta, con "EPC:" y los puntos.
 */
export const matchesEpcSearch = (epc: string, term: string) =>
  epc.toLowerCase().includes(term.toLowerCase().replace(/^\s*epc\s*:?/, "").replace(/[\s.…]/g, ""));

/** EPC que graba el ZPL, o `null` si no hay uno solo. */
export const readZplEpc = (zpl: string): string | null => {
  const epcs = new Set([...zpl.matchAll(RFW_EPC)].map((match) => match[1].toUpperCase()));
  return epcs.size === 1 ? [...epcs][0] : null;
};

const reject = (reason: LabelZplRejection): LabelZplResult => ({ ok: false, reason });

export function rebuildLabelZpl(
  zplEnviado: string | null,
  etiquetas: readonly LabelRef[] | undefined,
  target: LabelRef,
): LabelZplResult {
  if (!zplEnviado) return reject("sin-zpl");
  if (!etiquetas || etiquetas.length === 0) return reject("sin-etiquetas");
  if (target.estado === "CANCELADO") return reject("cancelada");

  const source = readZplEpc(zplEnviado);
  if (source === null) return reject("zpl-sin-epc");
  // Una etiqueta CANCELADA sí puede ser el origen: solo no puede ser el destino.
  if (!etiquetas.some(({ epc }) => epc === source)) return reject("epc-de-otra-impresion");

  // La misma etiqueta: se reenvía tal cual, ANTES de mirar el texto visible.
  // Hay impresiones viejas (LAB-000021) con otro formato de texto.
  if (target.epc === source) return { ok: true, zpl: zplEnviado };

  if (!EPC_96_BITS.test(target.epc)) return reject("epc-invalido");

  const rfwLine = (epc: string) => `^RFW,H,,,E^FD${epc}^FS`;
  const textLine = (epc: string) => `^FO40,360^A0N,18,18^FDEPC: ${printedEpc(epc)}^FS`;
  const lines = zplEnviado.split("\n");
  const countOf = (line: string) => lines.filter((item) => item === line).length;
  if (countOf(rfwLine(source)) !== 1 || countOf(textLine(source)) !== 1) return reject("zpl-no-coincide");

  const zpl = lines
    .map((line) => {
      if (line === rfwLine(source)) return rfwLine(target.epc);
      if (line === textLine(source)) return textLine(target.epc);
      return line;
    })
    .join("\n");
  // El EPC de origen en cualquier otra parte del ZPL tampoco es la forma esperada.
  if (zpl.includes(source) || zpl.includes(printedEpc(source))) return reject("zpl-no-coincide");
  return { ok: true, zpl };
}

/** Una etiqueta y su lugar en el lote (1..N, el orden de `etiquetas[]`). */
export interface NumberedLabel {
  numero: number;
  etiqueta: EtiquetaRFIDDetalle;
}

export const numberLabels = (etiquetas: readonly EtiquetaRFIDDetalle[] | undefined): NumberedLabel[] =>
  (etiquetas ?? []).map((etiqueta, index) => ({ numero: index + 1, etiqueta }));

export type RebuildLabelsResult =
  | { ok: true; labels: (NumberedLabel & { zpl: string })[] }
  | { ok: false; label: NumberedLabel; reason: LabelZplRejection };

/**
 * ZPL de las etiquetas elegidas (ids), en el orden del LOTE. Todas o ninguna:
 * si una se rechaza, dice cuál y por qué, y quien llama no envía ni copia nada.
 */
export function rebuildSelectedLabels(
  zplEnviado: string | null,
  etiquetas: readonly EtiquetaRFIDDetalle[] | undefined,
  selectedIds: ReadonlySet<number>,
): RebuildLabelsResult {
  const labels: (NumberedLabel & { zpl: string })[] = [];
  for (const label of numberLabels(etiquetas)) {
    if (!selectedIds.has(label.etiqueta.id)) continue;
    const result = rebuildLabelZpl(zplEnviado, etiquetas, label.etiqueta);
    if (!result.ok) return { ok: false, label, reason: result.reason };
    labels.push({ ...label, zpl: result.zpl });
  }
  return { ok: true, labels };
}
