/** Lo que el diálogo necesita saber de la captura del Paso 2 antes de salir. */
export interface PackingCaptureState {
  /** Hay cambios del usuario que se perderían (el autollenado no cuenta). */
  isDirty: boolean;
  /** El envío está en curso: no se puede salir. */
  isPending: boolean;
}

export const PACKING_CAPTURE_CLEAN: PackingCaptureState = { isDirty: false, isPending: false };
