import { Metadata } from "next";
import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import { OperationsCustomerList } from "@/src/features/operations-customers/components/OperationsCustomerList";

export const metadata: Metadata = {
  title: "Clientes | Mesa de Control | ERP",
  description:
    "Consulta el catálogo de clientes activos desde la Mesa de Control.",
};

export default function OperationsCustomersPage() {
  return (
    <main className="w-full">
      <h1 className="sr-only">Clientes - Mesa de Control</h1>
      <section aria-label="Vista de Clientes">
        {/* La lista lee búsqueda, orden y página desde la URL con
            `useSearchParams`, que en Next.js requiere un límite de Suspense. */}
        <Suspense fallback={<Loader className="py-20" title="Cargando clientes..." />}>
          <OperationsCustomerList />
        </Suspense>
      </section>
    </main>
  );
}
