import type { QueryClient } from "@tanstack/react-query";
import { FINANCE_CANCELLED_FIELDS } from "@/src/features/finance-cancellation/utils/financeCancelAction";
import { rereadQueries } from "@/src/utils/rereadQueries";
import { mergeCachedRecord, patchCachedRowById, pickPresentFields } from "@/src/utils/cachedRows";
import type { Poliza } from "../interfaces/poliza.interface";
import { getPolizas } from "../services/actions";
import { polizaDetailKey } from "./polizaDetailOptions";

/**
 * Las pólizas en caché: cada variante del listado (`["polizas", "list",
 * filtros]`, un arreglo de filas) y el detalle abierto (`polizaDetailKey`). Las
 * respuestas de las escrituras NO traen `origen_folio` ni
 * `usuario_creacion_nombre`, así que nunca reemplazan una fila: solo se escriben
 * los campos de estado.
 */
const POLIZA_STATE_FIELDS: readonly (keyof Poliza & string)[] = FINANCE_CANCELLED_FIELDS;

/**
 * Escribe el estado que trae `result` (la respuesta de una acción o una lectura
 * reciente) en cada lista y en el detalle, para que la póliza no quede con el
 * estado viejo si la relectura que sigue falla (EC-927). Cancela antes lo que
 * esté en vuelo, que es anterior: después hay que llamar a `refreshPoliza`.
 */
export const writePolizaState = async (queryClient: QueryClient, polizaId: number, result: unknown) => {
  const values = pickPresentFields<Poliza>(result, POLIZA_STATE_FIELDS);
  if (Object.keys(values).length === 0) return;
  await patchCachedRowById<Poliza>(queryClient, ["polizas"], polizaId, (row) => ({ ...row, ...values }));
  await mergeCachedRecord(queryClient, polizaDetailKey(polizaId), polizaId, values);
};

/**
 * Relee TODAS las variantes del listado, también un filtro que sigue en su
 * PRIMERA carga: `invalidateQueries` sola no la reinicia (espera a la que ya
 * está en vuelo, que pudo salir antes del cambio). Mismo caso que
 * `refreshPagoLists`. Una variante ya cargada conserva sus filas mientras se
 * relee.
 */
export const refreshPolizaLists = async (queryClient: QueryClient) => {
  await queryClient.cancelQueries({ queryKey: ["polizas"] });
  await queryClient.invalidateQueries({ queryKey: ["polizas"] });
};

/**
 * Tras un alta que se quedó sin respuesta: lee la lista completa, donde se vería
 * la póliza, la devuelve y RECHAZA si falla. Las demás variantes se releen
 * aparte, con cualquier resultado.
 */
export const rereadPolizasAfterLostResponse = async (queryClient: QueryClient): Promise<Poliza[]> => {
  let polizas: Poliza[] = [];
  try {
    await rereadQueries(queryClient, [
      {
        queryKey: ["polizas", "list", {}],
        read: async () => {
          polizas = await getPolizas();
          return polizas;
        },
      },
    ]);
    return polizas;
  } finally {
    void refreshPolizaLists(queryClient);
  }
};

/**
 * Relee las listas y el detalle de una póliza. No se usa tras ELIMINARLA: su
 * detalle respondería `404`.
 */
export const refreshPoliza = async (queryClient: QueryClient, polizaId: number) => {
  const queryKey = polizaDetailKey(polizaId);
  const refreshDetail = async () => {
    await queryClient.cancelQueries({ queryKey });
    await queryClient.invalidateQueries({ queryKey });
  };
  await Promise.all([refreshPolizaLists(queryClient), refreshDetail()]);
};
