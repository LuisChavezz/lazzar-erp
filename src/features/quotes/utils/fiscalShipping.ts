import type { QuoteFormValues } from "../schemas/quote.schema";

/**
 * Reglas de "Enviar al domicilio fiscal" (EC-1164), compartidas por el alta y la
 * edición de cotización y la edición del pedido en Mesa de Control. Puras: cada
 * hook guarda la copia (`ShippingCopy`) y escribe en su formulario el `shipping`
 * y el `checked` que regresan estas funciones.
 */

type FiscalField =
  | "direccionFiscal"
  | "coloniaFiscal"
  | "codigoPostalFiscal"
  | "ciudadFiscal"
  | "estadoFiscal";
type ShippingAddressField =
  | "direccionEnvio"
  | "coloniaEnvio"
  | "codigoPostalEnvio"
  | "ciudadEnvio"
  | "estadoEnvio";
type ShippingField = "destinatario" | "empresaEnvio" | ShippingAddressField;

type FiscalAddress = Pick<QuoteFormValues, FiscalField>;
/** El domicilio fiscal y los nombres que la casilla copia al envío. */
type FiscalSource = FiscalAddress & Pick<QuoteFormValues, "clienteNombre" | "razonSocial">;
type ShippingValues = Pick<QuoteFormValues, ShippingField>;

/** Los datos de envío que había antes de que la casilla los sobrescribiera. */
export type ShippingCopy = Record<ShippingField, string>;

interface FiscalShippingChange {
  checked: boolean;
  /** Campos de envío por escribir; los que no vienen se dejan como están. */
  shipping: Partial<ShippingCopy>;
  /** Lo que se devolverá al desmarcar; `null` si no hay nada que devolver. */
  copy: ShippingCopy | null;
}

const isBlank = (value: string | undefined) => !value?.trim();

/** Solo sirve completo: calle, colonia, C.P., ciudad y estado. */
export const isFiscalAddressUsable = (fiscal: FiscalAddress): boolean =>
  [
    fiscal.direccionFiscal,
    fiscal.coloniaFiscal,
    fiscal.codigoPostalFiscal,
    fiscal.ciudadFiscal,
    fiscal.estadoFiscal,
  ].every((value) => !isBlank(value));

/**
 * Por qué no se puede usar el domicilio fiscal, o `null` si se puede. El segundo
 * texto no afirma que al cliente le falte: si no está en el catálogo del usuario
 * (dado de baja o sin asignar), el formulario no lo conoce.
 */
export const getFiscalAddressBlockReason = (
  hasCustomer: boolean,
  fiscal: FiscalAddress,
): string | null => {
  if (!hasCustomer) return "Selecciona un cliente para poder enviar a su domicilio fiscal.";
  if (!isFiscalAddressUsable(fiscal)) {
    return "No se puede enviar al domicilio fiscal: el de este cliente está incompleto o no está disponible aquí.";
  }
  return null;
};

const copyShipping = (values: ShippingValues): ShippingCopy => ({
  destinatario: values.destinatario ?? "",
  empresaEnvio: values.empresaEnvio ?? "",
  direccionEnvio: values.direccionEnvio ?? "",
  coloniaEnvio: values.coloniaEnvio ?? "",
  codigoPostalEnvio: values.codigoPostalEnvio ?? "",
  ciudadEnvio: values.ciudadEnvio ?? "",
  estadoEnvio: values.estadoEnvio ?? "",
});

const shippingFromFiscal = (source: FiscalSource): ShippingCopy => ({
  destinatario: source.clienteNombre ?? "",
  empresaEnvio: source.razonSocial ?? "",
  direccionEnvio: source.direccionFiscal ?? "",
  coloniaEnvio: source.coloniaFiscal ?? "",
  codigoPostalEnvio: source.codigoPostalFiscal ?? "",
  ciudadEnvio: source.ciudadFiscal ?? "",
  estadoEnvio: source.estadoFiscal ?? "",
});

const EMPTY_SHIPPING_ADDRESS: Record<ShippingAddressField, string> = {
  direccionEnvio: "",
  coloniaEnvio: "",
  codigoPostalEnvio: "",
  ciudadEnvio: "",
  estadoEnvio: "",
};

/** El usuario marca o desmarca la casilla. `values`: los de ANTES del cambio. */
export const toggleFiscalShipping = (
  checked: boolean,
  values: FiscalSource & ShippingValues,
  copy: ShippingCopy | null,
): FiscalShippingChange => {
  if (!checked) return { checked: false, shipping: copy ?? {}, copy: null };
  if (!isFiscalAddressUsable(values)) return { checked: false, shipping: {}, copy };
  return { checked: true, shipping: shippingFromFiscal(values), copy: copyShipping(values) };
};

/**
 * El usuario elige un cliente (del buscador o recién creado).
 *
 * - `values`: los del formulario ANTES de escribir los datos del cliente nuevo.
 * - `customer`: los datos fiscales del cliente elegido.
 * - `selection`: `"first"` si no había cliente, `"other"` si había otro y
 *   `"same"` si se vuelve a elegir el que ya estaba.
 *
 * Con OTRO cliente no se guarda copia: la dirección que había era del anterior.
 * Con el primero o el MISMO sí: elegirlo no debe perder una dirección guardada o
 * escrita sin forma de recuperarla. Un borrador puede guardarse sin cliente y con
 * dirección, así que "sin cliente" no significa que no haya nada que conservar.
 */
export const selectCustomerShipping = (
  selection: "first" | "other" | "same",
  values: ShippingValues & Pick<QuoteFormValues, "enviarDomicilioFiscal">,
  customer: FiscalSource,
  copy: ShippingCopy | null,
): FiscalShippingChange => {
  const wasChecked = Boolean(values.enviarDomicilioFiscal);
  const fiscal = shippingFromFiscal(customer);
  const copyBeforeSelecting = () => {
    if (selection === "other") return null;
    // Ya marcada, el envío es el fiscal: la copia buena es la que había.
    if (wasChecked) return copy;
    const current = copyShipping(values);
    // Primer cliente sin nada capturado: desmarcar deja el fiscal, editable.
    return selection === "first" && Object.values(current).every(isBlank) ? null : current;
  };

  if (isFiscalAddressUsable(customer)) {
    return { checked: true, shipping: fiscal, copy: copyBeforeSelecting() };
  }

  if (selection !== "other") {
    // Los nombres solo rellenan huecos: lo que ya había no tendría vuelta atrás.
    const current = wasChecked && copy ? copy : copyShipping(values);
    return {
      checked: false,
      shipping: {
        ...current,
        destinatario: isBlank(current.destinatario) ? fiscal.destinatario : current.destinatario,
        empresaEnvio: isBlank(current.empresaEnvio) ? fiscal.empresaEnvio : current.empresaEnvio,
      },
      copy: null,
    };
  }

  return {
    checked: false,
    shipping: {
      destinatario: fiscal.destinatario,
      empresaEnvio: fiscal.empresaEnvio,
      ...EMPTY_SHIPPING_ADDRESS,
    },
    copy: null,
  };
};

/** Relación entre el cliente elegido y el que ya tenía el formulario. */
export const getCustomerSelection = (
  previousCustomerId: number,
  nextCustomerId: number,
): "first" | "other" | "same" => {
  if (previousCustomerId <= 0) return "first";
  return previousCustomerId === nextCustomerId ? "same" : "other";
};
