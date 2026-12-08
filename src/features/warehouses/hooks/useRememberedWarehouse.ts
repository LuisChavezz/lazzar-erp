"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { useSessionCompanyId } from "@/src/features/workspace/hooks/useSessionCompany";
import {
  readLastWarehouse,
  rememberLastWarehouse,
  type LastWarehouseScope,
  type WarehouseScreen,
} from "../utils/lastWarehouseStorage";

/**
 * Último almacén usado en `screen` por el usuario de la sesión, en su empresa
 * y en `branchId` (EC-1069; ver `lastWarehouseStorage`). Sin usuario,
 * empresa o sucursal no hay nada que leer ni que recordar.
 *
 * - `remembered`: el id guardado, sin validar: quien lo usa comprueba que siga
 *   entre sus opciones (`resolveWarehouseDefault`).
 * - `remember(almacenId, branchId?)`: lo guarda (tras guardar un registro o
 *   al elegir el filtro) y vuelve a leer. `branchId` sustituye a la del hook
 *   cuando el registro guardado es de otra sucursal (la OC elige la suya).
 */
export function useRememberedWarehouse(screen: WarehouseScreen, branchId: number | null) {
  const { data: session, status } = useSession();
  const userId = status === "authenticated" ? session?.user?.id : undefined;
  const companyId = useSessionCompanyId();
  // Cambia con cada `remember` para volver a leer lo guardado.
  const [, setVersion] = useState(0);

  const scopeFor = (branch: number | null): LastWarehouseScope | null =>
    userId && companyId && branch ? { userId: String(userId), companyId, branchId: branch, screen } : null;

  const scope = scopeFor(branchId);
  return {
    remembered: scope ? readLastWarehouse(scope) : null,
    remember: (almacenId: number, branch: number | null = branchId) => {
      const target = scopeFor(branch);
      if (!target) return;
      rememberLastWarehouse(target, almacenId);
      setVersion((version) => version + 1);
    },
  };
}
