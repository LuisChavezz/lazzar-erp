import type { Metadata } from "next";
import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import { CorteMangaOrdersView } from "@/src/features/corte-manga/components/CorteMangaOrdersView";

export const metadata: Metadata = {
  title: "Órdenes de Corte de Manga | Producción | ERP",
};

// Página de Órdenes de Corte de Manga — módulo de manufactura
export default function CorteMangaOrdersPage() {
  // La pestaña (`?tab=`) y la tabla en modo servidor leen su estado de la URL
  // con `useSearchParams`, que requiere un límite de Suspense.
  return (
    <Suspense fallback={<Loader className="py-20" title="Cargando órdenes de corte de manga..." />}>
      <CorteMangaOrdersView />
    </Suspense>
  );
}
