import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import PaymentList from "@/src/features/payments/components/PaymentList";

/** `Suspense` porque los filtros del listado viven en la URL (`useSearchParams`). */
export default function PaymentsPage() {
  return (
    <Suspense fallback={<Loader className="py-20" title="Cargando pagos..." />}>
      <PaymentList />
    </Suspense>
  );
}
