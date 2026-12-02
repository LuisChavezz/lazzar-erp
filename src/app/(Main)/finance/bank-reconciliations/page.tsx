import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import { BankReconciliationView } from "@/src/features/bank-reconciliations/components/BankReconciliationView";

/**
 * Conciliaciones bancarias. Sin regla propia de permisos: la cubre el catch-all
 * `/finance` → `R-CONTABILIDAD`. `Suspense` porque los filtros del listado viven
 * en la URL (`useSearchParams`).
 */
export default function BankReconciliationsPage() {
  return (
    <Suspense
      fallback={
        <Loader
          className="py-20"
          title="Cargando conciliaciones bancarias..."
        />
      }
    >
      <BankReconciliationView />
    </Suspense>
  );
}
