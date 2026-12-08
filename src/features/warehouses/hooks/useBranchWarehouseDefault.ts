"use client";

import { useWarehouses } from "./useWarehouses";
import { useRememberedWarehouse } from "./useRememberedWarehouse";
import { useValidWorkspaceBranchId } from "@/src/features/workspace/hooks/useValidWorkspaceBranchId";
import { pickBranchWarehouseId } from "@/src/features/reports/utils/pickBranchWarehouseId";
import { resolveWarehouseDefault, type WarehouseScreen } from "../utils/lastWarehouseStorage";

/**
 * Almacén que un registro NUEVO de `screen` preselecciona (EC-1069), en la
 * sucursal válida del workspace:
 *
 * 1. El último que el usuario usó en esa pantalla, si sigue ACTIVO y en esa
 *    sucursal (`useRememberedWarehouse`).
 * 2. Si no, el ÚNICO almacén activo de la sucursal, la regla de los reportes
 *    (`pickBranchWarehouseId`).
 * 3. Si no, ninguno (`null`): también mientras carga, si alguna consulta falla
 *    o sin sucursal válida.
 *
 * `remember(almacenId)` guarda el almacén usado (tras guardar un registro, o
 * al elegirlo en el filtro de Existencias) y devuelve el valor por defecto que
 * resulta: ese almacén si es válido para la sucursal, si no el de respaldo.
 * Sirve para vaciar el formulario y capturar otro registro con él.
 */
export function useBranchWarehouseDefault(screen: WarehouseScreen) {
  const { branchId, isLoading: isLoadingBranch } = useValidWorkspaceBranchId();
  const { data: warehouses, isLoading: isLoadingWarehouses } = useWarehouses();
  const { remembered, remember } = useRememberedWarehouse(screen, branchId);

  const isResolved = !isLoadingBranch && !isLoadingWarehouses && !!warehouses;
  const activeOfBranch =
    isResolved && branchId !== null
      ? warehouses
          .filter((w) => w.sucursal === branchId && w.estatus === "ACTIVO")
          .map((w) => w.id_almacen)
      : [];
  const fallback = isResolved ? pickBranchWarehouseId(branchId, warehouses) : null;
  return {
    defaultId: isResolved ? resolveWarehouseDefault(remembered, activeOfBranch, fallback) : null,
    remember: (almacenId: number): number | null => {
      remember(almacenId);
      return isResolved ? resolveWarehouseDefault(almacenId, activeOfBranch, fallback) : null;
    },
  };
}
