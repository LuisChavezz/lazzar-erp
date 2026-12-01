
import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import { ReceiptView } from "@/src/features/receipts/components/ReceiptView";

export default function Receipts() {
  return (
    <div className="w-full h-[44rem]">
      {/* La pestaña (`?tab=`) y las tablas en modo servidor leen su estado de la
          URL con `useSearchParams`, que requiere un límite de Suspense. */}
      <Suspense fallback={<Loader className="py-20" title="Cargando recepciones..." />}>
        <ReceiptView />
      </Suspense>
    </div>
  );
}
