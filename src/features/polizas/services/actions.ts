import { v1_api } from "@/src/api/v1.api";
import type { CreatePolizaPayload, Poliza } from "../interfaces/poliza.interface";

/**
 * Filtros de servidor que usa el listado: las fechas, sobre `fecha`, con ambos
 * extremos incluidos, y `usuario_creacion`, quien dio de alta la póliza
 * (nucleo-erp#1592, EC-1021). Un valor inválido o un rango invertido responden
 * `400`; un usuario sin pólizas en la empresa, `200 []`.
 */
export interface PolizaListParams {
  fecha_inicio?: string;
  fecha_fin?: string;
  usuario_creacion?: number;
}

/**
 * Lista las pólizas desde `GET /finanzas/polizas/`: un arreglo plano, sin
 * paginar y acotado a la empresa. El orden por defecto del backend es `-fecha,
 * -folio_consecutivo, -id`: las pólizas más recientes primero.
 */
export const getPolizas = async (params: PolizaListParams = {}): Promise<Poliza[]> => {
  const { data } = await v1_api.get<Poliza[]>("/finanzas/polizas/", { params });
  return data;
};

/**
 * Ids de los borradores del usuario que existen AHORA (`?ligero=1`, sin
 * movimientos), leídos justo antes del alta: la línea base con la que
 * `findSubmittedDraft` reconoce el borrador de un alta sin respuesta.
 *
 * Tiene que traerlos TODOS: un borrador idéntico que faltara aquí pasaría por
 * el alta perdida. `PolizaViewSet` no pagina (sin `pagination_class` ni
 * paginación por defecto en DRF): responde el arreglo completo. Si algún día
 * respondiera otra forma (una página), se rechaza en vez de leer solo una parte.
 */
export const getOwnDraftIds = async (usuarioId: number): Promise<number[]> => {
  const { data } = await v1_api.get<unknown>("/finanzas/polizas/", {
    params: { ligero: 1, estatus: "Borrador", usuario_creacion: usuarioId },
  });
  if (!Array.isArray(data)) {
    throw new Error("La lista de borradores de póliza no llegó completa (se esperaba un arreglo).");
  }
  return (data as Pick<Poliza, "id">[]).map((poliza) => poliza.id);
};

/**
 * Alta de una póliza con sus movimientos anidados.
 *
 * El cuerpo NO lleva `empresa` (la resuelve el servidor), ni `fecha` (el
 * backend pone la del día), ni `folio`/`folio_consecutivo`/`usuario_creacion`
 * (los llena el backend; el folio sale de la respuesta), ni el FK padre dentro
 * de cada renglón (`poliza` es de solo lectura en el serializer), ni `estatus` (el backend lo ignora: la póliza nace en
 * `Borrador`) — ver `CreatePolizaPayload`.
 *
 * La operación es ATÓMICA (`@transaction.atomic` en `perform_create`): las
 * líneas se crean DESPUÉS del `save()` de la cabecera, así que un movimiento
 * rechazado significa que NO se creó nada, ni siquiera la póliza huérfana. El
 * error se deja propagar tal cual para que el hook lo normalice y lo reparta
 * entre cabecera, líneas y banner.
 *
 * `perform_create` NO valida el cuadre: una póliza descuadrada se crea sin
 * problema y queda en `Borrador`. El cuadre solo se exige al contabilizar.
 */
export const createPoliza = async (
  payload: CreatePolizaPayload,
): Promise<Poliza> => {
  const { data } = await v1_api.post<Poliza>("/finanzas/polizas/", payload);
  return data;
};

/**
 * Contabiliza una póliza: `POST /finanzas/polizas/{id}/contabilizar/`.
 *
 * ES LA ÚNICA VÍA VÁLIDA para dejar una póliza en `Contabilizada`. La acción
 * ejecuta `PolizaService.contabilizar`, que:
 *  - retorna sin hacer nada (200) si ya estaba `Contabilizada` — idempotente;
 *  - responde 400 `{"estatus": [...]}` si está `Cancelada`;
 *  - ejecuta `validar_suma_cero` y responde 400
 *    `{"poliza_detalles": [...]}` si `Σcargo ≠ Σabono` (al centavo, sin
 *    tolerancia, desde nucleo-erp#1885);
 *  - y solo entonces cambia el estatus.
 *
 * Un `PATCH { estatus }` no sirve: el backend ignora `estatus` en el alta y en
 * la edición (solo lectura desde nucleo-erp #935). Este módulo no hace ningún
 * PATCH.
 */
export const contabilizarPoliza = async (id: number): Promise<Poliza> => {
  const { data } = await v1_api.post<Poliza>(
    `/finanzas/polizas/${id}/contabilizar/`,
  );
  return data;
};

/**
 * Respuesta de `cancelar/`: la póliza ya cancelada más el id de la
 * contrapóliza que la revirtió (`null` si no hubo).
 */
export type CancelarPolizaResponse = Poliza & { contrapoliza_id: number | null };

/**
 * Cancela una póliza: `POST /finanzas/polizas/{id}/cancelar/`.
 *
 * El efecto depende del estatus (`PolizaService.cancelar`):
 *  - `Borrador`: solo cambia el estatus a `Cancelada`; no hay nada que revertir.
 *  - `Contabilizada`: genera una CONTRAPÓLIZA —una póliza nueva `Contabilizada`,
 *    con su propio folio, fechada hoy y con cargos y abonos invertidos— y deja
 *    la original `Cancelada`. La respuesta trae su id en `contrapoliza_id`.
 *  - `Cancelada`: responde `400 estatus` (no reescribe el rastro).
 *
 * Exige el motivo (nucleo-erp#1356, EC-950) y `CANCELAR-FIN-POLIZAS`; la
 * respuesta trae `motivo_cancelacion`, `fecha_cancelacion` y quién canceló.
 */
export const cancelarPoliza = async (id: number, motivo: string): Promise<CancelarPolizaResponse> => {
  const { data } = await v1_api.post<CancelarPolizaResponse>(
    `/finanzas/polizas/${id}/cancelar/`,
    { motivo },
  );
  return data;
};

/**
 * Elimina FÍSICAMENTE una póliza: `DELETE /finanzas/polizas/{id}/`.
 *
 * No es baja lógica: la póliza y sus movimientos desaparecen de la base de datos
 * (`PolizaDetalle.poliza` es `on_delete=CASCADE`) y no hay forma de recuperarlos.
 * El backend lo rechaza solo sobre una `Contabilizada` (400 "Cancelela primero");
 * permite `Borrador` y `Cancelada`. La UI es más estricta: solo lo ofrece sobre
 * borradores capturados a mano (ver `polizaEsEliminable`).
 */
export const deletePoliza = async (id: number): Promise<void> => {
  await v1_api.delete(`/finanzas/polizas/${id}/`);
};

/**
 * Detalle de una póliza (`GET /finanzas/polizas/{id}/`), con el código y el
 * nombre de la cuenta de cada movimiento (EC-904). La misma forma que el
 * listado. Lo usan los diálogos (`polizaDetailOptions`) y el PDF (EC-859), que
 * la pide aparte. Otra empresa responde 404.
 */
export const getPoliza = async (id: number): Promise<Poliza> => {
  const { data } = await v1_api.get<Poliza>(`/finanzas/polizas/${id}/`);
  return data;
};
