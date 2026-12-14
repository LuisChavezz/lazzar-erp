import { isAxiosError } from "axios";
import { lineFieldMessages, readDrfLineErrors } from "@/src/utils/drfLineErrors";
import type {
  PurchaseOrderCreatePayload,
  PurchaseOrderEncabezados,
} from "../interfaces/purchase-order-onboarding.interface";
import type { PurchaseOrderLinesData } from "../hooks/usePurchaseOrderLines";
import { buildPurchaseOrderDetalle } from "./buildPurchaseOrderDetalle";
import type { PurchaseOrderLineKey } from "./purchaseOrderLines";

/**
 * Cuerpo del alta de OC en UN solo POST (nucleo-erp#1879): el encabezado del
 * Step 1 tal cual (con `tipo_cambio` fuera de MXN, EC-1091) y los renglones del
 * Step 2, en el orden en que se marcaron. Nunca `orden_compra_id`.
 */
export const buildPurchaseOrderCreatePayload = (
  encabezados: PurchaseOrderEncabezados,
  lines: PurchaseOrderLinesData,
): PurchaseOrderCreatePayload => ({
  orden_compra: encabezados.orden_compra,
  detalle: buildPurchaseOrderDetalle(lines),
});

/**
 * Un renglón ENVIADO, en la posición que ocupa en `detalle`: su llave en el
 * estado de renglones y cómo se le nombra (SKU o producto).
 */
export interface SentPurchaseOrderLine {
  key: PurchaseOrderLineKey;
  label: string;
}

export const sentPurchaseOrderLines = ({ lines }: PurchaseOrderLinesData): SentPurchaseOrderLine[] =>
  lines.map((line) => ({ key: line.key, label: line.sku ?? line.nombre }));

/** El error de un renglón de la OC, ya ubicado. */
export interface PurchaseOrderLineError {
  /** Posición en `detalle` (base 0). */
  index: number;
  key: PurchaseOrderLineKey;
  label: string;
  message: string;
}

/**
 * "El renglón #2 trae SKU…": las reglas de la vista nombran el renglón por su
 * posición en `detalle`, en base 1 (`compras/api/views.py`,
 * `_validar_renglones_empresa`).
 */
const BUSINESS_LINE = /renglón #(\d+)/i;

/**
 * Los errores de renglón de un `400` del alta de OC, ubicados en el renglón
 * enviado. El backend los manda de dos formas bajo `detalle`:
 *
 * - Serializer (`OrdenCompraOnboardingDetalleInputSerializer`): por posición,
 *   `{"detalle": {"1": {"cantidad": ["..."]}}}` (DRF 3.18) o la lista alineada
 *   de antes; ambas con `readDrfLineErrors`.
 * - Reglas de la vista: un string plano que nombra el renglón en base 1,
 *   `{"detalle": "El renglón #2 no trae SKU: …"}`.
 *
 * El mensaje va tal cual. Uno que no se puede ubicar (sin posición, o una que
 * no se envió) queda fuera: lo muestra el toast.
 */
export function purchaseOrderLineErrors(
  error: unknown,
  sent: readonly SentPurchaseOrderLine[],
): PurchaseOrderLineError[] {
  if (!isAxiosError(error) || error.response?.status !== 400) return [];
  const data: unknown = error.response.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return [];
  const { lines, listMessages } = readDrfLineErrors((data as Record<string, unknown>).detalle);

  const located: PurchaseOrderLineError[] = [];
  const push = (index: number, message: string) => {
    const line = sent[index];
    if (!line || located.some((entry) => entry.index === index)) return;
    located.push({ index, key: line.key, label: line.label, message });
  };

  for (const { index, error: lineError } of lines) {
    const message = lineFieldMessages(lineError)[0]?.message;
    if (message) push(index, message);
  }
  for (const message of listMessages) {
    const position = Number(BUSINESS_LINE.exec(message)?.[1]);
    if (Number.isInteger(position) && position >= 1) push(position - 1, message);
  }
  return located.sort((a, b) => a.index - b.index);
}

/** Texto del toast cuando el `400` fue de renglones: el primero, nombrado. */
export const purchaseOrderLineErrorsToast = (errors: readonly PurchaseOrderLineError[]): string | null =>
  errors.length === 0
    ? null
    : errors.length === 1
      ? `${errors[0].label}: ${errors[0].message}`
      : `Revisa ${errors.length} productos: ${errors[0].label}: ${errors[0].message}`;
