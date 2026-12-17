import type { FaltanteAutorizar, PurchaseOrder } from "../interfaces/purchase-order.interface";
import { isPurchaseOrderUnconfirmed } from "./purchaseOrderStatus";

/**
 * Cómo se nombra cada valor de `faltantes_autorizar` (nucleo-erp#1882) en el
 * aviso del detalle y en el motivo de "Confirmar" deshabilitado (detalle y menú
 * del listado). Un solo lugar para los tres.
 *
 * Solo traduce: QUÉ falta lo decide el backend con la misma regla que
 * `aceptar/`; aquí no se recalcula nada.
 */
export const FALTANTE_AUTORIZAR_LABEL: Record<FaltanteAutorizar, string> = {
  renglones: "productos",
  proveedor: "proveedor",
  // Al menos un renglón con precio en 0: no dice cuál ni que sean todos.
  precio: "precio en algún producto",
  almacen: "almacén destino",
  tipo_cambio: "tipo de cambio",
};

const LIST_FORMAT = new Intl.ListFormat("es", { style: "long", type: "conjunction" });

/** Lo que estas funciones leen de la orden (fila del listado o detalle). */
export type PurchaseOrderFaltantesSource = Pick<PurchaseOrder, "estatus" | "faltantes_autorizar">;

/**
 * Los faltantes de la orden, en el orden del backend. ÚNICO filtro por
 * estatus: solo cuentan en Borrador o Pendiente, así que una orden cancelada o
 * autorizada en caché con una lista vieja no avisa ni bloquea nada. `null` (su
 * estatus ya no se confirma), `[]` (se puede confirmar) o el campo ausente
 * (respuesta sin él) también dan `[]`.
 */
export const pendingAuthorizationItems = (
  order: PurchaseOrderFaltantesSource,
): readonly FaltanteAutorizar[] =>
  isPurchaseOrderUnconfirmed(order.estatus) && Array.isArray(order.faltantes_autorizar)
    ? order.faltantes_autorizar
    : [];

/**
 * Etiquetas de los faltantes, en el orden del backend. Un valor que esta
 * versión del front no conoce sale con su nombre crudo: mejor eso que ocultar
 * un requisito que `aceptar/` sí va a exigir.
 */
export const faltanteAutorizarLabels = (order: PurchaseOrderFaltantesSource): string[] =>
  pendingAuthorizationItems(order).map((faltante) =>
    // `Object.hasOwn`: un valor como `constructor` no debe leer el prototipo.
    Object.hasOwn(FALTANTE_AUTORIZAR_LABEL, faltante)
      ? FALTANTE_AUTORIZAR_LABEL[faltante]
      : String(faltante),
  );

/**
 * Motivo por el que "Confirmar" está deshabilitado ("Falta almacén destino y
 * tipo de cambio."), o `undefined` si no hay que bloquearlo: `[]`, `null` o el
 * campo ausente conservan el comportamiento de siempre (el 400 de `aceptar/`
 * sigue de respaldo).
 */
export const confirmBlockedReason = (order: PurchaseOrderFaltantesSource): string | undefined => {
  const labels = faltanteAutorizarLabels(order);
  return labels.length ? `Falta ${LIST_FORMAT.format(labels)}.` : undefined;
};
