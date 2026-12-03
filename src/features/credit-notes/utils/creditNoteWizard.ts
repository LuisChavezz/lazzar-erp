/**
 * La cuenta por cobrar elegida TAL COMO VIENE en la lista vigente (por
 * `factura_id`), o `null` si la lista ya no la trae (se quedó sin saldo, se
 * canceló) o no hay elección. Es la fila que decide si se avanza y la que llega
 * al Paso 2: su `saldo` (el techo del total) y sus banderas del CFDI son los de
 * la última lectura, no los del momento en que se eligió.
 */
export const resolveSelectedCuenta = <T extends { factura_id: number }>(
  cuentas: readonly T[],
  facturaId: number | null | undefined,
): T | null =>
  facturaId == null ? null : (cuentas.find((cuenta) => cuenta.factura_id === facturaId) ?? null);

/**
 * ¿Se puede pasar del Paso 1 ("Factura") al 2 ("Importes")? Con la lista de CxC
 * sin error, la elegida presente en ella (`resolveSelectedCuenta`) y elegible
 * (`getCreditNoteCxcSelectionBlockReason`), y su factura, leída fresca,
 * admitiendo al menos el borrador (`draftBlockReason` de
 * `getCreditNoteInvoiceGate`). Lo que solo bloquea la EMISIÓN (factura sin
 * timbrado confirmado, lectura en curso o fallida) no impide avanzar: el Paso 2
 * deja guardar el borrador y deshabilita "Emitir nota" con su motivo.
 */
export const canContinueFromInvoiceStep = ({
  cuenta,
  listError,
  selectionBlockReason,
  draftBlockReason,
}: {
  /** La fila vigente de la elegida (`resolveSelectedCuenta`). */
  cuenta: object | null;
  /** La lista de CxC no cargó o su refresco falló. */
  listError: boolean;
  selectionBlockReason: string | null;
  draftBlockReason: string | null;
}): boolean =>
  cuenta !== null && !listError && selectionBlockReason === null && draftBlockReason === null;
