import type { Metadata } from "next";
import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import { ReflectiveOrdersView } from "@/src/features/reflective-orders/components/ReflectiveOrdersView";

export const metadata: Metadata = {
  title: "Órdenes de Reflejante | Producción | ERP",
};

// Página de Órdenes de Reflejante — módulo de manufactura
export default function ReflectiveOrdersPage() {
  // La pestaña (`?tab=`) y la tabla en modo servidor leen su estado de la URL
  // con `useSearchParams`, que requiere un límite de Suspense.
  return (
    <Suspense fallback={<Loader className="py-20" title="Cargando órdenes de reflejante..." />}>
      <ReflectiveOrdersView />
    </Suspense>
  );
}
