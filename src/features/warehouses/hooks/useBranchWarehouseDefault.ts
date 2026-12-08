"use client";

import { useWarehouses } from "./useWarehouses";
import { useValidWorkspaceBranchId } from "@/src/features/workspace/hooks/useValidWorkspaceBranchId";
import { pickBranchWarehouseId } from "@/src/features/reports/utils/pickBranchWarehouseId";

/**
 * Almacén que un formulario NUEVO puede preseleccionar (EC-1069): el ÚNICO
 * almacén activo de la sucursal válida del workspace, con la misma regla que
 * los reportes (`pickBranchWarehouseId`). `null` mientras carga, si alguna
 * consulta falla, sin sucursal válida o si la sucursal tiene varios (o
 * ningún) almacén activo: entonces no se preselecciona nada.
 */
export function useBranchWarehouseDefault(): number | null {
  const { branchId, isLoading: isLoadingBranch } = useValidWorkspaceBranchId();
  const { data: warehouses, isLoading: isLoadingWarehouses } = useWarehouses();
  if (isLoadingBranch || isLoadingWarehouses || !warehouses) return null;
  return pickBranchWarehouseId(branchId, warehouses);
}
