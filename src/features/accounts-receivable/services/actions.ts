import { v1_api } from "@/src/api/v1.api";
import type { CreateSubmission } from "@/src/hooks/usePendingCreate";
import type {
  CuentaPorCobrarList,
  CuentaPorCobrarQueryParams,
} from "../interfaces/accounts-receivable.interface";
import type { CuentaPorCobrarDetail } from "../interfaces/accounts-receivable-detail.interface";
import type { RegisterPendingInvoiceResponse } from "../interfaces/register-pending-invoice.interface";

/**
 * Lista las cuentas por cobrar desde `GET /finanzas/cuentas-por-cobrar/`. El
 * backend ya acota los resultados a las facturas activas de la empresa del
 * usuario autenticado, así que no hace falta filtrar por empresa en el cliente.
 * Los parámetros son opcionales; Axios omite las llaves `undefined`, por lo que
 * solo se envían las que se fijen.
 */
export const getCuentasPorCobrar = async (
  params?: CuentaPorCobrarQueryParams,
): Promise<CuentaPorCobrarList[]> => {
  const { data } = await v1_api.get<CuentaPorCobrarList[]>(
    "/finanzas/cuentas-por-cobrar/",
    { params },
  );
  return data;
};

/**
 * Consulta UNA cuenta por cobrar desde `GET /finanzas/cuentas-por-cobrar/{id}/`.
 *
 * No es el mismo payload del listado: además de los campos base trae
 * `total_pagado`, la factura anidada con sus conceptos y las pólizas contables
 * asociadas, así que no se puede sustituir leyendo la fila de la caché del
 * listado.
 */
export const getCuentaPorCobrarDetail = async (
  id: number,
): Promise<CuentaPorCobrarDetail> => {
  const { data } = await v1_api.get<CuentaPorCobrarDetail>(
    `/finanzas/cuentas-por-cobrar/${id}/`,
  );
  return data;
};

/**
 * Registra manualmente una factura pendiente por cobrar. El backend crea la
 * factura y su cuenta por cobrar asociada, devolviendo ambas (201). El error se
 * deja propagar tal cual para que el hook mapee los errores de campo del `400`.
 *
 * Viaja con `Idempotency-Key` y el cuerpo YA SERIALIZADO
 * (`RegisterPendingInvoiceBody` en JSON, ver `usePendingCreate`, EC-1110): un
 * reenvío lleva exactamente los mismos bytes y responde la factura ya
 * registrada, en su estado actual, sin crear otra.
 */
export const registerPendingInvoice = async ({
  key,
  body,
}: CreateSubmission): Promise<RegisterPendingInvoiceResponse> => {
  const { data } = await v1_api.post<RegisterPendingInvoiceResponse>(
    "/finanzas/facturas/registrar-pendiente-cobro/",
    body,
    { headers: { "Idempotency-Key": key } },
  );
  return data;
};
