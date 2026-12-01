import { v1_api } from "@/src/api/v1.api";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import type {
  Receipt,
  ReceiptCancellationFields,
  ReceiptDetail,
  ReceiptsFiltros,
  ReceiptsResumen,
} from "../interfaces/receipt.interface";
import type { ReceiptOnboardingData, ReceiptCreatePayload } from "../interfaces/receipt-onboarding.interface";


// Listado COMPLETO de recepciones (todos los orígenes), sin `?limit=`: el
// backend responde el arreglo plano. Solo lo usa Calidad, hasta EC-995: WMS pide
// páginas con `getReceiptsPage` y Compras con `getPurchaseOrderReceiptsPage`.
export const getReceipts = async (): Promise<Receipt[]> => {
  const { data } = await v1_api.get<Receipt[]>("/compras/recepciones/");
  return data;
}

/**
 * Una PÁGINA de recepciones de todos los orígenes (`?limit=&offset=`) con los
 * filtros, la búsqueda y el orden de la tabla de WMS, ya traducidos por
 * `receiptsApiParams`.
 */
export const getReceiptsPage = async (
  params: Record<string, string | number>,
): Promise<PaginatedListResponse<Receipt>> => {
  const { data } = await v1_api.get<PaginatedListResponse<Receipt>>("/compras/recepciones/", { params });
  return data;
};

/** Pedidos y proveedores con recepciones (EC-1017). No depende de los filtros de la lista. */
export const getReceiptsFiltros = async (): Promise<ReceiptsFiltros> => {
  const { data } = await v1_api.get<ReceiptsFiltros>("/compras/recepciones/filtros/");
  return data;
};

/** Cuántas recepciones hay en cada pestaña de WMS, sin filtros (EC-1017). */
export const getReceiptsResumen = async (): Promise<ReceiptsResumen> => {
  const { data } = await v1_api.get<ReceiptsResumen>("/compras/recepciones/resumen/");
  return data;
};

// Detalle de una recepción individual. Acción compartida: WMS, Producción y
// Compras consumen la misma respuesta (el shape no varía por tipo_origen).
export const getReceiptDetail = async (id: number): Promise<ReceiptDetail> => {
  const { data } = await v1_api.get<ReceiptDetail>(`/compras/recepciones/${id}/`);
  return data;
}

export const getReceiptOnboargingData = async (): Promise<ReceiptOnboardingData> => {
  const { data } = await v1_api.get<ReceiptOnboardingData>("/compras/recepciones/onboarding/");
  return data;
}

export const createReceipt = async (
  payload: ReceiptCreatePayload,
): Promise<unknown> => {
  const { data } = await v1_api.post("/compras/recepciones/onboarding/", payload);
  return data;
}

/**
 * Lo que garantiza la respuesta de `cancelar/` (forma plana de
 * `RecepcionSerializer`): sin los campos enriquecidos del listado.
 */
export type CancelledReceipt = Pick<Receipt, "id" | "folio" | "estatus"> & ReceiptCancellationFields;

/**
 * Cancela una recepción (`POST /compras/recepciones/{id}/cancelar/`, EC-925).
 * Responde la forma PLANA de `RecepcionSerializer` (como el listado, sin
 * `detalles` ni `puede_cancelar`), no la del retrieve: por eso quien la llama
 * invalida el detalle en vez de escribir esta respuesta en su caché.
 */
export const cancelReceipt = async ({
  id,
  motivo,
}: {
  id: number;
  motivo: string;
}): Promise<CancelledReceipt> => {
  const { data } = await v1_api.post<CancelledReceipt>(`/compras/recepciones/${id}/cancelar/`, { motivo });
  return data;
}
