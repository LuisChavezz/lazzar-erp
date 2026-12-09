import { Metadata } from "next";
import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import { OperationsQuoteList } from "@/src/features/operations/components/OperationsQuoteList";

export const metadata: Metadata = {
  title: "Cotizaciones | Mesa de Control | ERP",
  description: "Supervisa y administra las cotizaciones desde la Mesa de Control para dar seguimiento operativo en tiempo real.",
};

const jsonLd = { // JSON-LD para SEO
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "Mesa de Control de Cotizaciones",
  description: "Supervisa y administra las cotizaciones desde la Mesa de Control para dar seguimiento operativo en tiempo real.",
  applicationCategory: "BusinessApplication",
};

export default function OperationsOrdersPage() {
  return (
    <main className="w-full" aria-label="Mesa de Control de Cotizaciones">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <h1 className="sr-only">Cotizaciones - Mesa de Control</h1>
      <section aria-label="Vista de Cotizaciones">
        {/* El listado lee y escribe su estado (filtros, orden, página) en la URL
            con `useSearchParams`, que en Next.js requiere un límite de Suspense. */}
        <Suspense fallback={<Loader className="py-20" title="Cargando cotizaciones..." />}>
          <OperationsQuoteList />
        </Suspense>
      </section>
    </main>
  );
}
