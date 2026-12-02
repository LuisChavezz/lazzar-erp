import { mutationOptions, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { isActionOutcomeUnknown } from "@/src/utils/actionOutcome";
import { contabilizarPoliza } from "../services/actions";
import { parsePolizaError, polizaErrorToastMessage } from "../utils/parsePolizaError";
import { refreshPoliza, writePolizaState } from "./polizaQueryCache";

const FALLBACK = "Error al contabilizar la póliza";

/** Aviso de una contabilización sin respuesta. Repetirla es seguro: el backend no hace nada si ya lo está. */
export const POLIZA_POST_UNCONFIRMED_MESSAGE =
  "No se recibió respuesta del servidor: no se pudo confirmar si la póliza se contabilizó. Revisa su estatus actualizado antes de volver a intentarlo.";

/** Llave de la contabilización: `usePendingPolizaIds` lee de ella las pólizas en vuelo. */
export const contabilizarPolizaMutationKey = ["contabilizar-poliza"] as const;

/**
 * Contabiliza una póliza: `POST /finanzas/polizas/{id}/contabilizar/`.
 *
 * ES LA ÚNICA VÍA: el backend ignora un `estatus` escrito en el alta o en un
 * PATCH (solo lectura desde nucleo-erp #935), así que contabilizar siempre pasa
 * por `PolizaService.validar_suma_cero`. Ver `services/actions.ts`.
 *
 * SIN actualización optimista: es la operación que CIERRA el asiento, y el
 * backend la rechaza por una condición de negocio real (que los cargos no
 * igualen a los abonos). Se espera al servidor y, ya confirmada, se escribe su
 * `estatus` en cada lista y en el detalle ANTES de releer (EC-927): si la
 * relectura falla, la fila no vuelve a ofrecer la acción.
 *
 * Sin respuesta (`isActionOutcomeUnknown`) pudo aplicarse: no se dice que falló,
 * y la relectura muestra cómo quedó.
 *
 * Los demás errores se normalizan con `parsePolizaError` (no `extractErrorMessage`): el
 * 400 del descuadre llega como `{"poliza_detalles": ["La suma de cargos (X) debe
 * ser igual a la suma de abonos (Y)."]}`, que `extractErrorMessage` no
 * desenvuelve.
 */
export const contabilizarPolizaMutationOptions = (queryClient: QueryClient) =>
  mutationOptions({
    mutationKey: contabilizarPolizaMutationKey,
    mutationFn: (id: number) => contabilizarPoliza(id),
    onSuccess: async (result, id) => {
      await writePolizaState(queryClient, id, result);
      toast.success("Póliza contabilizada correctamente");
    },
    onError: (error) => {
      console.error(error);
      toast.error(
        isActionOutcomeUnknown(error)
          ? POLIZA_POST_UNCONFIRMED_MESSAGE
          : polizaErrorToastMessage(parsePolizaError(error, `${FALLBACK}.`), FALLBACK),
      );
    },
    // Se devuelve la promesa para que la mutación siga "pending" hasta que la
    // relectura termine: la confirmación (con `closeOnConfirm={false}`) se
    // cierra ahí, cuando la fila ya muestra el resultado.
    onSettled: (_result, _error, id) => refreshPoliza(queryClient, id),
  });

/** Hook de `contabilizarPolizaMutationOptions` (ahí el detalle). */
export const useContabilizarPoliza = () => {
  const queryClient = useQueryClient();
  return useMutation(contabilizarPolizaMutationOptions(queryClient));
};
