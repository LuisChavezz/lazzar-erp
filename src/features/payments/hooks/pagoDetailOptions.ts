import { queryOptions } from "@tanstack/react-query";
import { getPago } from "../services/actions";

/**
 * Un pago por id, para los diálogos del listado (`useDialogRecord`). Mismo molde
 * que `notaCreditoDetailOptions`:
 *
 * - Llave propia (`["pago-detail", id]`) y NO bajo `["pagos"]`, el prefijo que
 *   las mutaciones cancelan, reescriben e invalidan. Cancelar sí escribe e
 *   invalida esta llave.
 * - Datos frescos en cada apertura (`staleTime: 0` + `refetchOnMount:
 *   "always"`): el pago pudo cancelarse en otra pantalla o sesión. `gcTime: 0`
 *   suelta la caché al cerrar.
 *
 * `id` en `null` mantiene la consulta apagada. El PDF no pasa por aquí: pide su
 * propio retrieve (`pagoPdfSource`).
 */
export const pagoDetailOptions = (id: number | null) =>
  queryOptions({
    queryKey: ["pago-detail", id],
    queryFn: () => getPago(id as number),
    enabled: id !== null && id > 0,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: "always",
  });
