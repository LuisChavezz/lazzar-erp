"use client";

import { useSyncExternalStore } from "react";
import { useSession } from "next-auth/react";
import { useSessionCompanyId } from "@/src/features/workspace/hooks/useSessionCompany";
import {
  getLastWarehousesSnapshot,
  readLastWarehouse,
  rememberLastWarehouse,
  subscribeLastWarehouses,
  type LastWarehouseScope,
  type WarehouseScreen,
} from "../utils/lastWarehouseStorage";

/** En el servidor no hay nada guardado. */
const getServerSnapshot = (): string | null => null;

/**
 * Último almacén usado en `screen` por el usuario de la sesión, en su empresa
 * y en `branchId` (EC-1069; ver `lastWarehouseStorage`). Sin usuario,
 * empresa o sucursal no hay nada que leer ni que recordar.
 *
 * Lo guardado se lee con `useSyncExternalStore`: una pantalla que sigue
 * montada (Existencias al volver por el menú lateral, "Limpiar" tras guardar)
 * ve al momento lo que se acaba de recordar, también desde otra pestaña.
 *
 * - `remembered`: el id guardado, sin validar: quien lo usa comprueba que siga
 *   entre sus opciones (`resolveWarehouseDefault`).
 * - `remember(almacenId, branchId?)`: lo guarda (tras guardar un registro o
 *   al elegir el filtro). `branchId` sustituye a la del hook cuando el
 *   registro guardado es de otra sucursal (la OC elige la suya).
 */
export function useRememberedWarehouse(screen: WarehouseScreen, branchId: number | null) {
  const { data: session, status } = useSession();
  const userId = status === "authenticated" ? session?.user?.id : undefined;
  const companyId = useSessionCompanyId();
  const raw = useSyncExternalStore(
    subscribeLastWarehouses,
    getLastWarehousesSnapshot,
    getServerSnapshot,
  );

  const scopeFor = (branch: number | null): LastWarehouseScope | null =>
    userId && companyId && branch ? { userId: String(userId), companyId, branchId: branch, screen } : null;

  const scope = scopeFor(branchId);
  return {
    remembered: scope ? readLastWarehouse(scope, raw) : null,
    remember: (almacenId: number, branch: number | null = branchId) => {
      const target = scopeFor(branch);
      if (target) rememberLastWarehouse(target, almacenId);
    },
  };
}
