/**
 * Candado de sucursal de los asistentes de Pagos y Cobros (EC-1033). Un pago o
 * un cobro es de UNA sola sucursal, la de las facturas de sus líneas (EC-874):
 * el backend responde `400` en `sucursal` si se mezclan. Con `sucursal_id` en
 * CxP y CxC (nucleo-erp#1634) el selector lo impide antes, igual que el
 * candado de moneda: la primera elegida fija la sucursal y las de otra se ven
 * deshabilitadas con su motivo. El `400` sigue de red.
 */

/** La sucursal de un documento tal como la traen CxP y CxC. */
export interface ConSucursalId {
  sucursal_id?: number | null;
  sucursal_nombre?: string | null;
}

/** Sucursal a la que quedó fijado el documento: su id y su nombre para el motivo. */
export interface SucursalLock {
  id: number;
  nombre: string | null;
}

/**
 * Candado a partir de un documento: el de la PRIMERA elegida en el Paso 1 o el
 * de un borrador ya guardado. `null` sin documento o si el documento no tiene
 * sucursal (factura de otra empresa): el backend ignora las líneas sin
 * sucursal al comparar, así que no fijan nada.
 */
export const sucursalLockFrom = (
  documento: ConSucursalId | null | undefined,
): SucursalLock | null =>
  documento?.sucursal_id != null
    ? { id: documento.sucursal_id, nombre: documento.sucursal_nombre ?? null }
    : null;

/**
 * Motivo por el que `cuenta` no puede entrar en el `documento` ("pago" o
 * "cobro") fijado a `lock`, o `null`. Una cuenta sin sucursal no se bloquea
 * aquí (ver `sucursalLockFrom`). Sin el nombre del candado no se nombra la
 * sucursal de la fila, como hace el candado de moneda sin su código.
 */
export const getSucursalLockReason = (
  cuenta: ConSucursalId,
  lock: SucursalLock | null,
  documento: "pago" | "cobro",
): string | null => {
  if (lock === null || cuenta.sucursal_id == null || cuenta.sucursal_id === lock.id) return null;
  if (!lock.nombre) {
    return `Es de otra sucursal que el ${documento}: regístrala en otro ${documento}.`;
  }
  const own = cuenta.sucursal_nombre
    ? `Es de la sucursal ${cuenta.sucursal_nombre}`
    : "Es de otra sucursal";
  return `${own} y el ${documento} ya quedó en ${lock.nombre}: regístrala en otro ${documento}.`;
};
