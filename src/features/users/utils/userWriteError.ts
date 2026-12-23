import { AxiosError } from "axios";
import { handleDrfWriteError } from "@/src/utils/drfWriteErrors";
import { firstDrfMessage, firstNestedFieldMessage } from "@/src/utils/firstDrfMessage";
import { USER_FORM_FIELDS, type UserFormField } from "../schemas/user.schema";

/**
 * Error al guardar un usuario: pinta en su campo lo que el formulario muestra y
 * devuelve el texto del toast, que trae el motivo de lo que no muestra
 * (`empresa`, `non_field_errors`, un 403…; EC-1171).
 *
 * `handleDrfWriteError` solo lee mensajes de primer nivel; los de una lista
 * (`roles: {"0": ["..."]}`) se completan aquí.
 */
export const handleUserWriteError = (
  error: unknown,
  fallback: string,
  setFieldError: (field: UserFormField, message: string) => void
): string => {
  const data: unknown =
    error instanceof AxiosError && error.response?.status === 400 ? error.response.data : undefined;
  if (data && typeof data === "object") {
    for (const field of USER_FORM_FIELDS) {
      const value = (data as Record<string, unknown>)[field];
      const nested = firstDrfMessage(value) ? undefined : firstNestedFieldMessage(value);
      if (nested) setFieldError(field, nested);
    }
  }
  return handleDrfWriteError(error, fallback, USER_FORM_FIELDS, setFieldError);
};
