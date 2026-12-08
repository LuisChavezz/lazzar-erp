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
 * a entrar. En una computadora compartida cada usuario conserva lo suyo: las
 * entradas van por id de usuario dentro de la clave (`{ users: { [id]: {
 * "<empresa>:<sucursal>:<pantalla>": almacén } } }`), así que recordar para uno
 * nunca toca lo de otro y nadie lee lo ajeno.
 *
 * Forma anterior (`{ userId, entries }`, un solo usuario): se lee como las
 * entradas de ese usuario, y la siguiente escritura la pasa a la forma nueva.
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

/** Entradas de cada usuario, por id. */
type StoredLastWarehouses = Record<string, Record<string, unknown>>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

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

/**
 * Lo guardado, por usuario: `{}` si no hay, no se puede leer o no tiene una
 * forma conocida. La forma anterior (`{ userId, entries }`) se lee como las
 * entradas de ese usuario. Un usuario con entradas ilegibles se descarta solo.
 */
const readStored = (raw: string | null = getLastWarehousesSnapshot()): StoredLastWarehouses => {
  if (raw === null) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!isRecord(parsed)) return {};
  if (typeof parsed.userId === "string" && isRecord(parsed.entries)) {
    return { [parsed.userId]: parsed.entries };
  }
  if (!isRecord(parsed.users)) return {};
  const users: StoredLastWarehouses = {};
  for (const [userId, entries] of Object.entries(parsed.users)) {
    if (isRecord(entries)) users[userId] = entries;
  }
  return users;
};

/**
 * Último almacén de esa pantalla, o `null` (otro usuario, nada guardado,
 * ilegible). `raw`: la instantánea ya leída (`getLastWarehousesSnapshot`).
 */
export const readLastWarehouse = (
  scope: LastWarehouseScope,
  raw: string | null = getLastWarehousesSnapshot(),
): number | null => {
  const value = readStored(raw)[scope.userId]?.[entryKey(scope)];
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
};

/** Recuerda el almacén usado, sin tocar las entradas de otros usuarios. */
export const rememberLastWarehouse = (scope: LastWarehouseScope, almacenId: number): void => {
  if (typeof window === "undefined") return;
  if (!Number.isSafeInteger(almacenId) || almacenId <= 0) return;
  const users = readStored();
  const entries = { ...users[scope.userId], [entryKey(scope)]: almacenId };
  safeLocalStorage.setItem(
    LAST_WAREHOUSE_STORAGE_KEY,
    JSON.stringify({ users: { ...users, [scope.userId]: entries } }),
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
