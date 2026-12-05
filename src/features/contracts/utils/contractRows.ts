import type { StaleRowDialogMessages } from "@/src/utils/staleRowDialogNotice";
import { getEstadoContratoLabel, getTipoContratoLabel } from "../constants/contractChoices";
import { catalogText } from "@/src/utils/catalogText";

/**
 * Texto del `tipo` en la celda (y en la búsqueda y el orden): la etiqueta del
 * catálogo o, si el backend manda un código que el catálogo no conoce, el
 * código crudo — el mismo texto que su opción de filtro. "—" sin valor.
 */
export const getContractTipoText = (tipo: string | null | undefined): string =>
  catalogText(getTipoContratoLabel(tipo), tipo);

/**
 * Texto del `estado` de negocio para la búsqueda y el orden: la etiqueta del
 * catálogo o el código crudo. Es lo mismo que pinta su badge (`StatusBadge`
 * cae al código crudo cuando no tiene entrada) y lo que rotula su opción de
 * filtro.
 */
export const getContractEstadoText = (estado: string | null | undefined): string =>
  catalogText(getEstadoContratoLabel(estado), estado);

/** Avisos del diálogo de desactivar que se cerró por un cambio externo. */
export const CONTRACT_STALE_MESSAGES: Required<StaleRowDialogMessages> = {
  gone: "El contrato ya no existe. Se actualizó el listado.",
  activoChanged: (activo) =>
    `El registro del contrato cambió: ya está ${activo ? "activo" : "inactivo"}. Se actualizó el listado.`,
};
