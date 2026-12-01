import { queryOptions } from "@tanstack/react-query";
import { getPoliza } from "../services/actions";

/** Llave del detalle de una póliza. Fuera de `["polizas"]`, el prefijo de las listas. */
export const polizaDetailKey = (id: number | null) => ["poliza-detail", id] as const;

/**
 * Una póliza por id, para los diálogos del listado (`useDialogRecord`). Mismo
 * molde que `pagoDetailOptions`:
 *
 * - Llave propia (`polizaDetailKey`) y NO bajo `["polizas"]`, el prefijo que las
 *   mutaciones (también las de otros módulos) cancelan, reescriben e invalidan.
 *   Contabilizar y cancelar sí escriben e invalidan esta llave.
 * - Datos frescos en cada apertura (`staleTime: 0` + `refetchOnMount:
 *   "always"`): la póliza pudo cambiar en otra pantalla o sesión. `gcTime: 0`
 *   suelta la caché al cerrar.
 *
 * `id` en `null` mantiene la consulta apagada. El PDF no pasa por aquí: pide su
 * propio retrieve (`polizaPdfSource`).
 */
export const polizaDetailOptions = (id: number | null) =>
  queryOptions({
    queryKey: polizaDetailKey(id),
    queryFn: () => getPoliza(id as number),
    enabled: id !== null && id > 0,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: "always",
  });
