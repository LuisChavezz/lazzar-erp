import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import AccountsPayableList from "@/src/features/accounts-payable/components/AccountsPayableList";

/** `Suspense` porque los filtros del listado viven en la URL (`useSearchParams`). */
export default function AccountsPayablePage() {
  return (
    <Suspense fallback={<Loader className="py-20" title="Cargando cuentas por pagar..." />}>
      <AccountsPayableList />
    </Suspense>
  );
}
