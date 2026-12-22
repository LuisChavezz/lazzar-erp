import { v1_api } from "@/src/api/v1.api";
import type { CreateSubmission } from "@/src/hooks/usePendingCreate";
import type { PurchaseOrder } from "@/src/features/purchase-orders/interfaces/purchase-order.interface";
import type { PurchaseNeed } from "@/src/features/pre-orders/interfaces/pre-order.interface";
import {
  normalizeNeedGroup,
  type PurchaseNeedGroup,
  type RawNeedGroup,
} from "../utils/normalizeNeedGroup";

/**
 * Necesidades pendientes agrupadas por material y sucursal
 * (`GET /compras/necesidades/agrupadas/`), ya ordenadas por urgencia.
 */
export const getNeedGroups = async (): Promise<PurchaseNeedGroup[]> => {
  const response = await v1_api.get<RawNeedGroup[]>("/compras/necesidades/agrupadas/");
  return response.data.map(normalizeNeedGroup);
};

export const getNeeds = async (params?: {
  estatus?: string;
  pre_orden?: number;
  producto?: number;
  orden_compra?: number;
}): Promise<PurchaseNeed[]> => {
  const response = await v1_api.get<PurchaseNeed[]>("/compras/necesidades/", { params });
  return response.data;
};

/**
 * Respuesta de `POST /compras/ordenes/desde-necesidades/` (`201`, también al
 * repetirse con la misma clave): las OC creadas, con la forma del serializer de
 * órdenes (`compras/api/views.py`, `_respuesta_desde_necesidades`,
 * nucleo-erp#1879). Un lote que mezcla materia prima y producto terminado crea
 * DOS (EC-1155). Nacen en Borrador, pero la repetición las trae en su estado
 * actual y sin las que ya se eliminaron.
 */
export interface CreateOcFromNeedsResponse {
  /** La primera de `ordenes_compra` (en un lote mixto, la de materia prima). */
  orden_compra: PurchaseOrder;
  /** Todas, la de materia prima primero. Opcional: un backend anterior no la manda. */
  ordenes_compra?: PurchaseOrder[];
}

/** Las OC de la respuesta; sin `ordenes_compra`, la única que trae. */
export const createdPurchaseOrders = ({
  orden_compra,
  ordenes_compra,
}: CreateOcFromNeedsResponse): PurchaseOrder[] =>
  ordenes_compra?.length ? ordenes_compra : [orden_compra];

/** Cuerpo de `desde-necesidades/`: el proveedor y las necesidades a consolidar. */
export interface CreateOcFromNeedsPayload {
  proveedor: number;
  necesidades: number[];
}

/**
 * OC en Borrador con las necesidades elegidas: una, o dos si mezclan materia
 * prima y producto terminado ({@link createdPurchaseOrders}).
 *
 * Viaja con `Idempotency-Key` y el cuerpo YA SERIALIZADO (ver
 * `usePendingCreate`): un reenvío lleva exactamente los mismos bytes y responde
 * lo ya creado (`201`, su estado actual) en lugar del `400` "Solo se
 * consolidan necesidades pendientes." que daba sin clave (nucleo-erp#1879).
 */
export const createOcFromNeeds = async ({ key, body }: CreateSubmission): Promise<CreateOcFromNeedsResponse> => {
  const response = await v1_api.post<CreateOcFromNeedsResponse>(
    "/compras/ordenes/desde-necesidades/",
    body,
    { headers: { "Idempotency-Key": key } },
  );
  return response.data;
};

/** Contador para el badge del menú lateral. */
export const getNeedsSummary = async (): Promise<{ pendientes: number }> => {
  const response = await v1_api.get<{ pendientes: number }>("/compras/necesidades/resumen/");
  return response.data;
};
