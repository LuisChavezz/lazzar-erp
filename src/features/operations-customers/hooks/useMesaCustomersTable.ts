"use client";

import { useServerTable } from "@/src/hooks/useServerTable";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import type { CustomerListItem } from "@/src/features/customers/interfaces/customer.interface";
import { getCustomersPage } from "@/src/features/customers/services/actions";
import { CUSTOMERS_TABLE_KEY } from "@/src/features/customers/utils/customerList";
import { mesaCustomersTable } from "../utils/mesaCustomerList";

// A nivel de módulo: una referencia estable entre renders.
const mesaCustomersAdapter = limitOffsetAdapter<CustomerListItem>();

/**
 * Clientes de Mesa de Control en modo servidor (estado en la URL: la página
 * que lo monta lo envuelve en `<Suspense>`). Contrato en `mesaCustomersTable`.
 *
 * Misma llave que la tabla de Ventas (`["customers"]`): es el mismo endpoint,
 * así que el alta y la edición de un cliente (que invalidan ese prefijo)
 * refrescan las dos, y una misma petición comparte caché.
 */
export const useMesaCustomersTable = () =>
  useServerTable({
    definition: mesaCustomersTable,
    queryKey: CUSTOMERS_TABLE_KEY,
    queryFn: getCustomersPage,
    adapter: mesaCustomersAdapter,
    toastId: "mesa-customers-table-refetch-error",
    refetchErrorMessage: "No se pudieron actualizar los clientes. Se muestran los datos anteriores.",
    loadErrorMessage: "No se pudieron cargar los clientes.",
    // La vista por defecto se conserva 30 min en caché, como la lista anterior.
    cacheDefaultView: true,
  });
