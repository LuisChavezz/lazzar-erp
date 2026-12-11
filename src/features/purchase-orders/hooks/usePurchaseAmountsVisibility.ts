"use client";

import { PROCUREMENT_KPI_STALE_TIME } from "@/src/constants/queryCache";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { canSeeKpiAmounts } from "@/src/utils/kpiAmounts";
import { purchaseOrderKpisQueryKey } from "../constants/purchaseOrderKpis";
import { getPurchaseOrderKpis } from "../services/actions";

/**
 * ¿Ve el usuario los importes de compras (regla de compras,
 * `puede_ver_contabilidad`)? Para pantallas cuyo endpoint aún no manda su
 * propia bandera (devoluciones a proveedor, necesidades: EC-1087).
 *
 * La sesión no lleva las claves de departamento que deciden la regla, así que
 * se lee `puede_ver_importes` de `GET /compras/ordenes/kpis/`: no exige código
 * de permiso (cualquier rol de WMS o Compras lo lee) y comparte llave y caché con
 * `usePurchaseOrderKpis`. Falla cerrado: si falla o sin `true` explícito,
 * `canSeeAmounts` es `false`. Sin toast: un fallo aquí solo deja los importes
 * ocultos.
 *
 * `isResolved` distingue "cargando" de "sin permiso": quien no deba decidir con
 * la bandera a medio cargar (el listado de devoluciones, su PDF) espera a que
 * llegue o a que la consulta falle (EC-1087).
 */
export const usePurchaseAmountsVisibility = (): { canSeeAmounts: boolean; isResolved: boolean } => {
  const { data, hasLoaded, isInitialError } = useGuardedQuery(
    {
      queryKey: purchaseOrderKpisQueryKey,
      queryFn: () => getPurchaseOrderKpis(),
      staleTime: PROCUREMENT_KPI_STALE_TIME,
    },
    { toastId: "purchase-amounts-visibility-refetch-error", silent: true },
  );
  return { canSeeAmounts: canSeeKpiAmounts(data?.puede_ver_importes), isResolved: hasLoaded || isInitialError };
};
