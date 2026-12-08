import type { Metadata } from "next";
import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import { PreOrdersView } from "@/src/features/pre-orders/components/PreOrdersView";

export const metadata: Metadata = {
  title: "Pre-órdenes | Producción | ERP",
};

// Bandeja de pre-órdenes: almacén valida, compras surte, producción crea la OP.
export default function PreOrdersPage() {
  return (
    <div className="w-full h-[calc(100dvh-13rem)] min-h-0">
      {/* La pestaña (`?tab=`) y la tabla en modo servidor leen su estado de la
          URL con `useSearchParams`, que requiere un límite de Suspense. */}
      <Suspense fallback={<Loader className="py-20" title="Cargando pre-órdenes..." />}>
        <PreOrdersView />
      </Suspense>
    </div>
  );
}
