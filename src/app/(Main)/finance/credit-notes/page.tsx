import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import CreditNoteList from "@/src/features/credit-notes/components/CreditNoteList";

/** `Suspense` porque los filtros del listado viven en la URL (`useSearchParams`). */
export default function CreditNotesPage() {
  return (
    <Suspense fallback={<Loader className="py-20" title="Cargando notas de crédito..." />}>
      <CreditNoteList />
    </Suspense>
  );
}
