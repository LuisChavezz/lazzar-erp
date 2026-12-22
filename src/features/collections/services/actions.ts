import type { SatCancelMotive } from "@/src/constants/satCancelMotives";
import { v1_api } from "@/src/api/v1.api";
import type { CreateSubmission } from "@/src/hooks/usePendingCreate";
import { SLOW_REQUEST_TIMEOUT_MS } from "@/src/constants/httpTimeouts";
import { centavosAMoneda, sumImportesEnCentavos } from "@/src/utils/sumImportesEnCentavos";
import { normalizeCapturedDecimal } from "@/src/utils/decimal";
import type {
  Cobro,
  CobroCreateResponse,
  CobroEstatus,
  CreateCobroDetallePayload,
  CreateCobroPayload,
  CobrosResumen,
} from "../interfaces/collection.interface";
import { requiresTipoCambio } from "@/src/utils/tipoCambio";
import type { CobroFormValues } from "../schemas/createCobro.schema";
import { sortCobroLineas } from "../utils/cobroLabels";

/** Filtros que el backend aplica al listado (fechas de cobro "AAAA-MM-DD"). */
export interface CobroListParams {
  fecha_inicio?: string;
  fecha_fin?: string;
  /** Id del cliente. */
  cliente?: number;
}

/**
 * Lista los cobros (`GET /finanzas/cobros/`) con sus filtros de servidor.
 * Responde un arreglo plano, sin paginar, del más reciente al más antiguo y ya
 * acotado por empresa y sucursal; incluye los `Cancelado`. La búsqueda, el orden
 * y la página son de `DataTable`, en memoria. No se manda `ordering` (pisa el
 * desempate por `-id`) ni `sucursal`, `moneda`, `factura` o `cxc`, que el
 * backend acepta pero no filtra.
 *
 * Como `queryFn` va envuelta (`() => getCobros(params)`): pasada directa
 * recibiría el contexto de TanStack como si fueran los filtros.
 */
export const getCobros = async (params: CobroListParams = {}): Promise<Cobro[]> => {
  const { data } = await v1_api.get<Cobro[]>("/finanzas/cobros/", { params });
  return data;
};

/**
 * Retrieve de UN cobro (`GET /finanzas/cobros/{id}/`). Misma forma que cada
 * elemento del listado (con los folios de factura, que las respuestas de las
 * acciones no traen). De él sale el cobro de los diálogos
 * (`cobroDetailOptions`). Un cobro inactivo, de otra empresa o de una sucursal
 * que el usuario no ve responde 404.
 */
export const getCobro = async (id: number): Promise<Cobro> => {
  const { data } = await v1_api.get<Cobro>(`/finanzas/cobros/${id}/`);
  return data;
};

/**
 * Timbra el complemento de pago (REP) del cobro ante el SAT vía Facturama
 * (`POST /finanzas/cobros/{id}/timbrar-rep/`). El endpoint no lee el cuerpo:
 * va vacío. Responde el cobro completo con `rep_uuid` y demás `rep_*`; los
 * errores de negocio llegan como `{ rep: [...] }` (ver `stampCobroRepErrorMessage`).
 * Tope lento (`SLOW_REQUEST_TIMEOUT_MS`): espera a Facturama de forma síncrona.
 */
export const stampCobroRep = async (id: number): Promise<Cobro> => {
  const { data } = await v1_api.post<Cobro>(`/finanzas/cobros/${id}/timbrar-rep/`, undefined, {
    timeout: SLOW_REQUEST_TIMEOUT_MS,
  });
  return data;
};

/**
 * Cancela el REP del cobro ante el SAT vía Facturama
 * (`POST /finanzas/cobros/{id}/cancelar-rep/`) con el motivo SAT elegido
 * (`motivo_sat`, "02" | "03", obligatorio y sin valor por defecto, EC-806).
 * Responde el cobro completo
 * con `rep_uuid`, `rep_facturama_id` y `rep_fecha_timbrado` en null y
 * `rep_pendiente` en false; no toca saldos, banco, póliza ni el `estatus` del
 * cobro. Los errores llegan como `{ rep: [...] }` o, si el receptor debe
 * aceptar la cancelación, como `{ cancelacion_pendiente: [...] }`; sin
 * respuesta de Facturama, `{ rep_incierto }`; con el motivo faltante, inválido
 * o distinto del ya fijado, `{ motivo_sat }` (ver `cancelCobroRepErrorMessage`).
 * Tope lento (`SLOW_REQUEST_TIMEOUT_MS`): espera a Facturama de forma síncrona.
 */
