import { isAxiosError } from "axios";

/**
 * `true` si el backend pide volver a conectar la cuenta de Google: un `400` con
 * `reconnect_required: true` en el cuerpo. `calendar/events` lo responde cuando
 * Google revocó el acceso (Google 401/403, o `invalid_grant` al renovar el
 * token) (nucleo-erp#1773). Es definitivo: reintentar daría lo mismo, solo
 * reconectar lo resuelve. Un 400 de Google por otra causa no lo trae, y una
 * caída, un 429 o la falta de red son 502.
 */
export const isGoogleReconnectRequired = (error: unknown): boolean => {
  if (!isAxiosError(error) || error.response?.status !== 400) return false;
  const data: unknown = error.response.data;
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { reconnect_required?: unknown }).reconnect_required === true
  );
};
