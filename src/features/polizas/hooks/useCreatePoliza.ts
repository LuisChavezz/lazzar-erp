import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { isActionOutcomeUnknown } from "@/src/utils/actionOutcome";
import { createPoliza } from "../services/actions";
import { refreshPolizaLists } from "./polizaQueryCache";
import {
  parsePolizaError,
  polizaErrorToastMessage,
  type ParsedPolizaError,
} from "../utils/parsePolizaError";

const FALLBACK = "Error al registrar la póliza";

/**
 * Aviso de un alta sin respuesta: repetirla podría duplicar la póliza (cada alta
 * toma un folio nuevo de la serie). El formulario busca enseguida el borrador en la lista COMPLETA
 * (`usePolizaCreateRecovery`): no se manda al usuario a buscarlo en una tabla
 * que puede estar filtrada por fechas.
 */
export const POLIZA_CREATE_UNCONFIRMED_MESSAGE =
  "No se recibió respuesta del servidor: la póliza pudo haberse guardado como borrador. Se está revisando la lista completa de pólizas, sin filtros, antes de permitir otro envío.";

/** La lista completa respondió y no trae el borrador enviado. */
export const POLIZA_CREATE_NOT_SAVED_MESSAGE =
  "No se recibió respuesta del servidor, pero la póliza no aparece en la lista completa de pólizas: no se guardó. Puedes volver a enviarla.";

/** Error del alta ya normalizado. */
export interface ParsedCreatePolizaError extends ParsedPolizaError {
  /**
   * El backend no respondió (`isActionOutcomeUnknown`): la póliza pudo haberse
   * guardado. NO se puede afirmar que no se registró nada.
   */
  unconfirmed?: boolean;
}

export const parseCreatePolizaError = (error: unknown): ParsedCreatePolizaError =>
  isActionOutcomeUnknown(error)
    ? {
        unconfirmed: true,
        formError: POLIZA_CREATE_UNCONFIRMED_MESSAGE,
        fieldErrors: {},
        lineErrors: {},
        messages: [POLIZA_CREATE_UNCONFIRMED_MESSAGE],
      }
    : parsePolizaError(error, `${FALLBACK}.`);

/**
 * Mutación de alta de póliza. `onServerError` recibe el error ya normalizado
 * para que el formulario lo reparta entre el banner de "todo o nada", los campos
 * de cabecera y los movimientos.
 *
 * Relee SOLO las listas de pólizas (`refreshPolizaLists`: la respuesta no trae el
 * responsable, así que no se inserta). A diferencia del alta de una nota de
 * crédito o de un pago, crear una póliza no mueve ningún saldo: no hay CxC ni CxP
 * que refrescar. La póliza nace en `Borrador` (ver `buildPolizaPayload`) y ni
 * siquiera contabilizarla toca otra cosa que su propio `estatus`.
 *
 * El toast NO promete que la póliza esté contabilizada: el POST solo crea el
 * borrador. Cuando el usuario pulsó "Contabilizar", el formulario encadena la
 * acción y es ella la que anuncia el resultado (ver `usePolizaForm`).
 */
export const useCreatePoliza = (
  onServerError?: (parsed: ParsedCreatePolizaError) => void,
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createPoliza,
    onSuccess: () => {
      void refreshPolizaLists(queryClient);
    },
    onError: (error) => {
      const parsed = parseCreatePolizaError(error);
      onServerError?.(parsed);
      toast.error(polizaErrorToastMessage(parsed, FALLBACK));
    },
  });
};