export const cancelCobroRep = async ({
  id,
  motivoSat,
  motivo,
}: {
  id: number;
  motivoSat: SatCancelMotive;
  /**
   * Motivo obligatorio de toda cancelación (nucleo-erp#1356, EC-950). El
   * backend solo lo deja en la auditoría: no se guarda en el cobro.
   */
  motivo: string;
}): Promise<Cobro> => {
  const { data } = await v1_api.post<Cobro>(
    `/finanzas/cobros/${id}/cancelar-rep/`,
    { motivo, motivo_sat: motivoSat },
    { timeout: SLOW_REQUEST_TIMEOUT_MS },
  );
  return data;
};

/**
 * Cancela el cobro (`POST /finanzas/cobros/{id}/cancelar/`) con el motivo
 * obligatorio (nucleo-erp#1356, EC-950; exige `CANCELAR-FIN-COBROS`). Responde
 * el cobro completo (`CobroSerializer`) con los datos de la cancelación. Un
 * `Aplicado` revierte saldos de CxC, banco y póliza; un `Borrador` solo cambia
 * de estatus; uno ya `Cancelado` responde `400 estatus`. Con REP (`rep_uuid` o
 * `rep_pendiente`) responde `400 rep`. Tope lento (`SLOW_REQUEST_TIMEOUT_MS`):
 * revierte CxC, banco y póliza en una sola petición.
 */
export const cancelCobro = async (id: number, motivo: string): Promise<Cobro> => {
  const { data } = await v1_api.post<Cobro>(
    `/finanzas/cobros/${id}/cancelar/`,
    { motivo },
    { timeout: SLOW_REQUEST_TIMEOUT_MS },
  );
  return data;
};

/**
 * Indicadores de Cobros: `GET /finanzas/cobros/resumen/`, para el período por
 * defecto del backend (mes en curso hasta hoy), todas las monedas a la vez.
 */
export const getCobrosResumen = async (): Promise<CobrosResumen> => {
  const { data } = await v1_api.get<CobrosResumen>("/finanzas/cobros/resumen/");
  return data;
};

/**
 * Alta de un cobro con sus líneas anidadas. El error se deja propagar tal cual
 * para que `useSaveCobro` lo normalice y lo reparta entre cabecera y líneas.
 *
 * Viaja con `Idempotency-Key` y el cuerpo YA SERIALIZADO (`CreateCobroPayload`
 * en JSON, ver `usePendingCreate`): axios manda un string JSON tal cual, así que
 * un reenvío lleva exactamente los mismos bytes y no registra otro cobro
 * (nucleo-erp EC-1031). La misma clave con otro cuerpo responde `400`.
 */
export const createCobro = async ({ key, body }: CreateSubmission): Promise<CobroCreateResponse> => {
  const { data } = await v1_api.post<CobroCreateResponse>("/finanzas/cobros/", body, {
    headers: { "Idempotency-Key": key },
  });
  return data;
};

/**
 * Guarda un cobro en `Borrador` (`PATCH /finanzas/cobros/{id}/`) y, con
 * `estatus: "Aplicado"`, lo aplica en la MISMA llamada. Con `cobro_detalles`
 * el backend REEMPLAZA todas las líneas (solo en Borrador; Aplicado o Cancelado
 * responden 400), así que siempre viaja el cobro completo: cabecera, todas las
 * líneas y `total_cobrado` derivado de ellas. Mandar el cliente sin sus líneas
 * dejaría aplicar CxC de otro cliente: el backend solo revisa el cliente de cada
 * CxC al guardar líneas. Responde el cobro completo.
 */
export const updateCobro = async (id: number, payload: CreateCobroPayload): Promise<Cobro> => {
  const { data } = await v1_api.patch<Cobro>(`/finanzas/cobros/${id}/`, payload);
  return data;
};

