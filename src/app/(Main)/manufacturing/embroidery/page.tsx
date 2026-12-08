import type { Metadata } from "next";
import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import { EmbroideryView } from "@/src/features/embroidery/components/EmbroideryView";

export const metadata: Metadata = {
  title: "Órdenes de Bordado | Producción | ERP",
};

// Página de Órdenes de Bordado — módulo de manufactura
export default function EmbroideryPage() {
  // La pestaña (`?tab=`) y la tabla en modo servidor leen su estado de la URL
  // con `useSearchParams`, que requiere un límite de Suspense.
  return (
    <Suspense fallback={<Loader className="py-20" title="Cargando órdenes de bordado..." />}>
      <EmbroideryView />
    </Suspense>
  );
}
