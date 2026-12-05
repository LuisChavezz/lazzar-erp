import type { StaleRowDialogMessages } from "@/src/utils/staleRowDialogNotice";
import { getEstadoCapacitacionLabel } from "../constants/trainingChoices";
import { catalogText } from "@/src/utils/catalogText";

/**
 * Texto del `estado` para la búsqueda global: la etiqueta del catálogo o el
 * código crudo, lo mismo que pinta su badge y que rotula su opción de filtro.
 */
export const getTrainingEstadoText = (estado: string | null | undefined): string =>
  catalogText(getEstadoCapacitacionLabel(estado), estado);

/**
 * Aviso del diálogo de eliminar que se cerró porque la capacitación ya no
 * está. Sin `activoChanged`: la capacitación no tiene baja lógica (el DELETE
 * es físico), así que solo cuenta que desaparezca.
 */
export const TRAINING_STALE_MESSAGES: StaleRowDialogMessages = {
  gone: "La capacitación ya no existe. Se actualizó el listado.",
};
