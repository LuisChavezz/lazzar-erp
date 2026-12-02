import { Suspense } from "react";
import { Loader } from "@/src/components/Loader";
import SupplierInvoiceList from "@/src/features/supplier-invoices/components/SupplierInvoiceList";

/**
 * Facturas de proveedor (EC-142, formato de Facturación desde EC-1010). Sin
 * regla propia de permisos: la cubre el catch-all `/finance` → `R-CONTABILIDAD`.
 *
 * `Suspense` porque los filtros del listado viven en la URL
 * (`useSearchParams`): `?proveedor=` (lo pone el "Volver" del detalle de OC y la
 * CxP), `?salida_maquila=` (el detalle de la SM), y `?factura=`, que abre el
 * detalle de esa factura.
 */
export default function SupplierInvoicesPage() {
  return (
    <Suspense fallback={<Loader className="py-20" title="Cargando facturas de proveedor..." />}>
      <SupplierInvoiceList />
    </Suspense>
  );
}
