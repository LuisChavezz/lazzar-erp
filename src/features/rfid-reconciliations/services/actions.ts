import { v1_api } from "@/src/api/v1.api";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import { readBatchPayload } from "../utils/rfidReadResult";
import type {
  ReceiptOnboardingData,
  ReceiptOnboardingParams,
} from "@/src/features/receipts/interfaces/receipt-onboarding.interface";
import { receiptOnboardingQueryParams } from "@/src/features/receipts/utils/receiptOnboardingParams";
import type {
  CreateRfidReconciliationPayload,
  RfidReadBatchResult,
  RfidReconciliation,
  RfidReconciliationBase,
  RfidReconciliationDetail,
  RfidReconciliationReadsPage,
  RfidReconciliationRow,
} from "../interfaces/rfid-reconciliation.interface";

const BASE = "/compras/recepcion-rfid-encuadres/";

/**
 * Página del listado (`?limit=&offset=`, `?search=`, `?ordering=` y filtros).
 * Sin `limit` el endpoint respondería la lista completa: la tabla siempre lo
 * manda (`limitOffsetAdapter`).
 */
export const getRfidReconciliationsPage = async (
  params: Record<string, string | number>,
): Promise<PaginatedListResponse<RfidReconciliationRow>> => {
  const { data } = await v1_api.get<PaginatedListResponse<RfidReconciliationRow>>(BASE, { params });
  return data;
};

/** Cabecera y resumen. Las lecturas van aparte, paginadas (`getRfidReconciliationReadsPage`). */
export const getRfidReconciliation = async (id: number): Promise<RfidReconciliationDetail> => {
  const { data } = await v1_api.get<RfidReconciliationDetail>(`${BASE}${id}/`, { params: { sin_lecturas: 1 } });
  return data;
};

/**
 * Lecturas por `id` ascendente, desde `offset`. Sin `limit` el endpoint
 * respondería la lista completa, así que siempre se manda (tope 500).
 */
export const getRfidReconciliationReadsPage = async ({
  id,
  offset,
  limit,
}: {
  id: number;
  offset: number;
  limit: number;
}): Promise<RfidReconciliationReadsPage> => {
  const { data } = await v1_api.get<RfidReconciliationReadsPage>(`${BASE}${id}/lecturas/`, {
    params: { limit, offset },
  });
  return data;
};

/**
 * OC/OP con algo por recibir y almacenes, en su vista LIGERA (`?vista=lista`,
 * EC-987): la forma de `recepciones/onboarding/` sin el `detalle` de cada orden
 * y con `salidas_maquila: []`. El alta del encuadre solo elige la orden y el
 * almacén: no lee ninguno de los dos. `q` busca OC y OP en el servidor y
 * `tipo_compra` acota las OC.
 *
 * OJO: se tipa con `ReceiptOnboardingData`, cuyas órdenes declaran `detalle`;
 * aquí NO viene. No leerlo en el flujo del encuadre.
 */
export const getRfidReconciliationOnboarding = async (
  params: ReceiptOnboardingParams,
): Promise<ReceiptOnboardingData> => {
  const { data } = await v1_api.get<ReceiptOnboardingData>(`${BASE}onboarding/`, {
    params: { vista: "lista", ...receiptOnboardingQueryParams(params) },
  });
  return data;
};

/** Alta: `201` con el encuadre PENDIENTE y su resumen. */
export const createRfidReconciliation = async (
  payload: CreateRfidReconciliationPayload,
): Promise<RfidReconciliation> => {
  const { data } = await v1_api.post<RfidReconciliation>(BASE, payload);
  return data;
};

/**
 * Una tanda de 1 a 200 EPC (EC-998): `200` con lo creado y lo rechazado por
 * pieza. Un `400` rechaza la tanda completa y no guarda nada (`epcs` si algún
 * EPC no es válido, `estatus` si el encuadre ya no está PENDIENTE). Repetir una
 * tanda cuya respuesta se perdió es seguro: lo ya guardado vuelve como
 * `repetido_en_encuadre`.
 */
export const addRfidReconciliationReads = async ({
  id,
  epcs,
}: {
  id: number;
  epcs: readonly string[];
}): Promise<RfidReadBatchResult> => {
  const { data } = await v1_api.post<RfidReadBatchResult>(`${BASE}${id}/lecturas/`, readBatchPayload(epcs));
  return data;
};

/**
 * Pasa a ACEPTADO (sin body). Responde solo la cabecera (EC-998). `400
 * {"estatus"}` si ya no está PENDIENTE.
 */
export const acceptRfidReconciliation = async (id: number): Promise<RfidReconciliationBase> => {
  const { data } = await v1_api.post<RfidReconciliationBase>(`${BASE}${id}/aceptar/`);
  return data;
};

/**
 * Cancela con motivo (máx. 500). Responde solo la cabecera (EC-998). `400
 * {"estatus"}` si ya está cancelado.
 */
export const cancelRfidReconciliation = async ({
  id,
  motivo,
}: {
  id: number;
  motivo: string;
}): Promise<RfidReconciliationBase> => {
  const { data } = await v1_api.post<RfidReconciliationBase>(`${BASE}${id}/cancelar/`, { motivo });
  return data;
};
