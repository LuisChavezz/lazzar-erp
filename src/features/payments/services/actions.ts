import { v1_api } from "@/src/api/v1.api";
import type {
  CuentaPorPagar,
  CuentaPorPagarQueryParams,
} from "@/src/features/accounts-payable/interfaces/accounts-payable.interface";
import type { CreateSubmission } from "@/src/hooks/usePendingCreate";
import type { Pago } from "../interfaces/payment.interface";
import type { MovimientoBancario } from "../interfaces/movimiento-bancario.interface";

/**
 * Lista las cuentas por pagar desde `GET /finanzas/cuentas-por-pagar/`. Espejo
 * exacto de `getCuentasPorCobrar` en CxC: el backend ya acota los resultados a
 * la empresa del usuario autenticado, y los parámetros son opcionales — Axios
 * omite las llaves `undefined`, así que solo viajan las que se fijen.
 */
export const getCuentasPorPagar = async (
  params?: CuentaPorPagarQueryParams,
): Promise<CuentaPorPagar[]> => {
  const { data } = await v1_api.get<CuentaPorPagar[]>(
    "/finanzas/cuentas-por-pagar/",
    { params },
  );
  return data;
};

/** Filtros que el backend aplica al listado (fechas de pago "AAAA-MM-DD"). */
export interface PagoListParams {
  fecha_inicio?: string;
  fecha_fin?: string;
  /** Id del proveedor. */
  proveedor?: number;
}

/**
 * Lista los pagos (`GET /finanzas/pagos/`) con sus filtros de servidor. Responde
 * un arreglo plano, sin paginar y ya acotado por empresa: la búsqueda, el orden
 * y la página son de `DataTable`, en memoria.
 *
 * Como `queryFn` va envuelta (`() => getPagos(params)`): pasada directa
 * recibiría el contexto de TanStack como si fueran los filtros.
 */
export const getPagos = async (params: PagoListParams = {}): Promise<Pago[]> => {
  const { data } = await v1_api.get<Pago[]>("/finanzas/pagos/", { params });
  return data;
};

/**
 * Alta de un pago con sus líneas anidadas.
 *
 * El cuerpo NO lleva `empresa` (la resuelve el backend) ni el FK padre dentro de
 * cada renglón de `pago_detalles` (es de solo lectura en el serializer). El
 * error se deja propagar tal cual para que el hook lo normalice y lo reparta
 * entre cabecera y líneas.
 *
 * Viaja con `Idempotency-Key` y el cuerpo YA SERIALIZADO (`CreatePagoPayload`
 * en JSON, ver `usePendingCreate`): axios manda un string JSON tal cual, así que
 * un reenvío lleva exactamente los mismos bytes y no registra otro pago
 * (nucleo-erp EC-1031). La misma clave con otro cuerpo responde `400`.
 */
export const createPago = async ({ key, body }: CreateSubmission): Promise<Pago> => {
  const { data } = await v1_api.post<Pago>("/finanzas/pagos/", body, {
    headers: { "Idempotency-Key": key },
  });
  return data;
};

/**
 * Cancela un pago: `POST /finanzas/pagos/{id}/cancelar/`.
 *
 * El backend revierte los saldos de las CxP aplicadas, marca el movimiento
 * bancario como `Cancelado` y deja el pago en `estatus: "Cancelado"`. Devuelve
 * 200 con el documento y los datos de la cancelación, SIN la moneda ni los
 * folios de factura: nunca reemplaza a una fila del listado. Exige el motivo
 * (nucleo-erp#1356, EC-950) y `CANCELAR-FIN-PAGOS`; un pago ya cancelado
 * responde `400 estatus`. La UI solo ofrece la acción sobre pagos `Aplicado`.
 */
export const cancelarPago = async (id: number, motivo: string): Promise<Pago> => {
  const { data } = await v1_api.post<Pago>(`/finanzas/pagos/${id}/cancelar/`, { motivo });
  return data;
};

/**
 * Movimientos bancarios generados por UN pago:
 * `GET /finanzas/movimientos-bancarios/?pago={id}`. Arreglo plano, sin
 * paginación.
 */
export const getMovimientosByPago = async (
  pagoId: number,
): Promise<MovimientoBancario[]> => {
  const { data } = await v1_api.get<MovimientoBancario[]>(
    "/finanzas/movimientos-bancarios/",
    { params: { pago: pagoId } },
  );
  return data;
};

/**
 * Detalle de un pago (`GET /finanzas/pagos/{id}/`): lo mismo que la fila del
 * listado, con la moneda de su cuenta y el folio de la factura de cada línea
 * (EC-904). De él sale el pago de los diálogos (`pagoDetailOptions`), y el PDF
 * (EC-859) lo pide aparte para leerlo FRESCO. Otra empresa o un pago dado de
 * baja responden 404.
 */
export const getPago = async (id: number): Promise<Pago> => {
  const { data } = await v1_api.get<Pago>(`/finanzas/pagos/${id}/`);
  return data;
};
