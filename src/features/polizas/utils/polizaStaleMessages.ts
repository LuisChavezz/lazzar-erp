import type { PolizaEstatus } from "../interfaces/poliza.interface";

/** Acciones de fila que se confirman en un diálogo. */
export type PolizaActionType = "post" | "cancel" | "delete";

export const POLIZA_GONE_MESSAGE = "La póliza ya no está disponible. Se actualizó el listado.";

/** Contabilizar y eliminar solo aplican a un `Borrador`: cualquier otro estatus las descarta. */
const draftOnlyMessage = (accion: string) => (estatus: PolizaEstatus) =>
  `La póliza ya está ${estatus.toLowerCase()}; ya no se puede ${accion}. Se actualizó el listado.`;

/**
 * Por qué ya no procede una acción, según el estatus que tiene AHORA la póliza
 * (otra persona la contabilizó o la canceló). Nunca invitan a repetir una acción
 * que ya no aplica. Los comparten el aviso que cierra la confirmación y la
 * lectura previa a cancelar o eliminar (`requireUnchangedPoliza`).
 *
 * Cancelar aplica a un `Borrador` y a una `Contabilizada`, pero con efectos
 * distintos: si se contabilizó con la confirmación abierta, cancelar ahora
 * generaría una contrapóliza que el texto abierto no anunciaba.
 */
export const POLIZA_STATUS_CHANGED_MESSAGES: Record<
  PolizaActionType,
  (estatus: PolizaEstatus) => string
> = {
  post: draftOnlyMessage("contabilizar"),
  delete: draftOnlyMessage("eliminar"),
  cancel: (estatus) =>
    estatus === "Contabilizada"
      ? "La póliza se contabilizó mientras confirmabas: cancelarla ahora generaría una contrapóliza. Se actualizó el listado."
      : `La póliza ya está ${estatus.toLowerCase()}; ya no se puede cancelar. Se actualizó el listado.`,
};
