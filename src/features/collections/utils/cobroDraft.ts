import type { PermissionContext } from "@/src/interfaces/permission-context.interface";
import type { CuentaPorCobrar } from "@/src/features/accounts-receivable/interfaces/accounts-receivable.interface";
import { hasPermission } from "@/src/utils/permissions";
import { FINANCE_WRITE_PERMISSION } from "@/src/constants/financePermissions";
import type { Cobro, CobroDetalle, CreateCobroPayload } from "../interfaces/collection.interface";
import { COBRO_MONEDA_LOCAL, type CobroFormValues } from "../schemas/createCobro.schema";
import { getLineaFacturaLabel, sortCobroLineas } from "./cobroLabels";
import type { CobroRow } from "./collection.utils";

/**
 * ¿Se ofrecen las acciones de borrador ("Editar", "Aplicar", "Eliminar") a ESTE
 * usuario para ESTE cobro? Solo un `Borrador` activo, con el permiso que el
 * backend exige en toda escritura de cobros. Editar un cobro aplicado queda
 * fuera de alcance.
 */
export const canManageCobroDraft = (
  cobro: Pick<Cobro, "estatus" | "activo">,
  user: PermissionContext | null | undefined,
): boolean => cobro.estatus === "Borrador" && cobro.activo && hasPermission(FINANCE_WRITE_PERMISSION, user);

/**
 * ¿Se ELIMINA (DELETE) en vez de cancelarse? Un `Borrador` sin folio: borrarlo
 * no deja hueco en la serie `COBROS`. Con folio se cancela, para conservar el
 * consecutivo. El backend ya no produce borradores con folio (lo asigna al
 * aplicar), pero la regla se conserva por defensa: un borrador de antes de ese
 * cambio, o uno que vuelva a traer folio, se cancela en lugar de borrarse.
 */
export const isDeletableCobroDraft = (cobro: Pick<Cobro, "estatus" | "folio">): boolean =>
  cobro.estatus === "Borrador" && !cobro.folio;

export const COBRO_DRAFT_APPLY_WITHOUT_LINES_MESSAGE =
  "Agrega al menos una cuenta por cobrar al borrador antes de aplicarlo.";

/** "Aplicar" del detalle sin el listado de CxC (EC-928): como "Cancelar cobro". */
export const COBRO_DRAFT_APPLY_UNAVAILABLE_CXC_MESSAGE =
  "No se pudieron consultar las cuentas por cobrar del cobro: no se puede confirmar que sus facturas admitan aplicarlo.";

/** Lo que confirma "Aplicar": si cambia, hay que volver a confirmar. */
export type CobroApplyTerms = Pick<
  Cobro,
  "total_cobrado" | "cuenta_bancaria" | "cuenta_bancaria_moneda_codigo"
> & { cobro_detalles: Pick<CobroDetalle, "cxc" | "importe_aplicado">[] };

/**
 * ¿Se aplicaría lo mismo que se confirmó? Compara el total, la cuenta (y su
 * moneda) y las líneas: qué CxC y cuánto. Ni el orden ni el `id` de una línea
 * cuentan: guardar el borrador las vuelve a crear.
 */
export const sameCobroApplyTerms = (a: CobroApplyTerms, b: CobroApplyTerms): boolean => {
  const termsOf = (cobro: CobroApplyTerms) =>
    JSON.stringify([
      cobro.total_cobrado,
      cobro.cuenta_bancaria,
      cobro.cuenta_bancaria_moneda_codigo,
      cobro.cobro_detalles.map((linea) => `${linea.cxc}:${linea.importe_aplicado}`).sort(),
    ]);
  return termsOf(a) === termsOf(b);
};

export const COBRO_APPLY_CHANGED_MESSAGE =
  "El borrador cambió desde que abriste esta confirmación. Revisa los datos actuales y confirma de nuevo.";

export const COBRO_DRAFT_NOT_DRAFT_MESSAGE = "El cobro ya no está en borrador.";

/** Lo mismo, como aviso fijo del formulario. */
export const COBRO_DRAFT_NOT_DRAFT_NOTE = `${COBRO_DRAFT_NOT_DRAFT_MESSAGE} Cierra esta ventana para ver sus datos actuales.`;

/** El borrador cambió después de la lectura que llenó el formulario (EC-1177). */
export const COBRO_DRAFT_CHANGED_MESSAGE = "El borrador cambió desde que abriste este formulario.";

export const COBRO_DRAFT_CHANGED_NOTE = `${COBRO_DRAFT_CHANGED_MESSAGE} No se envió nada: cierra esta ventana y vuelve a abrir el borrador para partir de los datos actuales.`;

/**
 * ¿El cobro leído es exactamente el que se ENVIÓ? Compara todo lo que lleva el
 * cuerpo del PATCH; ante la duda, no lo es.
 *
 * - Los importes viajan y regresan con 2 decimales. El tipo de cambio se compara
 *   como número: se envía "17.5" y regresa "17.500000".
 * - En MXN el tipo de cambio no viaja y el backend lo fija en 1.
 * - Las líneas regresan con otro `id`, en el orden en que se enviaron
 *   (`sortCobroLineas`).
 * - Sin `fecha_cobro` en el envío (campo vacío) el backend conserva la que tenía:
 *   no hay con qué comparar, así que no coincide.
 * - `sucursal`, `moneda` y `folio` los pone el backend: no se comparan.
 */