/**
 * Elimina un cobro (`DELETE /finanzas/cobros/{id}/`, 204). Solo se ofrece para
 * un `Borrador` SIN folio: sin movimientos bancarios el backend lo borra de
 * verdad (un borrador nunca generó movimientos). Con folio se cancela, para no
 * dejar un hueco en la serie.
 */
export const deleteCobro = async (id: number): Promise<void> => {
  await v1_api.delete(`/finanzas/cobros/${id}/`);
};

/**
 * Valores del formulario → cuerpo exacto de `POST /finanzas/cobros/` y de
 * `PATCH /finanzas/cobros/{id}/` (ver `updateCobro`).
 *
 * - `estatus` llega por parámetro y viaja SIEMPRE explícito: `"Borrador"` al
 *   guardar un borrador y `"Aplicado"` al registrar o aplicar.
 * - `total_cobrado` se DERIVA de las líneas en centavos enteros: el cuadre
 *   `|suma − total| <= 0.01` del backend se cumple por construcción.
 * - `fecha_cobro` se OMITE si va vacía (el campo no es nullable; el backend
 *   aplica su default); el resto de opcionales vacíos viajan como `null`.
 * - `referencia_operacion` va en mayúsculas (convención de finanzas).
 * - `tipo_cambio` solo viaja fuera de MXN; en MXN el backend lo fija en 1 e
 *   ignora lo que se mande.
 * - Nunca incluye `moneda` ni los datos que la línea arrastra solo para la vista
 *   (`saldo`, `moneda_codigo`, `factura_folio`).
 */
export function buildCobroPayload(values: CobroFormValues, estatus: CobroEstatus): CreateCobroPayload {
  const optional = (raw: string, uppercase = false): string | null => {
    const trimmed = uppercase ? raw.trim().toUpperCase() : raw.trim();
    return trimmed ? trimmed : null;
  };

  const cobro_detalles: CreateCobroDetallePayload[] = values.cobro_detalles.map((line) => ({
    cxc: line.cxc,
    importe_aplicado: Number(normalizeCapturedDecimal(line.importe_aplicado)).toFixed(2),
    observaciones: optional(line.observaciones),
  }));

  const payload: CreateCobroPayload = {
    cliente: values.cliente,
    cuenta_bancaria: values.cuenta_bancaria,
    metodo_pago: values.metodo_pago,
    referencia: values.referencia,
    referencia_operacion: optional(values.referencia_operacion, true),
    total_cobrado: centavosAMoneda(sumImportesEnCentavos(values.cobro_detalles)),
    estatus,
    observaciones: optional(values.observaciones),
    cobro_detalles,
  };

  if (requiresTipoCambio(values.moneda)) {
    payload.tipo_cambio = normalizeCapturedDecimal(values.tipo_cambio);
  }

  const fechaCobro = values.fecha_cobro.trim();
  if (fechaCobro.length > 0) payload.fecha_cobro = fechaCobro;

  return payload;
}

/**
 * Cobro ya guardado → cuerpo del PATCH que lo guarda TAL COMO ESTÁ con otro
 * `estatus` ("Aplicar" desde el detalle). Viaja completo, igual que desde el
 * formulario: cabecera, todas sus líneas (el backend las reemplaza por las
 * mismas, en el orden de `sortCobroLineas`) y `total_cobrado` derivado de ellas. `tipo_cambio` se omite: sin
 * cambiar de cuenta bancaria el backend conserva el guardado.
 */
export function buildCobroPayloadFromCobro(cobro: Cobro, estatus: CobroEstatus): CreateCobroPayload {
  return {
    cliente: cobro.cliente,
    cuenta_bancaria: cobro.cuenta_bancaria,
    fecha_cobro: cobro.fecha_cobro,
    metodo_pago: cobro.metodo_pago,
    referencia: cobro.referencia,
    referencia_operacion: cobro.referencia_operacion,
    total_cobrado: centavosAMoneda(sumImportesEnCentavos(cobro.cobro_detalles)),
    estatus,
    observaciones: cobro.observaciones,
    cobro_detalles: sortCobroLineas(cobro.cobro_detalles).map((line) => ({
      cxc: line.cxc,
      importe_aplicado: line.importe_aplicado,
      observaciones: line.observaciones,
    })),
  };
}
