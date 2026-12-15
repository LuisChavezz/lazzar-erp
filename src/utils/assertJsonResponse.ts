import { AxiosError, AxiosHeaders, isAxiosError, type AxiosResponse } from "axios";

/**
 * Respuestas que no traen cuerpo por definición: un `204 No Content` (los
 * borrados) o un `205 Reset Content`. Llegan sin `Content-Type` y son válidas.
 */
const NO_CONTENT_STATUSES = new Set([204, 205]);

/** `application/json` o cualquier tipo con sufijo `+json` (`application/problem+json`). */
const JSON_CONTENT_TYPE = /^(?:application\/json|[\w.-]+\/[\w.+-]+\+json)\s*(?:;|$)/i;

/** ¿El valor de `Content-Type` es de JSON? Ignora los parámetros (`; charset=utf-8`). */
export const isJsonContentType = (value: unknown): boolean =>
  typeof value === "string" && JSON_CONTENT_TYPE.test(value.trim());

/** Texto técnico del error (no es para el usuario: los parsers usan su respaldo). */
export const NON_JSON_RESPONSE_ERROR = "La respuesta del servidor no es JSON";

/**
 * Rechaza una respuesta EXITOSA que no es JSON (EC-1104, #553). Sin
 * `responseType`, Axios entrega un cuerpo que no puede leer como JSON (la
 * página HTML de un proxy, de Vercel o de la propia app de Next cuando falta
 * `NEXT_PUBLIC_API_URL`) como un string y sin error: los hooks lo exponían como
 * si fuera la forma esperada y la vista caía en el error boundary
 * (`branches.some is not a function`).
 *
 * Solo revisa las peticiones que esperan JSON (`responseType` ausente o
 * `"json"`): una descarga con `responseType: "blob"` (reportes, PDF fusionado)
 * pasa sin tocar, igual que un `204`/`205`. Un `200` vacío SIN `Content-Type`
 * de JSON también se rechaza; uno vacío CON `application/json` pasa como lo
 * deja Axios (`data === ""`).
 *
 * El error es un `AxiosError` con código `ERR_BAD_RESPONSE` y la `response`
 * adjunta, así que la consulta termina en error (`isInitialError` de
 * `useGuardedQuery`) y los parsers de siempre caen a su texto de respaldo:
 * el cuerpo no trae `{ error }` ni es un 400/403/409. Se reconoce con
 * `isNonJsonResponseError`.
 */
export const assertJsonResponse = <T>(response: AxiosResponse<T>): AxiosResponse<T> => {
  const responseType = response.config?.responseType;
  if (responseType && responseType !== "json") return response;
  if (NO_CONTENT_STATUSES.has(response.status)) return response;
  const contentType = AxiosHeaders.from(response.headers as AxiosHeaders).get("content-type");
  if (isJsonContentType(contentType)) return response;
  throw new AxiosError(
    NON_JSON_RESPONSE_ERROR,
    AxiosError.ERR_BAD_RESPONSE,
    response.config,
    response.request,
    response,
  );
};

/**
 * ¿El servidor respondió con éxito pero el cuerpo no es JSON
 * (`assertJsonResponse`)? Axios usa `ERR_BAD_RESPONSE` también para un 5xx,
 * así que se distingue por el estatus: aquí la respuesta NO es de error.
 */
export const isNonJsonResponseError = (error: unknown): boolean =>
  isAxiosError(error) &&
  error.code === AxiosError.ERR_BAD_RESPONSE &&
  !!error.response &&
  error.response.status < 400;
