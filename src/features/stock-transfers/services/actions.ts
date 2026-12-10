import { v1_api } from "@/src/api/v1.api";
import type { CreateSubmission } from "@/src/hooks/usePendingCreate";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import type {
  Transferencia,
  TransferenciaDetail,
  TransferenciaListItem,
  TransferenciasFiltros,
} from "../interfaces/stock-transfer.interface";

/**
 * Crea un traspaso almacén→almacén (`CreateTransferenciaPayload`).
 *
 * `POST /wms/transferencias/` — el ViewSet solo implementa `create()`. La
 * operación es atómica: el backend valida la disponibilidad de stock de TODAS
 * las líneas antes de tocar nada; si una falla, rechaza toda la petición (sin
 * estado parcial). El manejo de errores vive en el hook (`useCreateStockTransfer`).
 *
 * Viaja con `Idempotency-Key` y el cuerpo YA SERIALIZADO (ver
 * `usePendingCreate`): un reenvío lleva exactamente los mismos bytes y responde
 * el traspaso ya creado en su estado actual, sin otro folio ni otro movimiento
 * (nucleo-erp#1814). La misma clave con otro cuerpo responde `400`.
 */
export const createTransferencia = async ({ key, body }: CreateSubmission): Promise<Transferencia> => {
  const response = await v1_api.post<Transferencia>("/wms/transferencias/", body, {
    headers: { "Idempotency-Key": key },
  });
  return response.data;
};

/**
 * Página del listado de traspasos (`GET /wms/transferencias/?vista=lista&limit=
 * &offset=`, EC-1038). Filtros, `search` y `ordering` llegan validados desde
 * `useServerTable`; el backend acota a la empresa activa y las sucursales del
 * usuario.
 */
export const getTransferenciasPage = async (
  params: Record<string, string | number>,
): Promise<PaginatedListResponse<TransferenciaListItem>> => {
  const { data } = await v1_api.get<PaginatedListResponse<TransferenciaListItem>>("/wms/transferencias/", {
    params: { ...params, vista: "lista" },
  });
  return data;
};

/**
 * Almacenes, usuarios y estatus con traspasos, para los filtros. SIN filtros:
 * el backend acota sus catálogos con los que reciba.
 */
export const getTransferenciasFiltros = async (): Promise<TransferenciasFiltros> => {
  const { data } = await v1_api.get<TransferenciasFiltros>("/wms/transferencias/filtros/");
  return data;
};

/** Lee el detalle de UN traspaso, con sus líneas (`GET /wms/transferencias/{id}/`). */
export const getTransferenciaDetail = async (id: number): Promise<TransferenciaDetail> => {
  const response = await v1_api.get<TransferenciaDetail>(`/wms/transferencias/${id}/`);
  return response.data;
};

/** Respuesta de `revertir/`: las dos TR en la forma del listado. */
export interface RevertTransferenciaResult {
  /** La TR revertida, ya `CANCELADA`, con `reversa`/`reversa_folio` (EC-949). */
  original: TransferenciaListItem;
  /** La TR inversa nueva (folio propio), con `reversa_de`/`reversa_de_folio`. */
  reversa: TransferenciaListItem;
}

/**
 * Revierte una TR (`POST /wms/transferencias/{id}/revertir/`, #1348 y EC-949):
 * crea la TR inversa y la original queda `CANCELADA`. `201 {original, reversa}`.
 * Las reglas (TR completada, manual o de un surtido ya cancelado, la última de su
 * cadena) las aplica el backend; sin stock en el destino responde `400` con una
 * LISTA plana (`["Inventario insuficiente …"]`), no con un diccionario.
 */
export const revertTransferencia = async ({
  id,
  motivo,
}: {
  id: number;
  motivo: string;
}): Promise<RevertTransferenciaResult> => {
  const response = await v1_api.post<RevertTransferenciaResult>(`/wms/transferencias/${id}/revertir/`, {
    motivo,
  });
  return response.data;
};
