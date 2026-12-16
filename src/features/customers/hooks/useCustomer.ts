import { useQueryClient } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundOrForbiddenError } from "@/src/utils/drfWriteErrors";
import { parsePositiveId } from "@/src/utils/parsePositiveId";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { Customer, CustomerDetail } from "../interfaces/customer.interface";
import { getCustomer } from "../services/actions";
import { findCustomerInListPages } from "../utils/customerList";

/**
 * Detalle de un cliente (`GET /terceros/clientes/{id}/`), que es el ÚNICO
 * endpoint que trae `resumen_comercial`.
 *
 * La fila del listado se usa como `placeholderData` y NO como
 * `initialData`: el placeholder no se escribe en caché ni cuenta como dato
 * fresco, así que la cabecera se pinta al instante y el GET del detalle corre
 * SIEMPRE. Con `initialData` (o sembrando la caché al navegar) la fila del
 * listado pasaba por respuesta vigente durante los 15 min de `staleTime` y el
 * resumen nunca llegaba. `isPlaceholderData` le dice a la UI que aún está
 * mostrando la fila del listado. La fila se busca en el catálogo completo
 * (`["customers"]`, `useCustomers`) y, si no está, en las páginas cacheadas de
 * la tabla de Ventas (`["customers", "list", …]`, `useCustomersTable`), que es
 * lo único cargado al llegar desde ella. Solo se LEEN.
 *
 * **Un 404 o un 403 es un error DEFINITIVO** (`isDefinitiveError` de
 * `useGuardedQuery`): no se reintenta, no avisa por toast y no conserva lo ya
 * cargado, llegue en la carga inicial o en una relectura (otro usuario lo dio
 * de baja, o se perdió el acceso). El backend responde 404 tanto para un id
 * inexistente o dado de baja como para uno de otra empresa o no asignado al
 * vendedor. `isNotFound` lo expone a la vista, y sigue en `true` aunque el
 * siguiente intento falle por otra cosa. Cualquier otro fallo sin datos es
 * `isInitialError`; un refetch fallido con datos los conserva y avisa por toast.
 *
 * El id se compara como string: el backend lo manda como número aunque
 * `Customer.id` esté tipado `string`. La queryKey usa el id ya normalizado
 * (`String(numericId)`), la misma forma con que lo invalidan las mutaciones.
 *
 * `isValidId` es la ÚNICA validación del id: con un id inválido la query queda
 * deshabilitada (y `isPending` para siempre), así que la vista debe resolverlo
 * antes de mirar el estado de carga.
 *
 * Opciones de la edición (`CUSTOMER_EDIT_READ`, `CustomerEditForm`):
 * `refetchOnMount: "always"` relee al montar aunque el detalle esté en caché y
 * vigente (la edición espera esa lectura, `isFetchedAfterMount`, antes de
 * sembrar el formulario); `silent` quita el toast de relectura fallida ("Mostrando
 * datos anteriores"), porque la edición no muestra esos datos y pinta su propio
 * error. Sin opciones, el hook se comporta como siempre.
 */
export const useCustomer = (
  customerId: string,
  { refetchOnMount, silent }: { refetchOnMount?: "always"; silent?: boolean } = {},
) => {
  const queryClient = useQueryClient();
  const numericId = parsePositiveId(customerId);
  const isValidId = numericId !== null;
  const customerKey = String(numericId);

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
    useGuardedQuery<CustomerDetail>(
      {
        queryKey: ["customer", customerKey],
        queryFn: () => getCustomer(numericId as number),
        enabled: isValidId,
        ...(refetchOnMount ? { refetchOnMount } : {}),
        retry: retryUnlessClientError,
        placeholderData: () =>
          queryClient
            .getQueryData<Customer[]>(["customers"])
            ?.find((item) => String(item.id) === customerKey) ??
          findCustomerInListPages(queryClient, customerKey),
      },
      {
        toastId: "customer-detail-refetch-error",
        errorMessage: "No se pudo actualizar el cliente. Mostrando datos anteriores.",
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
    isPlaceholderData,
    isNotFound: isDefinitiveError,
    isInitialError,
    error,
    isValidId,
    refetch,
  };
};
