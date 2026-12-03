/**
 * ¿Se puede pasar del Paso 1 ("Factura") al 2 ("Importes")? Con la lista de CxC
 * sin error, la elegida presente en ella (`resolveSelectedCuenta`, `src/utils/documentSelection.ts`) y elegible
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
  /** La fila vigente de la elegida (`resolveSelectedCuenta`, `src/utils/documentSelection.ts`). */
  cuenta: object | null;
  /** La lista de CxC no cargó o su refresco falló. */
  listError: boolean;
  selectionBlockReason: string | null;
  draftBlockReason: string | null;
}): boolean =>
  cuenta !== null && !listError && selectionBlockReason === null && draftBlockReason === null;
