import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import { CollectionStats } from "@/src/features/collections/components/CollectionStats";
import { CollectionList } from "@/src/features/collections/components/CollectionList";

/** `Suspense` porque los filtros del listado viven en la URL (`useSearchParams`). */
export default function CollectionsPage() {
  return (
    <div className="w-full flex flex-col space-y-6">
      <p className="text-slate-500 dark:text-slate-400 mt-1">
        Cobros de clientes aplicados contra cuentas por cobrar.
      </p>

      <div className="shrink-0">
        <CollectionStats />
      </div>

      <Suspense fallback={<Loader className="py-20" title="Cargando cobros..." />}>
        <CollectionList />
      </Suspense>
    </div>
  );
}
