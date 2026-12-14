import axios, { CanceledError, InternalAxiosRequestConfig } from "axios";
import { refreshToken } from "@/src/features/auth/services/actions";
import {
  isSignOutUnderway,
  signOutToLogin,
} from "@/src/features/auth/utils/clientSessionState";
import {
  clearAccessExpiration,
  isAccessTokenExpiring,
  localAccessExpiration,
  saveAccessExpiration,
} from "@/src/features/auth/utils/accessTokenExpiration";
import { DEFAULT_REQUEST_TIMEOUT_MS } from "@/src/constants/httpTimeouts";
import { assertJsonResponse } from "@/src/utils/assertJsonResponse";

/**
 * Marcas que el interceptor deja en la config de cada petición:
 * - `_retry`: ya se reintentó una vez tras un 401; otro 401 cierra la sesión.
 * - `_refreshGeneration`: cuántos refresh habían TERMINADO cuando salió (ver
 *   `refreshGeneration`). Un 401 de una petición que salió antes del último
 *   refresh se reintenta sin pedir otro.
 */
interface RetryableConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
  _refreshGeneration?: number;
}

/**
 * `timeout`: tope por defecto de cada petición (EC-939); una llamada lenta pasa
 * el suyo (`SLOW_REQUEST_TIMEOUT_MS`) y el reintento tras el refresh lo conserva,
 * porque reenvía la misma config. `clarifyTimeoutError`: un timeout llega con
 * código `ETIMEDOUT` y no con `ECONNABORTED`, que es también el de una petición
 * que aborta el navegador; ver `isRequestTimeoutError`. Axios fusiona
 * `transitional` con sus valores por defecto, así que el parseo de JSON no cambia.
 */
const v1_api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
  proxy: false,
  timeout: DEFAULT_REQUEST_TIMEOUT_MS,
  transitional: { clarifyTimeoutError: true },
});

/**
 * Renovación de sesión compartida (single-flight): mientras hay un refresh en
 * curso, quien lo necesite (la comprobación previa de una petición o un 401)
 * espera ESTA promesa en lugar de lanzar otro. Al terminar con éxito guarda el
 * vencimiento del token nuevo en hora local (EC-1060) y suma una generación.
 *
 * Si falla, decide según la causa:
 * - El backend RECHAZA el refresh token (401/403 del endpoint de refresh; un
 *   refresh token vencido, ausente o de un usuario inactivo responde 401):
 *   cierra la sesión aquí mismo, como el camino del 401 de siempre. Quien
 *   esperaba el refresh lo ve con `isSignOutUnderway()` y no sale a la red.
 * - Red, tope (EC-939) o un 5xx: borra el vencimiento guardado (se vuelve al
 *   camino del 401) y deja que cada quien siga como antes de EC-1060. Si el
 *   refresh lo lanzó un 401, su manejador cierra la sesión como siempre.
 */
let refreshInFlight: Promise<void> | null = null;

/**
 * Cuántos refresh han terminado con éxito en esta carga de página. Es el
 * "momento" del último refresh: una petición que salió con una generación
 * menor llevaba la cookie anterior, así que su 401 no dice nada de la actual.
 * Un contador y no la hora para no depender del reloj ni de dos eventos en el
 * mismo milisegundo.
 */
let refreshGeneration = 0;

const runRefresh = (): Promise<void> => {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const data = await refreshToken();
        // Sin vencimiento fiable en la respuesta se borra el guardado: se
        // vuelve al camino del 401, como antes de EC-1060.
        saveAccessExpiration(localAccessExpiration(data));
        refreshGeneration += 1;
      } catch (error) {
        if (isRefreshRejected(error)) forceSignOut();
        else clearAccessExpiration();
        throw error;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
};

/** ¿El backend rechazó el refresh token (y no un fallo de red, tope o 5xx)? */
const isRefreshRejected = (error: unknown): boolean => {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  return status === 401 || status === 403;
};

/**
 * Lo más que una petición espera al refresh previo antes de salir. El refresh
 * no se aborta: sigue en curso, y si la petición recibe un 401 se une a él
 * (single-flight) en vez de lanzar otro. Muy por debajo del tope de 30 s
 * (EC-939), para que un refresh colgado no detenga la página si el token
 * todavía servía.
 */
export const PROACTIVE_REFRESH_WAIT_MS = 10_000;
let proactiveRefreshWaitMs = PROACTIVE_REFRESH_WAIT_MS;

/** Solo para pruebas: acorta la espera máxima del refresh previo. */
export const setProactiveRefreshWaitMsForTests = (ms: number = PROACTIVE_REFRESH_WAIT_MS) => {
  proactiveRefreshWaitMs = ms;
};

/** Espera `refresh` a lo más `ms`; nunca rechaza (el resultado lo decide `runRefresh`). */
const waitForRefresh = async (refresh: Promise<void>, ms: number): Promise<void> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      refresh.catch(() => undefined),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

/** Solo para pruebas: devuelve el estado del refresh al de una carga nueva. */
export const resetRefreshStateForTests = () => {
  refreshInFlight = null;
  refreshGeneration = 0;
};

/**
 * Cierra la sesión de forma garantizada: `signOutToLogin` limpia el estado del
 * usuario (EC-842, EC-848) y navega a `/auth/logout`, que borra la cookie de
 * sesión en el servidor (EC-851). Es síncrono y no hace peticiones, y repetirlo
 * en la misma carga no anota otro intento en la guarda contra ciclos, así que
 * no necesita latch propio.
 */
