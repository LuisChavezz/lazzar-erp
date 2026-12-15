import { v1_api } from "@/src/api/v1.api";
import { SLOW_REQUEST_TIMEOUT_MS } from "@/src/constants/httpTimeouts";
import type { SatCancelMotive } from "@/src/constants/satCancelMotives";
import type { CreateSubmission } from "@/src/hooks/usePendingCreate";
import type {
  EmitirNotaCreditoPayload,
  NotaCredito,
  NotaCreditoCfdiReconcileResponse,
  NotaCreditoListRow,
} from "../interfaces/credit-note.interface";

/** Filtros que el backend aplica al listado (fechas de emisión "AAAA-MM-DD"). */
export interface NotaCreditoListParams {
  fecha_inicio?: string;
  fecha_fin?: string;
  /** Id del cliente. */
  cliente?: number;
  /** Id del vendedor: el mismo que trae la fila en `vendedor` (EC-1016). */
  vendedor?: number;
}

/**
 * Lista las notas de crédito (`GET /finanzas/notas-credito/`) con sus filtros de
 * servidor. Responde un arreglo plano, sin paginar, ya acotado por la empresa y
 * las sucursales del usuario: la búsqueda, el orden y la página son de
 * `DataTable`, en memoria.
 *
 * Como `queryFn` va envuelta (`() => getNotasCredito(params)`): pasada directa
 * recibiría el contexto de TanStack como si fueran los filtros.
 */
export const getNotasCredito = async (
  params: NotaCreditoListParams = {},
): Promise<NotaCreditoListRow[]> => {
  const { data } = await v1_api.get<NotaCreditoListRow[]>("/finanzas/notas-credito/", {
    params,
  });
  return data;
};

/**
 * UNA nota de crédito (`GET /finanzas/notas-credito/{id}/`): lo mismo que la
 * fila del listado (líneas incluidas) SIN `vendedor` ni `vendedor_nombre`. Para
 * quien solo tiene el id —la página de detalle de factura—; el listado sigue
 * abriendo el detalle con su propia fila.
 */
export const getNotaCredito = async (id: number): Promise<NotaCredito> => {
  const { data } = await v1_api.get<NotaCredito>(`/finanzas/notas-credito/${id}/`);
  return data;
};

/**
 * Alta de una nota de crédito con sus líneas anidadas.
 *
 * El cuerpo NO lleva `empresa` (el modelo no tiene ese campo) ni `fecha_emision`
 * (`auto_now_add`, de solo lectura) ni el FK padre dentro de cada renglón
 * (`nota_credito` es de solo lectura en el serializer). El error se deja
 * propagar tal cual para que el hook lo normalice y lo reparta entre cabecera,
 * líneas y banner.
 *
 * Si `estatus` es `"Emitida"`, el backend aplica el crédito a la cuenta por
 * cobrar de la factura y valida su CFDI DENTRO de la misma transacción: un
 * rechazo (factura sin CxC, cancelada o sin timbrar, total mayor al saldo, datos
 * fiscales) significa que NO se creó nada. El timbrado corre DESPUÉS, fuera de
 * esa transacción: si falla, el `400` trae `cfdi` y `nota_credito: {id, estatus}`
 * con la nota ya guardada (`Cancelada` si Facturama rechazó, `Emitida` con el
 * timbrado pendiente si no confirmó). Exige `E-FIN-FACTURAS` en la empresa de
 * Facturama (`403` sin guardar nada). Tope lento (`SLOW_REQUEST_TIMEOUT_MS`):
 * un alta `Emitida` espera el timbrado de Facturama.
 *
 * Viaja con `Idempotency-Key` y el cuerpo YA SERIALIZADO
 * (`CreateNotaCreditoPayload` en JSON, ver `usePendingCreate`, EC-1110): un
 * reenvío lleva exactamente los mismos bytes y no registra otra nota
 * (nucleo-erp#1885). El backend guarda la clave con `201` ANTES de timbrar, así
 * que el reenvío de un alta que respondió `400` (rechazo de Facturama, timbrado
 * sin confirmar) responde `201` con la nota en su estado ACTUAL: lo que quedó se
 * lee de `estatus`, `cfdi_uuid` y `cfdi_pendiente`, nunca del código HTTP.
 */
export const createNotaCredito = async ({ key, body }: CreateSubmission): Promise<NotaCredito> => {
  const { data } = await v1_api.post<NotaCredito>("/finanzas/notas-credito/", body, {
    headers: { "Idempotency-Key": key },
    timeout: SLOW_REQUEST_TIMEOUT_MS,
  });
  return data;
};

/**
 * Emite una nota que estaba en borrador: `PATCH /finanzas/notas-credito/{id}/`
 * con solo `{ estatus: "Emitida" }`.
 *
 * PATCH y no PUT: el resto de los campos no cambian. Las líneas no se pueden
 * modificar por esta vía en ningún caso — el serializer declara
 * `nested_write_on_create_only = ("nota_credito_detalles",)`, así que un
 * `nota_credito_detalles` en el cuerpo se ignoraría en silencio; por eso no se
 * manda.
 *
 * `perform_update` aplica el crédito y timbra cuando el estatus PASA a
 * `Emitida` desde otro valor, con las mismas validaciones y el mismo permiso que
 * el alta emitida. Si Facturama rechaza, la nota vuelve a `Borrador` con el
 * saldo intacto y el `400` lo dice en `nota_credito`. Tope lento
 * (`SLOW_REQUEST_TIMEOUT_MS`): espera el timbrado de Facturama.
 */
