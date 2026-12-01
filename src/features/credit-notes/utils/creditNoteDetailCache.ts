import type { QueryClient } from "@tanstack/react-query";
import { mergeCachedRecord, pickPresentFields } from "@/src/utils/cachedRows";
import type { NotaCredito } from "../interfaces/credit-note.interface";

/** Lo que cambian emitir, timbrar y conciliar: el estatus y el CFDI. Nunca importes. */
const ACTION_RESULT_FIELDS = [
  "estatus",
  "cfdi_uuid",
  "facturama_id",
  "cfdi_fecha_timbrado",
  "cfdi_pendiente",
] as const;

/**
 * Escribe esos campos de la respuesta en `["credit-note-detail", id]`, si está en
 * caché. Va ANTES de invalidar: si la relectura falla, el diálogo abierto no se
 * queda con el estado anterior a la acción. Solo el detalle, no las listas.
 * Best-effort (`mergeCachedRecord`): nunca lanza.
 */
export const writeNotaCreditoActionResult = (queryClient: QueryClient, nota: NotaCredito) =>
  mergeCachedRecord(
    queryClient,
    ["credit-note-detail", nota.id],
    nota.id,
    pickPresentFields<NotaCredito>(nota, ACTION_RESULT_FIELDS),
  );
