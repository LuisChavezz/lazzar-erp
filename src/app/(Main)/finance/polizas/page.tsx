import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import PolizaList from "@/src/features/polizas/components/PolizaList";

/** `Suspense` porque los filtros del listado viven en la URL (`useSearchParams`). */
export default function PolizasPage() {
  return (
    <Suspense fallback={<Loader className="py-20" title="Cargando pólizas..." />}>
      <PolizaList />
    </Suspense>
  );
}
