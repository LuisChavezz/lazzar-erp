import { isAxiosError } from "axios";
import { extractErrorMessage } from "./extractErrorMessage";
import { firstDrfFieldMessage } from "./firstDrfFieldMessage";

/** ¿Es un 400 con el motivo por campo (un objeto sin la clave `error`)? */
const isFieldRejection = (error: unknown): boolean => {
  if (!isAxiosError(error) || error.response?.status !== 400) return false;
  const data: unknown = error.response.data;
  return typeof data === "object" && data !== null && !("error" in data);
};

/**
 * Mensaje de error de un listado con filtros de servidor. Solo un 400 sin la
 * clave `error` trae el motivo por campo (`{"fecha_fin": "No puede ser…"}`) y se
 * muestra su texto. Cualquier otra respuesta pasa por `extractErrorMessage`: en
 * ella la primera clave con texto puede ser un código técnico, no el motivo.
 */
export const listErrorMessage = (error: unknown, fallback: string): string =>
  (isFieldRejection(error) ? firstDrfFieldMessage(error) : undefined) ??
  extractErrorMessage(error, fallback);
