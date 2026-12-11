import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { AxiosError } from "axios";
import { firstDrfMessage } from "@/src/utils/firstDrfMessage";
import { drfLineMessages } from "@/src/utils/drfLineErrors";
import { isCreateOutcomeUnknown, unknownOutcomeCauseWithDetail } from "@/src/utils/actionOutcome";
import { readableTextBody } from "@/src/utils/requestFailureMessage";
import { createShipment } from "../services/actions";
import { invalidateAfterShipmentCreation } from "../utils/invalidateAfterShipmentCreation";

/**
 * Mensajes de "dato desactualizado": la línea ya se despachó entre que se
 * cargó el formulario y se envió (otro despacho la consumió). NO es un error
 * fatal — el formulario recarga el onboarding, la línea reaparece marcada
 * como "Ya enviada" y se puede reintentar con el resto. Mismo criterio que
 * `STALE_DATA_RE` en `useCreatePacking`/`useCreatePicking`.
 *
 * Solo cubre "ya fue despachado". "No pertenecen al packing seleccionado" NO
 * entra aquí: no es una carrera entre operadores sino una incongruencia entre
 * lo enviado y el packing elegido, que merece un error visible.
 */
const STALE_DATA_RE = /ya fue despachad/i;

/**
 * `despacho_detalle` puede llegar en TRES formas distintas (confirmado contra
 * el backend — una más que packing):
 *
 *  1. Arreglo de strings a nivel de campo del serializer, p. ej.
 *     `["This field is required."]`.
 *  2. STRING plano (no arreglo) para los rechazos del servicio
 *     (`_resolve_requested_rows`): `"Debe enviar al menos una línea para
 *     despachar."`, `"Los siguientes packing_detalle no pertenecen al packing
 *     seleccionado: [88, 91]"`, `"El packing_detalle 21 ya fue despachado."`.
 *  3. Un error POR LÍNEA enviada (forma estándar de un `ListSerializer`
 *     cuando el rechazo es de un CAMPO dentro de una línea): dict con solo las
 *     líneas que fallaron (`{"1": {"packing_detalle": ["..."]}}`, DRF 3.18) o
 *     lista alineada (`[{}, {"packing_detalle": ["..."]}]`).
 *
 * `firstDrfMessage` ya resuelve (1) y (2) —acepta string y arreglo de
 * strings—; `drfLineMessages` agrega (3) con el primer mensaje de CADA línea
 * que falló. En la práctica (3) es defensiva: la UI arma las líneas desde
 * casillas sobre filas del propio onboarding, así que `packing_detalle` nunca
 * puede faltar ni ser menor a 1.
 */
const despachoDetalleMessages = (value: unknown): string[] => drfLineMessages(value);

/**
 * Error de creación de despacho, normalizado desde el contrato del backend.
 *
 * Sin `fieldErrors`: el formulario no tiene inputs a los que atribuir un
 * error (el packing se elige en una lista buscable y las líneas son casillas),
 * así que todo mensaje va al banner.
 *
 * `staleData` marca el caso de línea ya despachada, que el formulario trata
 * recargando datos en lugar de mostrar un error terminal.
 */
export interface ParsedShipmentError {
  formError?: string;
  messages: string[];
  staleData: boolean;
  /**
   * Sin respuesta legible (`isCreateOutcomeUnknown`: red, timeout o 5xx): el
   * envío pudo haberse registrado. El alta no lleva `Idempotency-Key`, así que
   * se pide revisar el listado antes de registrarlo otra vez (EC-1087).
   */
  unconfirmed: boolean;
}

/** Banner y toast de un envío cuyo resultado no se sabe. */
export const shipmentUnconfirmedMessage = (error: unknown) =>
  `${unknownOutcomeCauseWithDetail(error)} El envío pudo haberse registrado: no lo registres otra vez hasta comprobar si sus líneas ya salieron.`;

/**
 * Toast del 400 "ya fue despachado" cuando en ESTE diálogo hubo antes un envío
 * sin respuesta: lo más probable es que ese intento sí se registrara.
 */
export const SHIPMENT_OWN_ATTEMPT_STALE_TOAST =
  "Esas líneas ya salieron, muy probablemente con tu intento anterior, cuya respuesta no llegó. Revisa el listado de envíos.";

/**
 * Normaliza el error de `POST /wms/despachos/`. Cubre las TRES formas del
 * contrato:
 *
 *  A. Arreglo plano a nivel RAÍZ (`["mensaje"]`) — validaciones de contexto
 *     de `_validate_context`: empresa no asignada, packing de otra empresa,
 *     packing cancelado, sin acceso a la sucursal.
 *  B. Objeto con clave y ARREGLO de strings (DRF estándar):
 *     `{"packing": ["This field is required."]}`, o `despacho_detalle` con un
 *     objeto por posición.
 *  C. Objeto con clave y STRING plano (rechazos de servicio):
 *     `{"despacho_detalle": "Debe enviar al menos una línea para despachar."}`,
 *     o la falta de existencia al sacar las prendas del inventario
 *     (`"No hay existencia en EMBARQUE para despachar …: faltan N."`; EMBARQUE
 *     desde nucleo-erp#1842, APARTADOS en packings creados antes).
 *
 * Siempre devuelve un objeto (nunca `null`): ante un error inesperado deja un
 * `formError` genérico para que el banner siempre aparezca.
 */
