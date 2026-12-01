import { queryOptions } from "@tanstack/react-query";
import { getCobro } from "../services/actions";

/** Llave del detalle de un cobro. Fuera de `["cobros"]`, el prefijo de las listas. */
export const cobroDetailKey = (id: number | null) => ["cobro-detail", id] as const;

/** Aviso de una relectura fallida: uno solo, aunque la lean dos diálogos. */
export const COBRO_DIALOG_TOAST_ID = "cobro-dialog-refetch-error";

/**
 * Un cobro por id, para los diálogos del listado (`useDialogRecord`). Mismo
 * molde que `pagoDetailOptions`:
 *
 * - Llave propia (`cobroDetailKey`) y NO bajo `["cobros"]`, el prefijo que las
 *   mutaciones cancelan, reescriben e invalidan. Las acciones sí escriben e
 *   invalidan esta llave.
 * - Datos frescos en cada apertura (`staleTime: 0` + `refetchOnMount:
 *   "always"`): el cobro pudo cambiar en otra pantalla o sesión. `gcTime: 0`
 *   suelta la caché al cerrar.
 *
 * `id` en `null` mantiene la consulta apagada. El PDF no pasa por aquí: pide su
 * propio retrieve (`cobroPdfSource`).
 */
export const cobroDetailOptions = (id: number | null) =>
  queryOptions({
    queryKey: cobroDetailKey(id),
    queryFn: () => getCobro(id as number),
    enabled: id !== null && id > 0,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: "always",
  });
