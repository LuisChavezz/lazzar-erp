"use client";

import { useServerTable } from "@/src/hooks/useServerTable";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import { defineServerTable, enumParam, positiveIdParam } from "@/src/utils/serverTableParams";
import type { SupplierReturn } from "../interfaces/supplier-return.interface";
import { getSupplierReturnsPage } from "../services/actions";
import { SUPPLIER_RETURN_ESTATUS_VALUES, SUPPLIER_RETURNS_KEY } from "../constants/supplierReturns";

/**
 * Contrato del listado con `GET /compras/devoluciones-proveedor/`
 * (nucleo-erp#1413): paginación opcional `limit`/`offset`, `?search=` (folio,
 * folio de la recepción y de la OC, nombre y razón social del proveedor) y
 * `?ordering=` con lista blanca. El default reproduce el del backend
 * (`-fecha, -id`).
 *
 * - `estatus` es uno de `aplicada`/`cancelada`; `proveedor` un id (un id no
 *   entero daría `400`, por eso `positiveIdParam`).
 * - Recepción, inspección y OC también son filtros del endpoint, pero la tabla
 *   no los ofrece: sus columnas solo ordenan.
 */
const SUPPLIER_RETURNS_FILTERS = {
  estatus: enumParam(SUPPLIER_RETURN_ESTATUS_VALUES),
  proveedor: positiveIdParam,
};

// Sin `proveedor__nombre`: ordenaría por el nombre comercial una columna que
// muestra la razón social (ver `supplierReturnColumns`).
const ORDERING_FIELDS = ["folio", "fecha", "estatus", "recepcion__folio", "orden_compra__folio"] as const;

export const supplierReturnsTable = defineServerTable({
  filters: SUPPLIER_RETURNS_FILTERS,
  search: { param: "search" },
  ordering: { fields: [...ORDERING_FIELDS, "total"], default: "-fecha", tiebreaker: "-id" },
});

/**
 * La misma definición sin `total` en el orden, para quien no ve importes de
 * compras (EC-1087): ordenar por el total revelaría importes relativos, así que
 * un `?ordering=total` en la URL se trata como ausente y nunca se manda.
 */
export const supplierReturnsTableWithoutAmounts = defineServerTable({
  filters: SUPPLIER_RETURNS_FILTERS,
  search: { param: "search" },
  ordering: { fields: [...ORDERING_FIELDS], default: "-fecha", tiebreaker: "-id" },
});

// A nivel de módulo: una referencia estable entre renders.
const supplierReturnsAdapter = limitOffsetAdapter<SupplierReturn>();

/**
 * Listado de devoluciones a proveedor en modo servidor (estado en la URL).
 * `canSeeAmounts` (`usePurchaseAmountsVisibility`) decide si se puede ordenar
 * por el total. Con `enabled: false` (la bandera aún carga) no se consulta: así
 * un `?ordering=-total` no sale primero con el orden por defecto y luego otra
 * vez (EC-1087).
 */
export const useSupplierReturnsTable = ({
  canSeeAmounts,
  enabled,
}: {
  canSeeAmounts: boolean;
  enabled: boolean;
}) =>
  useServerTable({
    enabled,
    definition: canSeeAmounts ? supplierReturnsTable : supplierReturnsTableWithoutAmounts,
    queryKey: SUPPLIER_RETURNS_KEY,
    queryFn: getSupplierReturnsPage,
    adapter: supplierReturnsAdapter,
    toastId: "supplier-returns-table-refetch-error",
    refetchErrorMessage:
      "No se pudieron actualizar las devoluciones. Se muestran los datos anteriores.",
  });
