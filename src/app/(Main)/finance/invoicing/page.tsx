import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import { InvoiceStats } from "@/src/features/invoicing/components/InvoiceStats";
import { InvoiceList } from "@/src/features/invoicing/components/InvoiceList";

/** `Suspense` porque los filtros del listado viven en la URL (`useSearchParams`). */
export default function InvoicePage() {
  return (
    <div className="w-full flex flex-col space-y-6">
      <div className="shrink-0">
        <InvoiceStats />
      </div>

      <Suspense fallback={<Loader className="py-20" title="Cargando facturas..." />}>
        <InvoiceList />
      </Suspense>
    </div>
  );
}
