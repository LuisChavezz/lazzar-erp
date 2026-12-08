"use client";

import { useEffect, useEffectEvent } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useServerTable } from "@/src/hooks/useServerTable";
import { pageNumberAdapter } from "@/src/utils/serverListAdapters";
import { readServerTableState } from "@/src/utils/serverTableParams";
import { useValidWorkspaceBranchId } from "@/src/features/workspace/hooks/useValidWorkspaceBranchId";
import type { StockDigitalFila } from "../interfaces/digital-stock.interface";
import { getDigitalStockPage } from "../services/actions";
import { DIGITAL_STOCK_KEY, digitalStockTable } from "../constants/digitalStockTable";
import { digitalStockErrorMessage } from "../utils/digitalStockErrors";
import {
  digitalStockRequest,
  isDigitalStockDefaultView,
  resolveDigitalStockDefaultBranch,
  withDefaultBranchQuery,
} from "../utils/digitalStockBranch";

// A nivel de módulo: una referencia estable entre renders.
const digitalStockAdapter = pageNumberAdapter<StockDigitalFila>();

/**
 * Stock digital por SKU en MODO SERVIDOR: filtros, búsqueda y página en la URL
 * (`useServerTable`), así que la página que lo monta lo envuelve en
 * `<Suspense>`. Consulta bajo `["stock-digital", "list", params]`, con todos los
 * filtros y la página en la llave. Un `?page=` que ya no existe (404 "Página
 * inválida.") lo trata el adaptador como "fuera de rango".
 *
 * Sucursal por defecto (EC-1069): sin `sucursal` en la URL se preselecciona la
 * sucursal válida del workspace (`useValidWorkspaceBranchId`), escribiéndola en
 * la URL; el usuario la puede cambiar, también a "Todas" (`?sucursal=todas`).
 * Una `sucursal` ya en la URL manda. Mientras se resuelve, la lista espera con
 * su estado de carga en vez de consultar toda la empresa para luego repetir.
 * "Limpiar filtros" quita la sucursal y, con ella, vuelve la preselección.
 */
export const useDigitalStockTable = () => {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const sucursal = readServerTableState(digitalStockTable, (key) => searchParams.get(key)).filters
    .sucursal;
  const { branchId, isLoading: isBranchLoading } = useValidWorkspaceBranchId();
  const defaultBranch = resolveDigitalStockDefaultBranch({ sucursal, branchId, isBranchLoading });

  const table = useServerTable({
    definition: digitalStockTable,
    queryKey: DIGITAL_STOCK_KEY,
    queryFn: (params) => getDigitalStockPage(digitalStockRequest(params)),
    adapter: digitalStockAdapter,
    toastId: "digital-stock-table-refetch-error",
    refetchErrorMessage:
      "No se pudo actualizar el stock digital. Se muestran los datos anteriores.",
    loadErrorMessage: "No se pudo cargar el stock digital.",
    errorMessageFor: digitalStockErrorMessage,
    enabled: !defaultBranch.pending,
  });

  // Directo a la URL y no con `table.setFilter`, que volvería a la página 1:
  // la preselección no es un cambio de filtro (un `?page=` que ya venía se
  // conserva). Misma escritura que `useServerTable` (`replaceState`).
  const applyDefaultBranch = useEffectEvent((id: number) => {
    const qs = withDefaultBranchQuery(window.location.search, id);
    window.history.replaceState(null, "", `${pathname}?${qs}`);
  });
  useEffect(() => {
    if (defaultBranch.applyId !== null) applyDefaultBranch(defaultBranch.applyId);
  }, [defaultBranch.applyId]);

  const defaultBranchId = isBranchLoading ? null : branchId;
  // La sucursal preseleccionada sola no es un filtro del usuario: ni la barra
  // ni el cuerpo de la tabla ("sin resultados con los filtros aplicados",
  // "Limpiar filtros") la cuentan como criterio activo.
  const isDefaultView = isDigitalStockDefaultView(
    table.state.filters,
    table.state.search,
    defaultBranchId,
  );

  return {
    ...table,
    /** Sucursal que se preselecciona; `null` sin una válida (o aún sin resolver). */
    defaultBranchId,
    /** Sin más criterios que la sucursal preseleccionada (`isDigitalStockDefaultView`). */
    isDefaultView,
    tableProps: {
      ...table.tableProps,
      isLoading: table.tableProps.isLoading || defaultBranch.pending,
      server: { ...table.tableProps.server, hasActiveCriteria: !isDefaultView },
    },
  };
};
