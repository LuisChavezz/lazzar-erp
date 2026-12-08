import { safeLocalStorage } from "@/src/stores/safeStorage";

/**
 * Último almacén que el usuario usó en cada pantalla (EC-1069): la OC recibe
 * en uno, el traspaso saca de otro… Se recuerda por usuario, empresa, sucursal
 * y pantalla, en una sola clave de `localStorage` y por `safeLocalStorage`
 * (EC-852): un almacenamiento bloqueado, lleno o con un valor corrupto nunca
 * rompe un formulario, solo deja de recordar (y se usa la regla de respaldo).
 *
 * Es estado del USUARIO: `clearUserScopedClientState` la borra en cada límite
 * de sesión y al cambiar de empresa (EC-848), igual que la sucursal del
 * workspace. Además lleva el id del usuario: si por lo que sea sobrevive a un
 * cambio de usuario, se ignora y la primera escritura la reemplaza.
 */
export const LAST_WAREHOUSE_STORAGE_KEY = "erp-last-warehouses";

/** Pantallas que recuerdan su almacén. */
export type WarehouseScreen =
  | "stock"
  | "stock-transfer"
  | "stock-movement"
  | "location"
  | "purchase-order";

export interface LastWarehouseScope {
  userId: string;
  companyId: number;
  branchId: number;
  screen: WarehouseScreen;
}

interface StoredLastWarehouses {
  userId: string;
  entries: Record<string, unknown>;
}

const entryKey = ({ companyId, branchId, screen }: LastWarehouseScope) =>
  `${companyId}:${branchId}:${screen}`;

/** Lo guardado, o `null` si no hay, no se puede leer o no tiene la forma esperada. */
const readStored = (): StoredLastWarehouses | null => {
  if (typeof window === "undefined") return null;
  const raw = safeLocalStorage.getItem(LAST_WAREHOUSE_STORAGE_KEY);
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredLastWarehouses> | null;
    if (
      !parsed ||
      typeof parsed.userId !== "string" ||
      typeof parsed.entries !== "object" ||
      parsed.entries === null
    ) {
      return null;
    }
    return { userId: parsed.userId, entries: parsed.entries };
  } catch {
    return null;
  }
};

/** Último almacén de esa pantalla, o `null` (otro usuario, nada guardado, ilegible). */
export const readLastWarehouse = (scope: LastWarehouseScope): number | null => {
  const stored = readStored();
  if (!stored || stored.userId !== scope.userId) return null;
  const value = stored.entries[entryKey(scope)];
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
};

/** Recuerda el almacén usado. Con datos de otro usuario (o ilegibles), empieza de cero. */
export const rememberLastWarehouse = (scope: LastWarehouseScope, almacenId: number): void => {
  if (typeof window === "undefined") return;
  if (!Number.isSafeInteger(almacenId) || almacenId <= 0) return;
  const stored = readStored();
  const entries = stored && stored.userId === scope.userId ? stored.entries : {};
  safeLocalStorage.setItem(
    LAST_WAREHOUSE_STORAGE_KEY,
    JSON.stringify({ userId: scope.userId, entries: { ...entries, [entryKey(scope)]: almacenId } }),
  );
};

/** Borra lo recordado (límite de sesión o cambio de empresa). Nunca lanza. */
export const clearLastWarehouses = (): void => {
  if (typeof window === "undefined") return;
  safeLocalStorage.removeItem(LAST_WAREHOUSE_STORAGE_KEY);
};

/**
 * Almacén por defecto de un registro nuevo: el último usado si SIGUE entre los
 * almacenes activos de la sucursal actual (`candidateIds`); si no, el de
 * respaldo (el único activo de la sucursal, o `null`).
 */
export const resolveWarehouseDefault = (
  remembered: number | null,
  candidateIds: readonly number[],
  fallback: number | null,
): number | null =>
  remembered !== null && candidateIds.includes(remembered) ? remembered : fallback;
