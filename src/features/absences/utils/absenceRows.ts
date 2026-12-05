import { getTipoAusenciaLabel } from "../constants/absenceChoices";
import { catalogText } from "@/src/utils/catalogText";

/**
 * Texto del `tipo` en la celda (y en la búsqueda y el orden): la etiqueta del
 * catálogo o, si el backend manda un código que el catálogo no conoce, el
 * código crudo — el mismo texto que su opción de filtro.
 */
export const getAbsenceTipoText = (tipo: string | null | undefined): string =>
  catalogText(getTipoAusenciaLabel(tipo), tipo);
