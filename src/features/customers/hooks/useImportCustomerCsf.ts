import { useMutation } from "@tanstack/react-query";
import { drfToastMessage } from "@/src/utils/toastDrfError";
import { importCustomerCsf } from "../services/actions";

const CSF_IMPORT_FALLBACK = "No se pudo leer la constancia. Captura los datos manualmente.";

/**
 * Mensaje de un rechazo de `importar-csf/`: el del backend tal cual en un 400
 * (`{"archivo": ...}`: no es PDF, no tiene texto, sin RFC o RFC inválido), y
 * en español si no hubo respuesta legible.
 */
export const customerCsfErrorMessage = (error: unknown): string =>
  drfToastMessage(error, CSF_IMPORT_FALLBACK);

/**
 * Lee la constancia (`POST /terceros/clientes/importar-csf/`). No escribe
 * nada en el backend, así que no invalida ninguna consulta. Tampoco avisa con
 * toast: el formulario muestra el resultado (o el rechazo) junto a la acción,
 * donde se sigue capturando.
 */
export const useImportCustomerCsf = () =>
  useMutation({
    mutationKey: ["import-customer-csf"],
    mutationFn: importCustomerCsf,
  });