const forceSignOut = (): void => {
  if (typeof window === "undefined") return;
  signOutToLogin();
};

/**
 * Interceptor de petición: renueva ANTES de pedir (EC-1060).
 *
 * - Si ya hay un refresh en curso, la petición lo espera para salir con la
 *   cookie nueva.
 * - Si se conoce el vencimiento del access token y ya pasó o está a menos de
 *   `ACCESS_EXPIRATION_MARGIN_MS`, lanza el refresh compartido y lo espera. Así
 *   la primera carga tras 15 min sin actividad hace UN refresh y ninguna
 *   petición recibe 401, en vez de una ronda de 401 y luego el refresh.
 * - Espera a lo más `PROACTIVE_REFRESH_WAIT_MS`; pasado ese tiempo la petición
 *   sale sin abortar el refresh, y su 401, si llega, se une a ese mismo
 *   refresh.
 * - Si al terminar de esperar ya hay un cierre de sesión en marcha (el backend
 *   rechazó el refresh token), rechaza sin salir a la red.
 * - Si el refresh falló por red o tope, `runRefresh` ya borró el vencimiento:
 *   la petición sale como antes de EC-1060 y, si recibe un 401, intenta el
 *   refresh de siempre (un segundo refresh) y cierra la sesión si vuelve a
 *   fallar.
 * - Sin vencimiento conocido no hace nada: decide el 401, como antes.
 *
 * Solo en el navegador (el servidor no llama al backend, ver CLAUDE.md) y no
 * durante un cierre de sesión. El refresh va por `api` con su tope (EC-939);
 * el tope de esta petición empieza a contar cuando sale.
 */
v1_api.interceptors.request.use(async (config: RetryableConfig) => {
  if (typeof window !== "undefined" && !isSignOutUnderway()) {
    const pending = refreshInFlight ?? (isAccessTokenExpiring() ? runRefresh() : null);
    if (pending) {
      await waitForRefresh(pending, proactiveRefreshWaitMs);
      if (isSignOutUnderway()) {
        throw new CanceledError("Cierre de sesión en curso: la petición no se envía.");
      }
    }
  }
  config._refreshGeneration = refreshGeneration;
  return config;
});

/**
 * Interceptor de respuesta con lógica de refresh token.
 *
 * Flujo ante un 401:
 *   1. Si ya hay un cierre de sesión en marcha en esta carga (navegando, o detenido en
 *      la pantalla de error de la guarda), no intenta otro refresh: rechaza sin red.
 *   2. Si el retry también falla con 401 (_retry = true), cierra la sesión directamente.
 *   3. Si la petición salió ANTES del último refresh terminado (`_refreshGeneration`
 *      menor), llevaba la cookie anterior: se reintenta una vez sin otro refresh
 *      (EC-1060). Pasaba en frío, con los 401 repartidos en varios segundos.
 *   4. Si hay un refresh en curso, lo espera y reintenta; si no, lo inicia. Es el
 *      mismo refresh compartido que usa la comprobación previa (`runRefresh`).
 *   5. Si el refresh falla (refresh token expirado), cierra la sesión (`forceSignOut`)
 *      y cada petición que lo esperaba rechaza con su propio 401. Un refresh que vence
 *      el tope de `api` (EC-939) falla igual, así que ninguna espera más que ese tope.
 *
 * Al ser cookie-based (withCredentials: true), el backend gestiona los Set-Cookie:
 * el browser envía auth-refresh-jwt en la llamada refresh y recibe el nuevo auth-jwt.
 *
 * Una respuesta exitosa que no es JSON se rechaza en el manejador de ÉXITO
 * (`assertJsonResponse`, EC-1104). Axios no pasa ese rechazo al manejador de
 * error de este mismo interceptor, así que nunca entra al flujo del 401; un
 * reintento tras el refresh vuelve a pasar por aquí y se revisa igual.
 */
v1_api.interceptors.response.use(
  (response) => assertJsonResponse(response),
  async (error) => {
    const originalRequest = error.config as RetryableConfig | undefined;
    const is401 = error.response?.status === 401;

    // Sin 401 o sin config de solicitud → propagar el error directamente
    if (!is401 || !originalRequest) {
      return Promise.reject(error);
    }

    // Ya se está cerrando la sesión (EC-851): otro refresh solo sumaría
    // peticiones contra una sesión que ya se dio por perdida.
    if (isSignOutUnderway()) {
      forceSignOut();
      return Promise.reject(error);
    }

    // El retry también falló con 401 → sesión inválida, cerrar sesión
    if (originalRequest._retry) {
      forceSignOut();
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    // Salió con la cookie anterior al último refresh: basta con reintentarla.
    const sentGeneration = originalRequest._refreshGeneration ?? refreshGeneration;
    if (sentGeneration < refreshGeneration && !refreshInFlight) {
      return v1_api(originalRequest);
    }

    try { // Esperar el refresh en curso o iniciarlo
      await runRefresh();
    } catch { // El refresh falló → cerrar sesión
      forceSignOut();
      return Promise.reject(error);
    }
    return v1_api(originalRequest);
  }
);

export { v1_api };
