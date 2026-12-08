import type { Metadata } from "next";
import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import { ProductionOrderList } from "@/src/features/production-orders/components/ProductionOrderList";

export const metadata: Metadata = {
  title: "Órdenes de Producción | Producción | ERP",
};

// Página de Órdenes de Producción — módulo de manufactura
export default function ProductionOrdersPage() {
  // La pestaña (`?tab=`) y la tabla en modo servidor leen su estado de la URL
  // con `useSearchParams`, que requiere un límite de Suspense.
  return (
    <Suspense fallback={<Loader className="py-20" title="Cargando órdenes de producción..." />}>
      <ProductionOrderList />
    </Suspense>
  );
}