export function parseShipmentError(error: unknown): ParsedShipmentError {
  const result: ParsedShipmentError = {
    messages: [],
    staleData: false,
    unconfirmed: false,
  };

  const finalize = (): ParsedShipmentError => {
    result.staleData = result.messages.some((message) => STALE_DATA_RE.test(message));
    return result;
  };

  if (!(error instanceof AxiosError)) {
    result.formError = "Error al registrar el envío.";
    return finalize();
  }

  // Sin respuesta legible: pudo registrarse. Nunca el texto crudo de axios
  // ("Network Error") ni la página HTML de un 500 (EC-1087).
  if (isCreateOutcomeUnknown(error)) {
    result.formError = shipmentUnconfirmedMessage(error);
    result.messages.push(result.formError);
    result.unconfirmed = true;
    return finalize();
  }

  const data = error.response?.data;

  // Respuesta en texto plano legible. Una página HTML no es un mensaje.
  if (typeof data === "string") {
    const text = readableTextBody(data);
    result.formError = text ?? "Error al registrar el envío.";
    if (text) result.messages.push(text);
    return finalize();
  }

  // Forma A: arreglo plano a nivel raíz.
  if (Array.isArray(data)) {
    const messages = data
      .map((entry) => firstDrfMessage(entry))
      .filter((message): message is string => Boolean(message));
    if (messages.length > 0) {
      result.formError = messages[0];
      result.messages.push(...messages);
    } else {
      result.formError = "Error al registrar el envío.";
    }
    return finalize();
  }

  if (!data || typeof data !== "object") {
    result.formError = "Error al registrar el envío.";
    return finalize();
  }

  // Formas B y C: objeto con clave. `firstDrfMessage` no distingue entre un
  // string plano y un arreglo de strings, así que ambas se leen igual desde
  // aquí; solo `despacho_detalle` necesita el paso extra de la forma (3).
  const record = data as Record<string, unknown>;

  const detail = firstDrfMessage(record.detail);
  if (detail) {
    result.formError = detail;
    result.messages.push(detail);
  }
  const nonField = firstDrfMessage(record.non_field_errors);
  if (nonField) {
    result.formError = result.formError ?? nonField;
    result.messages.push(nonField);
  }

  // `packing` no tiene slot de error propio (se eligió de una lista ya
  // cargada) — se trata como error de operación, al banner.
  const packingMessage = firstDrfMessage(record.packing);
  if (packingMessage) {
    result.formError = result.formError ?? packingMessage;
    result.messages.push(packingMessage);
  }

  // `despacho_detalle` concentra los errores de línea: dato desactualizado,
  // línea ajena al packing, "al menos una línea" y —vía
  // `despachoDetalleMessages`— los de campo por posición (el primero al
  // banner, todos al toast).
  const detalleMessages = despachoDetalleMessages(record.despacho_detalle);
  if (detalleMessages.length > 0) {
    result.formError = result.formError ?? detalleMessages[0];
    result.messages.push(...detalleMessages);
  }

  // Fallback: cualquier otra clave desconocida contribuye al banner/toast.
  if (result.messages.length === 0) {
    Object.values(record).forEach((value) => {
      const message = drfLineMessages(value)[0];
      if (message) result.messages.push(message);
    });
    if (result.messages.length === 0) {
      result.formError = "Error de validación al registrar el envío.";
    }
  }

  if (!result.formError && result.messages.length > 0) {
    result.formError = result.messages[0];
  }

  return finalize();
}

/**
 * Mutación para crear un despacho. `onServerError` recibe el error ya
 * normalizado para que el formulario lo reparta entre el banner y —si
 * `staleData`— dispare la recarga del onboarding.
 *
 * Para el dato desactualizado se usa un toast NEUTRO (no de error): no es un
 * fallo del usuario, solo cambió la elegibilidad de una línea. Al registrarse
 * relee todo lo que cambia con un envío, incluidas las existencias: el despacho
 * crea la SALIDA de sus prendas (`invalidateAfterShipmentCreation`).
 *
 * Si no hay existencia suficiente en ese almacén el backend responde 400
 * `{"despacho_detalle": "No hay existencia en … faltan N."}` (string plano,
 * forma C de `parseShipmentError`), que llega tal cual al banner y al toast.
 */
export const useCreateShipping = (
  onServerError?: (parsed: ParsedShipmentError) => void,
  options: {
    /**
     * ¿Hubo en este diálogo un envío sin respuesta? Cambia el aviso del 400 "ya
     * fue despachado": el registro "ajeno" es muy probablemente ese intento.
     */
    hadUnconfirmedAttempt?: () => boolean;
  } = {},
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createShipment,
    onSuccess: () => {
      void invalidateAfterShipmentCreation(queryClient);
      toast.success("Envío registrado correctamente");
    },
    onError: (error) => {
      const parsed = parseShipmentError(error);
      onServerError?.(parsed);
      // Pudo registrarse: se relee lo que cambia con un envío para que el
      // listado lo muestre si quedó guardado.
      if (parsed.unconfirmed) void invalidateAfterShipmentCreation(queryClient);

      if (parsed.staleData) {
        toast(
          options.hadUnconfirmedAttempt?.()
            ? SHIPMENT_OWN_ATTEMPT_STALE_TOAST
            : "Alguna línea ya había sido enviada. Revisa la selección antes de volver a registrar.",
          { icon: "🔄" },
        );
        return;
      }

      const toastMessage =
        parsed.messages.length > 0
          ? parsed.messages.join("\n")
          : parsed.formError ?? "Error al registrar el envío";
      toast.error(toastMessage);
    },
  });
};
