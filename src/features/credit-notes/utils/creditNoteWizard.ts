/**
 * ¿Se puede pasar del Paso 1 ("Factura") al 2 ("Importes")? Con una cuenta por
 * cobrar elegida que se pueda elegir (`getCreditNoteCxcSelectionBlockReason`) y
 * cuya factura, leída fresca, admita al menos el borrador (`draftBlockReason`
 * de `getCreditNoteInvoiceGate`). Lo que solo bloquea la EMISIÓN (factura sin
 * timbrado confirmado, lectura en curso o fallida) no impide avanzar: el Paso 2
 * deja guardar el borrador y deshabilita "Emitir nota" con su motivo.
 */
export const canContinueFromInvoiceStep = ({
  hasCuenta,
  selectionBlockReason,
  draftBlockReason,
}: {
  hasCuenta: boolean;
  selectionBlockReason: string | null;
  draftBlockReason: string | null;
}): boolean => hasCuenta && selectionBlockReason === null && draftBlockReason === null;
