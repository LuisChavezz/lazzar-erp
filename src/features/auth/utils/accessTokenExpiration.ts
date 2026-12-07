import { safeLocalStorage } from "@/src/stores/safeStorage";

/**
 * Cuándo vence el access token del backend (EC-1060).
 *
 * El token vive en la cookie HttpOnly `auth-jwt` del dominio del backend: el
 * cliente no puede leerla ni saber cuándo caduca. Pero el login y cada refresh
 * devuelven el mismo token en el body (`access`) junto con `access_expiration`,
 * y con eso `v1_api` renueva ANTES de pedir en lugar de esperar la ronda de 401
 * de la primera carga tras 15 min sin actividad.
 *
 * Se guarda en HORA LOCAL: el momento en que llegó la respuesta más la
 * duración del token (`exp - iat` del JWT). `access_expiration` está en hora
 * del servidor y compararla con `Date.now()` fallaba con el reloj del equipo
 * adelantado: cada vencimiento nacía vencido y cada petición pedía un refresh.
 * Si el JWT no se puede leer, se usa `access_expiration` solo si, con el reloj
 * local, todavía no cae dentro del margen; si no, no se guarda nada. Un reloj
 * mal puesto nunca deja las cosas peor que antes de EC-1060.
 *
 * Vive en `localStorage` porque tiene que sobrevivir a la recarga y porque la
 * cookie es la misma en todas las pestañas: el refresh de una pestaña vale
 * para las demás, que leen la clave en cada petición (sin caché en memoria).
 * No es un secreto (solo una fecha), pero es de la sesión: se borra en cada
 * límite de sesión (`clearSessionClientState`, EC-848). Va por
 * `safeLocalStorage` (EC-852): un almacenamiento bloqueado o lleno nunca
 * rompe una página, solo deja la clave sin guardar.
 *
 * Sin el dato (ausente, ilegible o borrado), `v1_api` se comporta como antes:
 * renueva solo al recibir un 401.
 */
export const ACCESS_EXPIRATION_STORAGE_KEY = "erp-access-expiration";

/**
 * Margen antes del vencimiento en el que ya se renueva: una petición que sale
 * a 5 s de caducar puede llegar al backend ya vencida.
 */
export const ACCESS_EXPIRATION_MARGIN_MS = 30_000;

/** Fecha ISO → milisegundos, o `null` si no es una fecha. */
const parseIsoMs = (value: unknown): number | null => {
  if (typeof value !== "string" || value.trim() === "") return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
};

/**
 * Duración del token en ms (`exp - iat` de su payload), o `null` si no es un
 * JWT legible. No verifica la firma: solo se usa para saber cuándo renovar.
 */
const jwtLifetimeMs = (token: unknown): number | null => {
  if (typeof token !== "string") return null;
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const { exp, iat } = JSON.parse(atob(base64)) as { exp?: unknown; iat?: unknown };
    if (typeof exp !== "number" || typeof iat !== "number") return null;
    const lifetime = (exp - iat) * 1000;
    return Number.isFinite(lifetime) && lifetime > 0 ? lifetime : null;
  } catch {
    return null;
  }
};

/**
 * Vencimiento en hora local de un token recién recibido (respuesta del login
 * o del refresh), o `null` si no hay uno fiable. Se calcula AL RECIBIR la
 * respuesta (`receivedAt`): el login puede esperar minutos en otra pantalla
 * antes de entrar.
 */
export const localAccessExpiration = (
  response: { access?: unknown; access_expiration?: unknown } | null | undefined,
  receivedAt: number = Date.now()
): number | null => {
  const lifetime = jwtLifetimeMs(response?.access);
  if (lifetime !== null) return receivedAt + lifetime;
  // Sin JWT legible: la fecha del servidor, solo si el reloj local no la da
  // ya por vencida (con el reloj adelantado se volvería al camino del 401).
  const serverMs = parseIsoMs(response?.access_expiration);
  if (serverMs === null || serverMs - ACCESS_EXPIRATION_MARGIN_MS <= receivedAt) return null;
  return serverMs;
};

/**
 * Guarda un vencimiento ya calculado en hora local (`localAccessExpiration`).
 * `null` o un valor no numérico BORRA lo guardado: mejor volver al camino del
 * 401 que fiarse de la fecha de un token anterior.
 */
export const saveAccessExpiration = (localMs: number | null | undefined): void => {
  if (typeof localMs !== "number" || !Number.isFinite(localMs)) {
    clearAccessExpiration();
    return;
  }
  safeLocalStorage.setItem(ACCESS_EXPIRATION_STORAGE_KEY, new Date(localMs).toISOString());
};

/** Vencimiento guardado en ms (hora local), o `null` si no hay uno legible. */
export const readAccessExpiration = (): number | null =>
  parseIsoMs(safeLocalStorage.getItem(ACCESS_EXPIRATION_STORAGE_KEY));

export const clearAccessExpiration = (): void => {
  safeLocalStorage.removeItem(ACCESS_EXPIRATION_STORAGE_KEY);
};

/**
 * ¿Hay que renovar antes de pedir? Solo si se CONOCE el vencimiento y ya pasó
 * o cae dentro del margen. Sin dato devuelve `false`: decide el 401, como antes.
 */
export const isAccessTokenExpiring = (now: number = Date.now()): boolean => {
  const expiration = readAccessExpiration();
  return expiration !== null && expiration - ACCESS_EXPIRATION_MARGIN_MS <= now;
};
