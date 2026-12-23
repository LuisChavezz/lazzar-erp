import { useQueryClient } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { isNotFoundOrForbiddenError } from "@/src/utils/drfWriteErrors";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import { Supplier } from "../interfaces/supplier.interface";
import { SUPPLIERS_TABLE_KEY } from "./useSuppliersTable";
import { getSupplier } from "../services/actions";
import { parseSupplierId } from "../utils/supplierPurchaseOrderHistoryFilters";

/** `toastId` del aviso de relectura fallida del detalle. */
export const SUPPLIER_DETAIL_TOAST_ID = "supplier-detail-refetch-error";

/**
 * Detalle de un proveedor (`GET /terceros/proveedores/{id}/`). Mismo patrón
 * que `useCustomer`.
 *
 * La llave `["suppliers", id]` cuelga del prefijo `["suppliers"]` que ya
 * invalidan alta, edición y baja, así que el detalle se refresca tras editar
 * sin tocar esas mutaciones.
 *
 * La fila del listado se usa como `placeholderData` (no `initialData`): la
 * cabecera se pinta al instante y el GET corre SIEMPRE, que es lo que detecta
 * un proveedor desactivado (404) aunque siga en un listado viejo de la caché.
 * La fila se busca primero en las páginas cacheadas de la tabla de proveedores
 * (`["suppliers", "list", …]`, ver `useSuppliersTable`), donde la edición
 * escribe lo guardado, y si no está, en el catálogo completo (`["suppliers"]`),
 * que solo se invalida y puede seguir viejo. Solo se LEEN.
 *
 * **Un 404 o un 403 es un error DEFINITIVO** (`isDefinitiveError` de
 * `useGuardedQuery`) aunque haya datos en caché (proveedor desactivado o de
 * otra empresa desde la última visita, o se perdió el acceso): no se reintenta,
 * no avisa por toast y no conserva lo ya cargado. `isNotFound` lo expone para
 * que la vista muestre "no disponible" en vez de los datos viejos, y sigue en
 * `true` aunque el siguiente intento falle por otra cosa (un 500, la red).
 * Cualquier otro fallo sin datos es `isInitialError`; un refetch fallido con
 * datos los conserva y avisa por toast.
 *
 * `isValidId` es la ÚNICA validación del id: con uno inválido la query queda
 * deshabilitada (y `pending` para siempre), así que la vista lo resuelve antes
 * de mirar la carga.
 *
 * Opciones, como en `useCustomer`: `refetchOnMount: "always"` relee al montar
 * aunque el detalle esté en caché y vigente (la edición, `SupplierEditForm`);
 * `silent` quita el toast de relectura fallida, porque la edición pinta su
 * propio error.
 */
export const useSupplier = (
  supplierId: string,
  { refetchOnMount, silent }: { refetchOnMount?: "always"; silent?: boolean } = {},
) => {
  const queryClient = useQueryClient();
  const numericId = parseSupplierId(supplierId);
  const isValidId = numericId !== null;

  /** La fila en alguna página cacheada de la tabla de proveedores. */
  const findInListPages = (id: number | null) => {
    for (const [, page] of queryClient.getQueriesData<Partial<PaginatedListResponse<Supplier>>>({
      queryKey: [...SUPPLIERS_TABLE_KEY, "list"],
    })) {
      // Una entrada puede no ser una página (el marcador de "página que ya no
      // existe" de `useServerTable`): solo cuentan las que traen `results`.
      const match = Array.isArray(page?.results)
        ? page.results.find((item) => item.id === id)
        : undefined;
      if (match) return match;
    }
    return undefined;
  };

  const {
    data,
    dataUpdatedAt,
    errorUpdatedAt,
    isFetching,
    isFetchedAfterMount,
    isPlaceholderData,
    isInitialError,
    isDefinitiveError,
    error,
    refetch,
  } =
    useGuardedQuery<Supplier>(
      {
        queryKey: ["suppliers", numericId],
        queryFn: () => getSupplier(numericId as number),
        enabled: isValidId,
        ...(refetchOnMount ? { refetchOnMount } : {}),
        retry: retryUnlessClientError,
        placeholderData: () =>
          findInListPages(numericId) ??
          queryClient
            .getQueryData<Supplier[]>(["suppliers"])
            ?.find((item) => item.id === numericId),
      },
      {
        toastId: SUPPLIER_DETAIL_TOAST_ID,
        errorMessage: "No se pudo actualizar el proveedor. Mostrando datos anteriores.",
        isDefinitiveError: isNotFoundOrForbiddenError,
        silent,
      },
    );

  return {
    data,
    dataUpdatedAt,
    errorUpdatedAt,
    isFetching,
    isFetchedAfterMount,
    numericId,
    isPlaceholderData,
    isNotFound: isDefinitiveError,
    isInitialError,
    error,
    isValidId,
    refetch,
  };
};
