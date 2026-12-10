import { keepPreviousData } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { getPreOrderStatusSummary } from "../services/actions";
import { preOrdersResumenKey } from "../constants/preOrdersQueryKeys";

/**
 * Conteos de `resumen-estatus/` con `params` (los criterios de la tabla sin
 * orden). Sin criterios es la MISMA entrada que lee el badge del menú lateral
 * (`["pre-orders", "resumen-estatus", {}]`): badge y pestaña Urgentes cuentan
 * igual.
 *
 * Módulo propio y no junto a `usePreOrdersTable`: el badge del menú lateral se
 * carga en todas las rutas de (Main), y compartir archivo con la bandeja metía
 * `useServerTable` y sus utilidades en el shell (EC-1050).
 */
export const usePreOrderStatusSummary = (
  params: Readonly<Record<string, string>>,
  options: { enabled?: boolean; staleTime?: number } = {},
) =>
  useGuardedQuery(
    {
      queryKey: preOrdersResumenKey(params),
      queryFn: () => getPreOrderStatusSummary(params),
      placeholderData: keepPreviousData,
      enabled: options.enabled ?? true,
      staleTime: options.staleTime ?? 0,
      refetchOnWindowFocus: true,
    },
    { toastId: "pre-orders-resumen-refetch-error" },
  );
