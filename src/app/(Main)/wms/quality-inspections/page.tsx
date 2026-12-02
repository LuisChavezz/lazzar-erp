import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import { QualityInspectionView } from "@/src/features/quality-inspections/components/QualityInspectionView";

export default function QualityInspections() {
  return (
    <div className="w-full h-[44rem]">
      {/* La pestaña (`?tab=`) y la tabla en modo servidor leen su estado de la
          URL con `useSearchParams`, que requiere un límite de Suspense. */}
      <Suspense fallback={<Loader className="py-20" title="Cargando calidad..." />}>
        <QualityInspectionView />
      </Suspense>
    </div>
  );
}
