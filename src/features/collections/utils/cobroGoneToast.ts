import toast from "react-hot-toast";

const COBRO_GONE_TOAST_ID = "cobro-gone";

/**
 * Avisa que el cobro ya no se puede leer (`404`). Lo dicen el listado, al cerrar
 * sus diálogos, y el guardado, que puede terminar ya fuera de Cobros: con el mismo
 * id, el segundo reemplaza al primero.
 */
export const toastCobroGone = (label: string) =>
  toast.error(`El cobro ${label} ya no existe o no tienes acceso a él.`, { id: COBRO_GONE_TOAST_ID });

/** Lo quita: una lectura posterior sí encontró el cobro. */
export const dismissCobroGoneToast = () => toast.dismiss(COBRO_GONE_TOAST_ID);
