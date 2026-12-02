"use client";

import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import { useBackendToday } from "@/src/hooks/useBackendToday";
import { AccountsReceivableStats } from "./AccountsReceivableStats";
import { AccountsReceivableList } from "./AccountsReceivableList";

/**
 * Pantalla de CxC: calcula HOY (el día del backend, `useBackendToday`) UNA sola
 * vez y lo comparte entre los indicadores, la tabla, la antigüedad y el detalle,
 * así que todos cambian de día en el mismo render. La lista va en `Suspense`
 * porque sus filtros viven en la URL (`useSearchParams`).
 */
export function AccountsReceivableView() {
  const today = useBackendToday();

  return (
    <>
      <div className="shrink-0">
        <AccountsReceivableStats today={today} />
      </div>

      <Suspense fallback={<Loader className="py-20" title="Cargando cuentas por cobrar..." />}>
        <AccountsReceivableList today={today} />
      </Suspense>
    </>
  );
}
