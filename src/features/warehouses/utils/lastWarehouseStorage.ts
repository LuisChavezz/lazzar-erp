import { safeLocalStorage } from "@/src/stores/safeStorage";

/**
 * Último almacén que el usuario usó en cada pantalla (EC-1069): la OC recibe
 * en uno, el traspaso saca de otro… Se recuerda por usuario, empresa, sucursal
 * y pantalla, en una sola clave de `localStorage` y por `safeLocalStorage`
 * (EC-852): un almacenamiento bloqueado, lleno o con un valor corrupto nunca
 * rompe un formulario, solo deja de recordar (y se usa la regla de respaldo).
 *
 * Sobrevive al cierre de sesión a propósito (NO la borra
 * `clearUserScopedClientState`): el mismo usuario recupera su almacén al volver
 * a entrar. No se filtra a otro: lleva el id del usuario y cada entrada su
 * empresa, así que para otro usuario se ignora y su primera escritura la
 * reemplaza.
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

// ── Suscripción (useSyncExternalStore) ──────────────────────────────────────
// Quien lee en el render se entera de una escritura de ESTA pestaña (aviso
// directo) y de otra (evento `storage`).
const listeners = new Set<() => void>();

export const subscribeLastWarehouses = (listener: () => void): (() => void) => {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === LAST_WAREHOUSE_STORAGE_KEY || event.key === null) listener();
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
};

/** Texto guardado tal cual (estable entre lecturas): la instantánea de la suscripción. */
export const getLastWarehousesSnapshot = (): string | null => {
  if (typeof window === "undefined") return null;
  const raw = safeLocalStorage.getItem(LAST_WAREHOUSE_STORAGE_KEY);
  return typeof raw === "string" ? raw : null;
};

/** Lo guardado, o `null` si no hay, no se puede leer o no tiene la forma esperada. */
const readStored = (raw: string | null = getLastWarehousesSnapshot()): StoredLastWarehouses | null => {
  if (raw === null) return null;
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

/**
 * Último almacén de esa pantalla, o `null` (otro usuario, nada guardado,
 * ilegible). `raw`: la instantánea ya leída (`getLastWarehousesSnapshot`).
 */
export const readLastWarehouse = (
  scope: LastWarehouseScope,
  raw: string | null = getLastWarehousesSnapshot(),
): number | null => {
  const stored = readStored(raw);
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
  for (const listener of listeners) listener();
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
