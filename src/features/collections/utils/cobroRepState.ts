import type { StatusBadgeConfigEntry } from "@/src/components/StatusBadge";
import type { Cobro } from "../interfaces/collection.interface";

/**
 * Estado del REP (complemento de pago) de un cobro, UNO solo por cobro. No es
 * su estatus: un cobro `Cancelado` antiguo puede conservar su REP vigente.
 *
 * `no_aplica`: tiene líneas y sus facturas no son todas PPD (`facturas_ppd ===
 * false`, EC-1108), así que no lleva complemento de pago. Un cobro mixto PUE/PPD
 * también: el REP del backend es todo o nada. Un cobro SIN líneas (un borrador
 * vacío) es `sin_rep`: el backend también manda `false` ahí, pero aún no tiene
 * facturas que decidan si aplica.
 *
 * `sin_rep` no significa que falte timbrarlo: el cobro no dice si sus facturas
 * están timbradas, y sin `facturas_ppd` (una forma que no lo trae) tampoco si
 * son PPD.
 */
export type CobroRepState =
  | "timbrado"
  | "cancelacion_solicitada"
  | "timbrado_pendiente"
  | "cancelado_sat"
  | "no_aplica"
  | "sin_rep";

/**
 * Estado del REP, con esta precedencia:
 *
 * 1. Con UUID y la cancelación solicitada → falta que el receptor la acepte.
 * 2. Con UUID → timbrado. El de un REP vuelto a timbrar gana al cancelado antes.
 * 3. Sin UUID, con id de Facturama y la cancelación solicitada → también falta
 *    que el receptor la acepte (EC-1126): se canceló un timbrado sin confirmar,
 *    que el backend deja con `rep_pendiente`. Sin id de Facturama, una solicitud
 *    no apunta a ningún REP y no cuenta.
 * 4. `rep_pendiente` → timbrado sin confirmar en Facturama.
 * 5. `rep_cancelado_uuid` o `rep_fecha_cancelacion` → cancelado ante el SAT (el
 *    backend quita `rep_uuid`). La fecha la escribe el backend SOLO al confirmar
 *    la cancelación, y es la única señal de un REP sin UUID cancelado (EC-1126:
 *    `rep_cancelado_uuid` queda en `null`). `rep_cancelacion_motivo` NO cuenta:
 *    se guarda al reservar la cancelación, antes de llamar a Facturama, y se
 *    queda aunque no se cancele. Volver a timbrar no borra la fecha, pero un REP
 *    nuevo (UUID o pendiente) gana por las reglas anteriores.
 * 6. Con líneas y `facturas_ppd === false` → no aplica. Solo sustituye a "sin
 *    REP": un REP real (vigente, pendiente o cancelado) gana aunque las facturas
 *    no sean PPD. Sin líneas (`cobro_detalles` vacío o ausente) no aplica esta regla.
 * 7. Nada de lo anterior → sin REP (también sin `facturas_ppd`).
 *
 * `rep_cancelacion_en_curso_desde` no cambia el estado: es un intento de
 * cancelación en curso o sin respuesta.
 */
export const getCobroRepState = (
  cobro: Pick<
    Cobro,
    | "rep_uuid"
    | "rep_facturama_id"
    | "rep_pendiente"
    | "rep_cancelacion_solicitada"
    | "rep_cancelado_uuid"
    | "rep_fecha_cancelacion"
    | "facturas_ppd"
  > &
    Partial<Pick<Cobro, "cobro_detalles">>,
): CobroRepState => {
  if (cobro.rep_uuid) {
    return cobro.rep_cancelacion_solicitada ? "cancelacion_solicitada" : "timbrado";
  }
  if (cobro.rep_cancelacion_solicitada && cobro.rep_facturama_id) return "cancelacion_solicitada";
  if (cobro.rep_pendiente) return "timbrado_pendiente";
  if (cobro.rep_cancelado_uuid || cobro.rep_fecha_cancelacion) return "cancelado_sat";
  const tieneLineas = (cobro.cobro_detalles?.length ?? 0) > 0;
  return tieneLineas && cobro.facturas_ppd === false ? "no_aplica" : "sin_rep";
};

/**
 * Rótulo y colores de cada estado: los mismos que la columna «CFDI» de
 * facturas, salvo "No aplica", que solo existe para el REP (no tiene par en
 * esa columna). La celda, la búsqueda, el filtro y la exportación usan este
 * texto. "Sin REP" va en gris: no es un aviso. "No aplica" tampoco lo es; va en
 * púrpura, elegido entre los tonos que siguen libres en este mapa y en la fila
 * del cobro.
 */
export const COBRO_REP_STATE_CONFIG: Record<
  CobroRepState,
  StatusBadgeConfigEntry & { label: string }
> = {
  timbrado: {
    label: "Timbrado",
    cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400",
    dot: "bg-emerald-500",
  },
  timbrado_pendiente: {
    label: "Timbrado pendiente",
    cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400",
    dot: "bg-amber-500",
  },
  cancelacion_solicitada: {
    label: "Cancelación solicitada",
    cls: "bg-fuchsia-50 text-fuchsia-700 dark:bg-fuchsia-500/10 dark:text-fuchsia-400",
    dot: "bg-fuchsia-500",
  },
  cancelado_sat: {
    label: "Cancelado ante el SAT",
    cls: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400",
    dot: "bg-red-500",
  },
  no_aplica: {
    label: "No aplica",
    cls: "bg-purple-50 text-purple-700 dark:bg-purple-500/10 dark:text-purple-400",
    dot: "bg-purple-500",
  },
  sin_rep: {
    label: "Sin REP",
    cls: "bg-slate-100 text-slate-600 dark:bg-slate-500/15 dark:text-slate-300",
    dot: "bg-slate-400",
  },
};

/** Rótulo del estado del REP de un cobro. */
export const getCobroRepStateLabel = (cobro: Parameters<typeof getCobroRepState>[0]): string =>
  COBRO_REP_STATE_CONFIG[getCobroRepState(cobro)].label;