export const isSentCobro = (sent: CreateCobroPayload, current: Cobro): boolean => {
  const contentOf = (
    cobro: Omit<CreateCobroPayload, "cobro_detalles">,
    lineas: CreateCobroPayload["cobro_detalles"],
  ) =>
    JSON.stringify([
      cobro.cliente,
      cobro.cuenta_bancaria,
      cobro.fecha_cobro,
      cobro.metodo_pago,
      cobro.referencia,
      cobro.referencia_operacion,
      cobro.total_cobrado,
      Number(cobro.tipo_cambio ?? 1),
      cobro.estatus,
      cobro.observaciones,
      lineas.map((linea) => [linea.cxc, linea.importe_aplicado, linea.observaciones]),
    ]);
  return contentOf(sent, sent.cobro_detalles) === contentOf(current, sortCobroLineas(current.cobro_detalles));
};

/** Otra escritura del mismo cobro sigue en curso (`useCobroWritePending`, EC-1167). */
export const COBRO_WRITE_PENDING_MESSAGE =
  "Todavía se está procesando un cambio anterior de este cobro.";

/**
 * Borrador cuya cuenta bancaria se desactivó: el backend solo acepta cuentas
 * activas en `cuenta_bancaria`, así que no se guarda ni se aplica hasta elegir
 * otra.
 */
export const COBRO_DRAFT_INACTIVE_ACCOUNT_MESSAGE =
  "La cuenta bancaria de este borrador está inactiva: elige una cuenta activa para guardarlo o aplicarlo.";

/**
 * Borrador cuyo cliente se desactivó: el backend solo acepta clientes activos en
 * `cliente`, y el cliente no cambia mientras el borrador tenga líneas.
 */
export const COBRO_DRAFT_INACTIVE_CLIENT_MESSAGE =
  "El cliente de este borrador está inactivo: reactívalo o cancela el borrador.";

/**
 * Valores con que el formulario edita un borrador, con las líneas en el orden de
 * `sortCobroLineas`: guardar las vuelve a crear así. Moneda y saldo de cada
 * línea se resuelven contra el listado completo de CxC; una CxC que no aparezca queda con saldo 0, `moneda_id` nulo y `moneda_codigo` vacío, y el schema de
 * aplicar la señala como no encontrada. `moneda`/`moneda_id` son solo el respaldo mientras el catálogo de
 * cuentas no la resuelve: el formulario usa la de la cuenta elegida.
 */
export const cobroToFormValues = (
  cobro: CobroRow,
  cxcIndex: ReadonlyMap<number, CuentaPorCobrar>,
): CobroFormValues => ({
  cliente: cobro.cliente,
  cuenta_bancaria: cobro.cuenta_bancaria,
  moneda: cobro.moneda_codigo,
  moneda_id: cobro.moneda,
  fecha_cobro: cobro.fecha_cobro,
  // Siempre el guardado: el formulario decide con la moneda de la cuenta (ya
  // resuelta) si lo muestra y lo envía; en MXN no viaja.
  tipo_cambio: cobro.moneda_codigo === COBRO_MONEDA_LOCAL ? "" : cobro.tipo_cambio,
  metodo_pago: cobro.metodo_pago,
  referencia: cobro.referencia,
  referencia_operacion: cobro.referencia_operacion ?? "",
  observaciones: cobro.observaciones ?? "",
  cobro_detalles: sortCobroLineas(cobro.cobro_detalles).map((linea) => {
    const cxc = cxcIndex.get(linea.cxc);
    return {
      cxc: linea.cxc,
      saldo: cxc?.saldo ?? "0.00",
      moneda_id: cxc?.moneda_id ?? null,
      moneda_codigo: cxc?.moneda_codigo ?? "",
      factura_folio: getLineaFacturaLabel(linea),
      importe_aplicado: linea.importe_aplicado,
      observaciones: linea.observaciones ?? "",
    };
  }),
});

/**
 * Etiqueta de la cuenta bancaria de un cobro armada con lo que trae el propio
 * cobro (alias y moneda embebidos), sin el catálogo de cuentas bancarias.
 */
export const cobroBankAccountLabel = (
  cobro: Pick<Cobro, "cuenta_bancaria" | "cuenta_bancaria_alias" | "cuenta_bancaria_moneda_codigo">,
): string =>
  [cobro.cuenta_bancaria_alias || `Cuenta #${cobro.cuenta_bancaria}`, cobro.cuenta_bancaria_moneda_codigo]
    .filter(Boolean)
    .join(" · ");

/** Lo mínimo del borrador para etiquetar su cliente y su cuenta sin catálogos. */
export interface CobroDraftLabelSource {
  values: Pick<CobroFormValues, "cliente" | "cuenta_bancaria">;
  clienteNombre: string;
  cuentaBancariaLabel: string;
}

/**
 * Etiquetas de SOLO LECTURA del cliente y la cuenta del borrador cuando el
 * catálogo correspondiente no se puede leer (EC-734): el selector sigue
 * deshabilitado con su motivo, pero muestra lo que el borrador ya tiene en vez
 * de "Seleccionar…", que lo haría parecer vacío. Sin borrador (alta) o con el
 * catálogo legible, `null`: manda el catálogo.
 */
export const getBlockedCatalogDraftLabels = (
  draft: CobroDraftLabelSource | undefined,
  blocked: { customers: boolean; bankAccounts: boolean },
): { customerLabel: string | null; bankAccountOption: { value: number; label: string } | null } => ({
  customerLabel: draft && blocked.customers && draft.values.cliente > 0 ? draft.clienteNombre : null,
  bankAccountOption:
    draft && blocked.bankAccounts && draft.values.cuenta_bancaria > 0
      ? { value: draft.values.cuenta_bancaria, label: draft.cuentaBancariaLabel }
      : null,
});
