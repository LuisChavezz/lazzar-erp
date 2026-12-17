import type { Metadata } from "next";
import { ProductionOrderPageContent } from "@/src/features/production-orders/components/ProductionOrderPageContent";
import { RECEIPTS_LIST_PARAM } from "@/src/features/receipts/utils/receiptsListQuery";

export const metadata: Metadata = {
  title: "Orden de Producción | Producción | ERP",
};

/**
 * Detalle de una orden de producción —
 * `GET /produccion/orden-produccion/onboarding/?op_id={id}`.
 *
 * A diferencia de bordado/reflejante/corte de manga, NO consume un `retrieve`
 * por `/{id}/`: usa el mismo endpoint de onboarding que ya trae
 * `ProductionOrderDetailDialog`, con el id como QUERY PARAM
 * (`useProductionOrderOnboarding`). El SEGMENTO de ruta sigue siendo `[id]`
 * porque es lo que identifica la orden en la URL; el hook internamente lo
 * traduce al parámetro que el backend espera.
 *
 * Cuelga del módulo (`/manufacturing/production-orders/[id]`) y NO de una ruta
 * neutra como `/orders/[id]`. Por el `startsWith` del proxy cae en la regla
 * `/manufacturing/production-orders` de `routePermissions.ts` y exige
 * `R-PRODUCCION-OP` (no el `R-PRODUCCION` del módulo); junto con el matcher de
 * `proxy.ts`, no hace falta registrar nada. Tampoco tiene entrada en
 * `appRoutes.ts` (otros detalles sí la tienen, ocultos con
 * `showInSidebar: false`, p. ej. `/sales/customers/[id]`): el sub-grupo y la
 * hoja activos se resuelven por prefijo hacia Órdenes de Producción.
 *
 * Convive con `ProductionOrderDetailDialog`/`ProductionOrderDetailByIdDialog`,
 * que siguen montados sin cambios. Esta página es la vista extendida, de SOLO
 * LECTURA.
 *
 * El `?from=` decide el "Volver" (`productionOrderDetailOrigins`): desde el
 * folio de origen de Recepciones de WMS (`?from=receipts&lista=…`, EC-1124)
 * regresa a esa vista; sin `from` o con uno desconocido, al listado de OP.
 */
export default async function ProductionOrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  // Valores CRUDOS: `resolveProductionOrderBack` los valida y nunca copia la
  // query a un `href`. Una llave repetida llega como arreglo: se toma el primero.
  const from = Array.isArray(query.from) ? query.from[0] : query.from;

  return (
    <div className="w-full space-y-6 pt-2">
      <ProductionOrderPageContent
        orderId={id}
        from={from}
        backParams={{ [RECEIPTS_LIST_PARAM]: query[RECEIPTS_LIST_PARAM] }}
      />
    </div>
  );
}
