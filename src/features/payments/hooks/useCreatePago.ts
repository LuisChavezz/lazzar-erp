import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { isActionOutcomeUnknown } from "@/src/utils/actionOutcome";
import { parseLineItemsDrfError, type ParsedLineItemsError } from "@/src/utils/parseLineItemsDrfError";
import { createPago } from "../services/actions";
import { refreshPagoEffects } from "./refreshPagoLists";

/** Campos de cabecera que el backend puede señalar en un `400`. */
export type PagoHeaderErrorField =
  | "proveedor"
  | "cuenta_bancaria"
  | "fecha_pago"
  | "metodo_pago"
  | "referencia"
  | "referencia_operacion"
  | "observaciones"
  // El cuadre `|suma − total_pagado| <= 0.01` lo reporta el backend en ESTA
  // llave, no en `pago_detalles`: es un error de CABECERA aunque su causa esté
  // repartida entre las líneas.
  | "total_pagado";

/**
 * Error de alta de pago normalizado (ver `ParsedLineItemsError`): banner de
 * "todo o nada", errores de cabecera (incluido el cuadre en `total_pagado`) y
 * errores por línea indexados por posición.
 */
export interface ParsedPagoError extends ParsedLineItemsError<PagoHeaderErrorField> {
  /**
   * El backend no respondió (`isActionOutcomeUnknown`): el pago pudo haberse
   * registrado. NO se puede afirmar que no se guardó nada.
   */
  unconfirmed?: boolean;
}

/** Aviso de un alta sin respuesta: repetirla podría registrar el pago dos veces. */
export const PAGO_CREATE_UNCONFIRMED_MESSAGE =
  "No se recibió respuesta del servidor: el pago pudo haberse registrado. Cierra este formulario y revisa la lista de pagos y el saldo de las cuentas por pagar antes de volver a intentarlo.";

const HEADER_FIELDS: PagoHeaderErrorField[] = [
  "proveedor",
  "cuenta_bancaria",
  "fecha_pago",
  "metodo_pago",
  "referencia",
  "referencia_operacion",
  "observaciones",
  "total_pagado",
];

/**
 * Normaliza el error de `POST /finanzas/pagos/` con el parser compartido de
 * documentos con líneas. Pagos conserva su reparto de siempre: una lista de
 * strings en `pago_detalles` se pinta por POSICIÓN (cada string en su línea), y
 * un string suelto va al banner.
 */
export function parsePagoError(error: unknown): ParsedPagoError {
  if (isActionOutcomeUnknown(error)) {
    return {
      unconfirmed: true,
      formError: PAGO_CREATE_UNCONFIRMED_MESSAGE,
      fieldErrors: {},
      lineErrors: {},
      messages: [PAGO_CREATE_UNCONFIRMED_MESSAGE],
    };
  }
  return parseLineItemsDrfError(error, {
    linesKey: "pago_detalles",
    headerFields: HEADER_FIELDS,
    genericMessage: "Error al registrar el pago.",
    validationMessage: "Error de validación al registrar el pago.",
  });
}

/**
 * Mutación de alta de pago. `onServerError` recibe el error ya normalizado para
 * que el formulario lo reparta entre el banner de "todo o nada", los campos de
 * cabecera y las líneas.
 *
 * Relee todo lo que mueve un pago aplicado (`refreshPagoEffects`): el listado con
 * todos sus filtros, las CxP, la cuenta bancaria y las pólizas. La respuesta del
 * alta no se escribe en la lista: no trae la moneda ni los folios de factura.
 *
 * Si la petición se corta sin respuesta, el pago pudo registrarse: avisa y relee
 * lo mismo. Esa promesa se DEVUELVE, así que la mutación (y con ella el
 * formulario y su diálogo) sigue ocupada hasta que termina la relectura.
 */
export const useCreatePago = (
  onServerError?: (parsed: ParsedPagoError) => void,
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createPago,
    onSuccess: () => {
      void refreshPagoEffects(queryClient);
      toast.success("Pago registrado correctamente");
    },
    onError: (error) => {
      const parsed = parsePagoError(error);
      onServerError?.(parsed);

      const toastMessage =
        parsed.messages.length > 0
          ? parsed.messages.join("\n")
          : parsed.formError ?? "Error al registrar el pago";
      toast.error(toastMessage);
      if (!parsed.unconfirmed) return;
      return Promise.all([
        refreshPagoEffects(queryClient),
        // Las del selector no están en pantalla: la invalidación no las relee.
        queryClient.refetchQueries({ queryKey: ["cuentas-por-pagar"], type: "inactive" }),
      ]);
    },
  });
};