export const emitirNotaCredito = async (id: number): Promise<NotaCredito> => {
  const payload: EmitirNotaCreditoPayload = { estatus: "Emitida" };
  const { data } = await v1_api.patch<NotaCredito>(
    `/finanzas/notas-credito/${id}/`,
    payload,
    { timeout: SLOW_REQUEST_TIMEOUT_MS },
  );
  return data;
};

/**
 * Cancela una nota de crédito: `POST /finanzas/notas-credito/{id}/cancelar/`,
 * con el motivo obligatorio EN EL BODY (nucleo-erp#1356, EC-950): `?motivo=`
 * choca con el filtro del listado por el campo `motivo` de la nota y responde
 * `404`.
 *
 * Devuelve 200 con la nota y los datos de la cancelación. Si la nota estaba
 * `Emitida`, el backend DEVUELVE el importe acreditado al saldo de la cuenta
 * por cobrar y genera la contrapóliza; si estaba en `Borrador` solo la marca
 * `Cancelada`, porque nunca tocó la CxC.
 *
 * Con su CFDI de egreso vigente (nucleo-erp#1885) primero lo cancela ante el
 * SAT con `motivo_sat` ("02" | "03", obligatorio y sin valor por defecto) y
 * solo con `canceled` cancela la nota en el ERP. Si falta que el receptor
 * acepte responde `400 {"cancelacion_pendiente"}` (la nota sigue `Emitida`);
 * si Facturama no respondió o rechazó, `400 {"cfdi"}`. Sobre una nota ya
 * `Cancelada` con el CFDI vigente solo cancela el CFDI ante el SAT, sin tocar
 * CxC ni póliza (`motivo` va a `observaciones`); ya cancelada con el CFDI
 * cancelado (o sin CFDI) responde `400 estatus`. Tope lento
 * (`SLOW_REQUEST_TIMEOUT_MS`): espera a Facturama.
 */
export const cancelarNotaCredito = async ({
  id,
  motivo,
  motivoSat,
}: {
  id: number;
  motivo: string;
  /**
   * Motivo SAT (`motivo_sat`), obligatorio cuando la llamada cancela un CFDI
   * vigente; `null` cuando no va al SAT (sin timbrar o CFDI ya cancelado) y
   * entonces no se manda.
   */
  motivoSat: SatCancelMotive | null;
}): Promise<NotaCredito> => {
  const { data } = await v1_api.post<NotaCredito>(
    `/finanzas/notas-credito/${id}/cancelar/`,
    { motivo, ...(motivoSat ? { motivo_sat: motivoSat } : {}) },
    { timeout: SLOW_REQUEST_TIMEOUT_MS },
  );
  return data;
};

/**
 * Elimina FÍSICAMENTE una nota de crédito:
 * `DELETE /finanzas/notas-credito/{id}/`.
 *
 * No es baja lógica: el registro desaparece de la base de datos y no hay forma
 * de recuperarlo. El backend lo permite ÚNICAMENTE sobre notas en `Borrador`
 * (una `Emitida` responde 400 "Cancélela primero"), que por definición nunca
 * tocaron ninguna cuenta por cobrar. La UI solo ofrece la acción sobre borradores
 * y lo advierte explícitamente en el diálogo de confirmación.
 */
export const deleteNotaCredito = async (id: number): Promise<void> => {
  await v1_api.delete(`/finanzas/notas-credito/${id}/`);
};

/**
 * Timbra el CFDI de egreso de una nota `Emitida` sin timbre:
 * `POST /finanzas/notas-credito/{id}/timbrar/`.
 *
 * El backend no lee el cuerpo (se manda `{}`, como sus tests). Responde 200 con
 * la nota (`cfdi_uuid`, `cfdi_fecha_timbrado`…), sin los campos del retrieve. No cambia estatus,
 * saldos ni pólizas. Los rechazos llegan como 400 con la clave `cfdi` (ya
 * timbrada, pendiente, factura sin timbrar, datos fiscales, Facturama) o
 * `estatus` (no `Emitida`); un timeout deja la nota con `cfdi_pendiente`. Tope
 * lento (`SLOW_REQUEST_TIMEOUT_MS`): espera a Facturama de forma síncrona.
 */
export const timbrarNotaCredito = async (id: number): Promise<NotaCredito> => {
  const { data } = await v1_api.post<NotaCredito>(
    `/finanzas/notas-credito/${id}/timbrar/`,
    {},
    { timeout: SLOW_REQUEST_TIMEOUT_MS },
  );
  return data;
};

/**
 * Concilia contra Facturama un timbrado sin confirmar (`cfdi_pendiente`)
 * (`POST /finanzas/notas-credito/{id}/conciliar-cfdi/`, EC-709). Sin cuerpo.
 * `resultado: "timbrado"` si el CFDI existía (ya trae `cfdi_uuid`),
 * `"liberado"` si no. Los `400` traen el motivo bajo `cfdi` y no cambian nada.
 * Tope lento (`SLOW_REQUEST_TIMEOUT_MS`): el backend pagina el listado de Facturama.
 */
export const conciliarCfdiNotaCredito = async (
  id: number,
): Promise<NotaCreditoCfdiReconcileResponse> => {
  const { data } = await v1_api.post<NotaCreditoCfdiReconcileResponse>(
    `/finanzas/notas-credito/${id}/conciliar-cfdi/`,
    undefined,
    { timeout: SLOW_REQUEST_TIMEOUT_MS },
  );
  return data;
};
