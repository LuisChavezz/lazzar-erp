import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import { AccountingCustomerList } from "@/src/features/accounting-customers/components/AccountingCustomerList";

/** `Suspense` porque el estatus del listado vive en la URL (`useSearchParams`). */
export default function AccountingCustomersPage() {
  return (
    <Suspense fallback={<Loader className="py-20" title="Cargando clientes..." />}>
      <AccountingCustomerList />
    </Suspense>
  );
}
