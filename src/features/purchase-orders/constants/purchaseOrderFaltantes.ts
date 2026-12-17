import type { FaltanteAutorizar } from "../interfaces/purchase-order.interface";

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
  precio: "precio de cada producto",
  almacen: "almacén destino",
  tipo_cambio: "tipo de cambio",
};

const LIST_FORMAT = new Intl.ListFormat("es", { style: "long", type: "conjunction" });

/**
 * Los faltantes de la orden, en el orden del backend. `null` (su estatus ya no
 * se confirma), `[]` (se puede confirmar) o el campo ausente (respuesta sin él)
 * dan `[]`: nada que avisar ni que bloquear.
 */
export const pendingAuthorizationItems = (
  faltantes: readonly FaltanteAutorizar[] | null | undefined,
): readonly FaltanteAutorizar[] => (Array.isArray(faltantes) ? faltantes : []);

/**
 * Etiquetas de los faltantes, en el orden del backend. Un valor que esta
 * versión del front no conoce sale con su nombre crudo: mejor eso que ocultar
 * un requisito que `aceptar/` sí va a exigir.
 */
export const faltanteAutorizarLabels = (
  faltantes: readonly FaltanteAutorizar[] | null | undefined,
): string[] =>
  pendingAuthorizationItems(faltantes).map(
    (faltante) => FALTANTE_AUTORIZAR_LABEL[faltante] ?? String(faltante),
  );

/**
 * Motivo por el que "Confirmar" está deshabilitado ("Falta almacén destino y
 * tipo de cambio."), o `undefined` si no hay que bloquearlo: `[]`, `null` o el
 * campo ausente conservan el comportamiento de siempre (el 400 de `aceptar/`
 * sigue de respaldo).
 */
export const confirmBlockedReason = (
  faltantes: readonly FaltanteAutorizar[] | null | undefined,
): string | undefined => {
  const labels = faltanteAutorizarLabels(faltantes);
  return labels.length ? `Falta ${LIST_FORMAT.format(labels)}.` : undefined;
};
