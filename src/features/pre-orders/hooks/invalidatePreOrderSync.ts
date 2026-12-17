import type { QueryClient } from "@tanstack/react-query";
import { PRE_ORDERS_KEY } from "../constants/preOrdersQueryKeys";

/**
 * Lo que cambia cuando el backend corre `sincronizar_pre_orden` sobre un pedido
 * especial: crea o recalcula su pre-orden y, si ya estaba validada, ajusta sus
 * necesidades de compra. Ninguna de esas respuestas trae la pre-orden, así que
 * se invalida por prefijo:
 *
 * - `["pre-orders"]`: bandeja, conteos (también el badge del menú lateral),
 *   detalle, `by-pedido` (la sección de la página del pedido especial) e
 *   historial.
 * - `["pre-order-disponibilidad"]`: la disponibilidad del alta de resurtido.
 * - `["purchase-needs"]`: necesidades agrupadas y el conteo de su badge.
 *
 * La llaman el alta de SKU de muestra (`variante-onboarding`), el consumo por
 * talla y el alta, la edición o el borrado de renglones de una BOM (el backend
 * solo sincroniza si la BOM es de muestra; invalidar de más es barato). El alta
 * ("Agregar materiales") también cuenta: aunque va sin `variante_produccion`,
 * el backend fusiona los renglones en la BOM que ya tiene la variante, y tras
 * el alta en catálogo esa es la BOM de muestra.
 */
export const invalidatePreOrderSync = (queryClient: QueryClient) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: PRE_ORDERS_KEY }),
    queryClient.invalidateQueries({ queryKey: ["pre-order-disponibilidad"] }),
    queryClient.invalidateQueries({ queryKey: ["purchase-needs"] }),
  ]).then(() => undefined);
