import { Suspense } from "react";
import { PackingView } from "@/src/features/packing/components/PackingView";

// `<Suspense>`: la lista en modo servidor lee su estado de la URL (`useSearchParams`).
export default function PackingPage() {
  return (
    <div className="w-full">
      <Suspense>
        <PackingView />
      </Suspense>
    </div>
  );
}
