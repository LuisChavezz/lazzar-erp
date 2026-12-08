import type { Metadata } from "next";
import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import { SpecialOrdersView } from "@/src/features/special-orders/components/SpecialOrdersView";

export const metadata: Metadata = {
  title: "Fabricación Especial | Producción | ERP",
};

// Página de Pedidos especiales — módulo de manufactura
export default function SpecialOrdersPage() {
  return (
    <div className="w-full h-[calc(100dvh-13rem)] min-h-0">
      {/* La pestaña (`?tab=`) y la tabla en modo servidor leen su estado de la
          URL con `useSearchParams`, que requiere un límite de Suspense. */}
      <Suspense fallback={<Loader className="py-20" title="Cargando pedidos especiales..." />}>
        <SpecialOrdersView />
      </Suspense>
    </div>
  );
}
