import { v1_api } from "@/src/api/v1.api";
import type { CreateSubmission } from "@/src/hooks/usePendingCreate";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import type {
  Receipt,
  ReceiptCancellationFields,
  ReceiptDetail,
  ReceiptsFiltros,
  ReceiptsResumen,
} from "../interfaces/receipt.interface";
import type {
  ReceiptOnboardingData,
  ReceiptOnboardingParams,
} from "../interfaces/receipt-onboarding.interface";
import { receiptOnboardingQueryParams } from "../utils/receiptOnboardingParams";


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

/**
 * Órdenes recibibles y catálogos de Nueva Recepción
 * (`GET /compras/recepciones/onboarding/`), en su vista COMPLETA: el paso 2 lee
 * el `detalle` de la orden y las `salidas_maquila`. `q` busca OC y OP en el
 * servidor y `tipo_compra` acota las OC (EC-987).
 */
export const getReceiptOnboargingData = async (
  params: ReceiptOnboardingParams,
): Promise<ReceiptOnboardingData> => {
  const { data } = await v1_api.get<ReceiptOnboardingData>("/compras/recepciones/onboarding/", {
    params: receiptOnboardingQueryParams(params),
  });
  return data;
}

/**
 * Alta de una recepción (`ReceiptCreatePayload`).
 *
 * Viaja con `Idempotency-Key` y el cuerpo YA SERIALIZADO (ver
 * `usePendingCreate`): un reenvío lleva exactamente los mismos bytes y responde
 * la recepción ya creada (`200 {recepcion, detalle}`, su estado actual) en
 * lugar de recibir otra vez lo pendiente (nucleo-erp#1879). La misma clave con
 * otro cuerpo responde `400`.
 */
export const createReceipt = async ({ key, body }: CreateSubmission): Promise<unknown> => {
  const { data } = await v1_api.post("/compras/recepciones/onboarding/", body, {
    headers: { "Idempotency-Key": key },
  });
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
 * `detalles` ni `puede_cancelar`), no la del retrieve: en caché solo se
 * escriben los campos de la cancelación (`writeCancelledReceipt`).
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
