import type { StaleRowDialogMessages } from "@/src/utils/staleRowDialogNotice";
/** Avisos del diálogo de desactivar que se cerró por un cambio externo. */
export const AREA_STALE_MESSAGES: Required<StaleRowDialogMessages> = {
  gone: "El área ya no existe. Se actualizó el listado.",
  activoChanged: (activo) =>
    `El área cambió de estatus: ya está ${activo ? "activa" : "inactiva"}. Se actualizó el listado.`,
};
