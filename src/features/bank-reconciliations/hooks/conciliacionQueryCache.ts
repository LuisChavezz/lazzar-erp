import type { QueryClient } from "@tanstack/react-query";
import { FINANCE_CANCELLED_FIELDS } from "@/src/features/finance-cancellation/utils/financeCancelAction";
import {
  mergeCachedRecord,
  patchCachedRowById,
  pickPresentFields,
} from "@/src/utils/cachedRows";
import type { ConciliacionBancaria } from "../interfaces/bank-reconciliation.interface";
import { conciliacionDetailKey } from "./conciliacionDetailOptions";
import { CONCILIACIONES_KEY_ROOT } from "./useConciliaciones";

/**
 * Campos de ESTADO que cerrar y cancelar devuelven (mismo serializer que la
 * fila): el estatus y los datos de la cancelación. Nunca los saldos.
 */
const CONCILIACION_STATE_FIELDS: readonly (keyof ConciliacionBancaria &
  string)[] = FINANCE_CANCELLED_FIELDS;

/**
 * Escribe el estado que trae `result` (la respuesta de cerrar o cancelar) en
 * cada variante del listado y en el detalle en caché, ANTES de invalidar
 * (EC-927): si la relectura falla, la fila y el detalle abierto no se quedan
 * con el estatus viejo ofreciendo otra vez la acción. Mismo molde que
 * `writePolizaState`. Nunca lanza.
 */
export const writeConciliacionState = async (
  queryClient: QueryClient,
  conciliacionId: number,
  result: unknown,
) => {
  const values = pickPresentFields<ConciliacionBancaria>(
    result,
    CONCILIACION_STATE_FIELDS,
  );
  if (Object.keys(values).length === 0) return;
  await patchCachedRowById<ConciliacionBancaria>(
    queryClient,
    CONCILIACIONES_KEY_ROOT,
    conciliacionId,
    (row) => ({ ...row, ...values }),
  );
  await mergeCachedRecord(
    queryClient,
    conciliacionDetailKey(conciliacionId),
    conciliacionId,
    values,
  );
};
