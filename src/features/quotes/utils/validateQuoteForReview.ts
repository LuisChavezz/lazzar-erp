/**
 * Utilidad de validación previa al envío de cotizaciones a revisión.
 *
 * Proyecta la cotización guardada a una estructura alineada con el formulario,
 * incorpora datos de onboarding para validar catálogos y campos derivados del
 * cliente, y devuelve una lista estructurada de errores legibles.
 */
import type {
  QuoteById,
  QuoteItem,
  QuoteOnboardingContext,
  QuoteOnboardingProduct,
  QuotePaymentCondition,
} from "../interfaces/quote.interface";
import type { QuoteFormValues } from "../schemas/quote.schema";
import {
  quoteReviewSchema,
  QUOTE_REVIEW_FIELD_LABELS,
} from "../schemas/quote-review.schema";
import { mapQuoteDetalleToItem } from "./mapQuoteDetalleToItem";
import { quoteCaptureDateKey } from "./quoteCaptureDate";
import { IVA_TASA_FIJA } from "../constants/iva";
import { ANTICIPO_MAYOR_AL_TOTAL_MESSAGE, isAnticipoMayorAlTotal } from "./quoteAmounts";

type OnboardingCustomer = QuoteOnboardingContext["busqueda"]["clientes"][number];
type QuoteReviewValidationInput = Omit<QuoteFormValues, "items" | "iva"> & {
  /**
   * La tasa GUARDADA, no la fija: así el schema (literal 16) detiene el envío a
   * revisión de una cotización anterior al IVA fijo que traiga 8 o 0.
   */
  iva: number;
  /** `null` en un borrador sin cliente: el schema lo trata como 0 ("Se requiere un cliente asociado"). */
  cliente: number | null;
  items: QuoteItem[];
};
type QuoteReviewValidationIssue = {
  path: Array<string | number>;
  message: string;
};

// ─── Tipos exportados ─────────────────────────────────────────────────────────

export interface QuoteReviewValidationError {
  /** Etiqueta legible del campo con error (ej. "Forma de pago"). */
  field: string;
  /** Mensaje de error descriptivo. */
  message: string;
}

// ─── Función principal ────────────────────────────────────────────────────────

/**
 * Valida que una cotización esté completa antes de enviarla a revisión.
 *
 * @param quote - Datos completos de la cotización obtenidos del servidor.
 * @param onboardingData - Contexto del onboarding (clientes, catálogos, vendedor), sin productos.
 * @param productsById - Productos de las partidas, pedidos por id (`producto_ids`,
 *   EC-1045): llegan también inactivos o sin variantes activas.
 * @returns Lista de errores de validación. Array vacío si la cotización es válida.
 */
export function validateQuoteForReview(
  savedQuote: QuoteById,
  onboardingData: QuoteOnboardingContext,
  productsById: ReadonlyMap<number, QuoteOnboardingProduct>
): QuoteReviewValidationError[] {
  // Partidas en orden de `id`: así las numera el backend al revisar lo
  // guardado («Partida N» del tope de reflejante, «Producto N»), y su retrieve
  // no garantiza ese orden. Una sola copia ordenada para que `items` y
  // `quote.detalles[i]` sigan alineados.
  const quote: QuoteById = {
    ...savedQuote,
    detalles: [...(savedQuote.detalles ?? [])].sort((a, b) => a.id - b.id),
  };
  const reviewInput = mapQuoteToReviewValidationInput(quote, onboardingData, productsById);
  const schemaIssues = getSchemaValidationIssues(reviewInput);
  const schemaIssuePaths = new Set(
    schemaIssues.map((issue) => getValidationPathKey(issue.path))
  );
  const catalogIssues = getCatalogValidationErrors(
    quote,
    reviewInput,
    onboardingData,
    productsById,
    schemaIssuePaths
  );

  const montosIssues = getMontosValidationIssues(quote, schemaIssuePaths);

  return mapValidationIssuesToErrors(
    dedupeValidationErrors([...schemaIssues, ...catalogIssues, ...montosIssues])
  );
}

/**
 * Anticipo ≤ gran total GUARDADO (EC-563, CO-03), la misma regla con la que el
 * backend rechaza `enviar-revision/`. Los negativos de anticipo, flete y seguros
 * ya los reporta el schema (`min(0)`); un anticipo negativo no se reporta además
 * como mayor al total, igual que en el backend.
 */
const getMontosValidationIssues = (
  quote: QuoteById,
  schemaIssuePaths: ReadonlySet<string>
): QuoteReviewValidationIssue[] =>
  !schemaIssuePaths.has("anticipo") && isAnticipoMayorAlTotal(quote.anticipo, quote.gran_total)
    ? [createValidationIssue(["anticipo"], ANTICIPO_MAYOR_AL_TOTAL_MESSAGE)]
    : [];

// ─── Proyección a valores de validación ───────────────────────────────────────

const reverseMapCondicionPago = (quote: QuoteById): QuotePaymentCondition => {
  if (quote.anticipo_total) return "100_anticipo";
  if (quote.anticipo_parcial) return "50_anticipo";
  if (quote.vendedor_autoriza) return "vendedor_autoriza";
  if (quote.pago_antes_embarque) return "pago_antes_embarque";
  if (quote.por_confirmar) return "por_confirmar";
  if (quote.otra_cantidad) return "otra_cantidad";
  return "100_anticipo";
};

const readOptionalNumberProperty = (source: object, key: string): number => {
  const value = Reflect.get(source, key);
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
};

const resolveRegimenFiscal = (
  customer: OnboardingCustomer | undefined,
  onboardingData: QuoteOnboardingContext
): string => {
  if (!customer) {
    return "";
  }

  const regimen = onboardingData.catalogos.regimenes_fiscales.find(
    (item) => item.value === String(customer.sat_regimen_fiscal_id)
  );

  return regimen?.value ?? customer.sat_regimen_fiscal__codigo ?? "";
};

const mapQuoteToReviewValidationInput = (
  quote: QuoteById,
  onboardingData: QuoteOnboardingContext,
  productsById: ReadonlyMap<number, QuoteOnboardingProduct>
): QuoteReviewValidationInput => {
  const customer = onboardingData.busqueda.clientes.find(
    (item) => item.id === quote.cliente
  );

  return {
    cliente: quote.cliente,
    clienteBusqueda: quote.cliente_razon_social || quote.cliente_nombre || "",
    clienteNombre: quote.cliente_nombre || "",
    razonSocial: quote.cliente_razon_social || "",
    rfc: customer?.rfc ?? "",
    regimenFiscal: resolveRegimenFiscal(customer, onboardingData),
    direccionFiscal: customer?.direccion_fiscal ?? "",
    coloniaFiscal: customer?.colonia ?? "",
    codigoPostalFiscal: customer?.codigo_postal ?? "",
    ciudadFiscal: customer?.ciudad ?? "",
    estadoFiscal: customer?.estado ?? "",
    persona_pagos: quote.persona_pagos || "",
    correo_facturas: quote.correo_facturas || "",
    telefono_pagos: quote.telefono_pagos || "",
    oc: quote.oc ?? undefined,
    forma_pago: quote.forma_pago || "",
    metodo_pago: quote.metodo_pago || "",
    uso_cfdi: quote.uso_cfdi || "",
    referenciarOcFactura: false,
    condicionPago: reverseMapCondicionPago(quote),
    condicionPagoMonto: Number(quote.monto) || 0,
    fecha: quoteCaptureDateKey(quote.created_at, ""),
    agente: onboardingData.vendedor.username || "",
    tipo_pedido: readOptionalNumberProperty(quote, "tipo_pedido"),
    destinatario: quote.destinatario || "",
    empresaEnvio: quote.empresa_envio || "",
    telefonoEnvio: quote.telefono_envio || "",
    celularEnvio: quote.celular_envio || "",
    direccionEnvio: quote.direccion_envio || "",
    coloniaEnvio: quote.colonia_envio || "",
    codigoPostalEnvio: quote.codigo_postal || "",
    ciudadEnvio: quote.ciudad_envio || "",
    estadoEnvio: quote.estado_envio || "",
    referenciasEnvio: quote.referencias || "",
    enviarDomicilioFiscal: false,
    embarcarConOtrosPedidos: false,
    embarque_parcial: Boolean(quote.embarque_parcial),
    comentarios_parcialidad: quote.comentarios_parcialidad || "",
    servicioEnvioActivo: Number(quote.envio) > 0,
    envio: Number(quote.envio) || 0,
    programaBordadosActivo: Number(quote.programa_bordados) > 0,
    programa_bordados: Number(quote.programa_bordados) || 0,
    bordadoPantalonesExtrasActivo: Number(quote.bordado_pantalones_extras) > 0,
    bordado_pantalones_extras: Number(quote.bordado_pantalones_extras) || 0,
    serigrafiaActivo: Number(quote.serigrafia) > 0,
    serigrafia: Number(quote.serigrafia) || 0,
    reflejanteActivo: Number(quote.reflejante) > 0,
    reflejante: Number(quote.reflejante) || 0,
    bordado_logotipo: Boolean(quote.bordado_logotipo),
    estatusPedido: "Pendiente",
    docRelacionado: `cotización-oc${(quote.oc ?? "").trim()}`,
    observaciones: quote.observaciones || "",
    flete: Number(quote.flete) || 0,
    seguros: Number(quote.seguros) || 0,
    anticipo: Number(quote.anticipo) || 0,
    iva: quote.iva ?? IVA_TASA_FIJA,
    moneda: quote.moneda || 0,
    items: (quote.detalles ?? []).map((detalle) =>
      mapQuoteDetalleToItem(detalle, productsById)
    ),
  };
};

/**
 * Un producto sirve para enviar a revisión si se cargó, está activo y tiene
 * alguna variante activa: exactamente los que traía el onboarding completo
 * antes de EC-1045. Pedidos por id llegan también los demás (`activo: false`,
 * `variantes: []`), y deben seguir fallando con "Selecciona un producto válido".
 */
export const isProductValidForReview = (
  product: QuoteOnboardingProduct | undefined
): product is QuoteOnboardingProduct =>
  product !== undefined && product.activo !== false && product.variantes.length > 0;

// ─── Validación del schema y catálogos ───────────────────────────────────────

const getSchemaValidationIssues = (
  reviewInput: QuoteReviewValidationInput
): QuoteReviewValidationIssue[] => {
  const result = quoteReviewSchema.safeParse(reviewInput);
  if (result.success) {
    return [];
  }

  return result.error.issues
    .map((issue) => ({
      path: normalizeIssuePath(issue.path),
      message: issue.message,
    }))
    .filter((issue) => !isMuestraDescripcionIssue(issue.path, reviewInput));
};

/**
 * En una muestra `descripcion` es copia de `producto_nombre_externo` (ver
 * `mapQuoteDetalleToItem`), así que una descripción vacía fallaba en los dos
 * campos. Se reporta solo `producto_nombre_externo`. Se filtra aquí y no en el
 * esquema porque `descripcion` lo exige también `quoteFormSchema`, que es el
 * esquema de guardado.
 */
const isMuestraDescripcionIssue = (
  path: readonly (string | number)[],
  reviewInput: QuoteReviewValidationInput
): boolean =>
  path.length === 3 &&
  path[0] === "items" &&
  path[2] === "descripcion" &&
  typeof path[1] === "number" &&
  reviewInput.items[path[1]]?.tipo === "muestra";

const getCatalogValidationErrors = (
  quote: QuoteById,
  reviewInput: QuoteReviewValidationInput,
  onboardingData: QuoteOnboardingContext,
  productsById: ReadonlyMap<number, QuoteOnboardingProduct>,
  schemaIssuePaths: ReadonlySet<string>
): QuoteReviewValidationIssue[] => {
  const errors: QuoteReviewValidationIssue[] = [];
  const customerExists = onboardingData.busqueda.clientes.some(
    (customer) => customer.id === quote.cliente
  );

  if (!customerExists) {
    pushCatalogValidationIssue(
      errors,
      schemaIssuePaths,
      ["cliente"],
      "Selecciona un cliente válido"
    );
  }

  validateCatalogSelection(
    reviewInput.forma_pago,
    onboardingData.catalogos.formas_pago.map((item) => item.value),
    ["forma_pago"],
    "Selecciona una forma de pago válida",
    errors,
    schemaIssuePaths
  );
  validateCatalogSelection(
    reviewInput.metodo_pago,
    onboardingData.catalogos.metodos_pago.map((item) => item.value),
    ["metodo_pago"],
    "Selecciona un método de pago válido",
    errors,
    schemaIssuePaths
  );
  validateCatalogSelection(
    reviewInput.uso_cfdi,
    onboardingData.catalogos.usos_cfdi.map((item) => item.value),
    ["uso_cfdi"],
    "Selecciona un uso de CFDI válido",
    errors,
    schemaIssuePaths
  );
  validateCatalogSelection(
    reviewInput.regimenFiscal,
    onboardingData.catalogos.regimenes_fiscales.map((item) => item.value),
    ["regimenFiscal"],
    "Selecciona un régimen fiscal válido",
    errors,
    schemaIssuePaths
  );

  if (
    typeof reviewInput.tipo_pedido === "number" &&
    reviewInput.tipo_pedido > 0 &&
    !onboardingData.catalogos.tipos_pedido.some(
      (item) => item.value === reviewInput.tipo_pedido
    )
  ) {
    pushCatalogValidationIssue(
      errors,
      schemaIssuePaths,
      ["tipo_pedido"],
      "Selecciona un tipo de pedido válido"
    );
  }

  (reviewInput.items ?? []).forEach((item, itemIndex) => {
    const rawDetail = quote.detalles[itemIndex];
    const pushCorteMangaIssue = () => {
      if (
        rawDetail?.tallas.some(
          (size) => size.lleva_corte_manga && !size.corte_manga_config?.tipo?.trim()
        )
      ) {
        pushCatalogValidationIssue(
          errors,
          schemaIssuePaths,
          ["items", itemIndex, "lleva_corte_manga"],
          "Configura el tipo de corte de manga"
        );
      }
    };

    // Una muestra no apunta al catálogo: producto, color y tallas por variante
    // no aplican. Su descripción, precio y tallas los cubre el esquema.
    if (item.tipo === "muestra") {
      pushCorteMangaIssue();
      return;
    }

    const product =
      item.productoId != null ? productsById.get(item.productoId) : undefined;

    // Mismo criterio que antes de EC-1045, cuando el onboarding solo traía
    // productos activos con alguna variante activa: uno inactivo, o sin
    // variantes activas, NO es válido. Ahora esos llegan (`producto_ids` los
    // incluye), así que se comprueba explícitamente.
    if (!isProductValidForReview(product)) {
      pushCatalogValidationIssue(
        errors,
        schemaIssuePaths,
        ["items", itemIndex, "productoId"],
        "Selecciona un producto válido"
      );
      return;
    }

    const colorId = item.colorId ?? 0;
    const hasColor = product.variantes.some((variant) => variant.color.id === colorId);

    if (!hasColor) {
      pushCatalogValidationIssue(
        errors,
        schemaIssuePaths,
        ["items", itemIndex, "colorId"],
        "Selecciona un color válido para el producto"
      );
    }

    const availableSizeIds = new Set(
      product.variantes
        .filter((variant) => variant.color.id === colorId)
        .map((variant) => variant.talla.id)
    );

    (item.tallas ?? []).forEach((size, sizeIndex) => {
      if (!availableSizeIds.has(size.tallaId)) {
        pushCatalogValidationIssue(
          errors,
          schemaIssuePaths,
          ["items", itemIndex, "tallas", sizeIndex, "tallaId"],
          "Selecciona una talla válida para el color elegido"
        );
      }
    });

    pushCorteMangaIssue();
  });

  return errors;
};

const validateCatalogSelection = (
  selectedValue: unknown,
  allowedValues: string[],
  path: (string | number)[],
  message: string,
  target: QuoteReviewValidationIssue[],
  schemaIssuePaths: ReadonlySet<string>
) => {
  if (typeof selectedValue !== "string" || !selectedValue.trim()) {
    return;
  }

  if (!allowedValues.includes(selectedValue)) {
    pushCatalogValidationIssue(target, schemaIssuePaths, path, message);
  }
};

// ─── Utilidades de formato ───────────────────────────────────────────────────

const dedupeValidationErrors = (
  errors: QuoteReviewValidationIssue[]
): QuoteReviewValidationIssue[] => {
  const seen = new Set<string>();

  return errors.filter(({ path, message }) => {
    const key = `${getValidationPathKey(path)}:${message}`;
    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
};

const mapValidationIssuesToErrors = (
  issues: QuoteReviewValidationIssue[]
): QuoteReviewValidationError[] => {
  return issues.map(({ path, message }) => ({
    field: buildQuoteFieldLabel(path),
    message,
  }));
};

const createValidationIssue = (
  path: (string | number)[],
  message: string
): QuoteReviewValidationIssue => ({
  path: [...path],
  message,
});

const getValidationPathKey = (path: readonly (string | number)[]): string =>
  path.map(String).join(".");

const pushCatalogValidationIssue = (
  target: QuoteReviewValidationIssue[],
  schemaIssuePaths: ReadonlySet<string>,
  path: (string | number)[],
  message: string
) => {
  if (schemaIssuePaths.has(getValidationPathKey(path))) {
    return;
  }

  target.push(createValidationIssue(path, message));
};

const normalizeIssuePath = (
  path: readonly PropertyKey[]
): Array<string | number> => {
  return path.flatMap((segment) => {
    if (typeof segment === "string" || typeof segment === "number") {
      return [segment];
    }

    return [];
  });
};

/**
 * Etiqueta legible de la ruta de un error del formulario de cotización (ej.
 * "Producto 2 - Cantidad"). La comparten esta validación y el resumen de
 * errores del Guardar (`useQuoteSubmitErrorSummary`).
 */
export const buildQuoteFieldLabel = (path: readonly (string | number)[]): string => {
  const segments = path.map(String);
  if (segments.length === 0) {
    return "Validación";
  }

  if (segments[0] === "items" && segments.length >= 2) {
    return buildItemFieldLabel(segments);
  }

  const joinedPath = segments.join(".");
  return (
    QUOTE_REVIEW_FIELD_LABELS[joinedPath] ??
    QUOTE_REVIEW_FIELD_LABELS[segments[segments.length - 1]] ??
    formatFieldLabel(segments[segments.length - 1])
  );
};

const buildItemFieldLabel = (segments: string[]): string => {
  const itemIndex = Number(segments[1]);
  const itemLabel = `Producto ${Number.isFinite(itemIndex) ? itemIndex + 1 : ""}`.trim();
  const fieldSegment = segments[2];

  if (fieldSegment === "tallas") {
    if (segments.length >= 5) {
      const sizeIndex = Number(segments[3]);
      const sizeLabel = `Talla ${Number.isFinite(sizeIndex) ? sizeIndex + 1 : ""}`.trim();
      const finalLabel =
        QUOTE_REVIEW_FIELD_LABELS[segments[4]] ?? formatFieldLabel(segments[4]);
      return `${itemLabel} - ${sizeLabel} - ${finalLabel}`;
    }

    return `${itemLabel} - ${QUOTE_REVIEW_FIELD_LABELS.tallas}`;
  }

  if (
    (fieldSegment === "bordados" || fieldSegment === "reflejantes") &&
    segments[3] === "especificaciones" &&
    segments.length >= 6
  ) {
    const specIndex = Number(segments[4]);
    const specGroupLabel =
      fieldSegment === "bordados" ? "Bordado" : "Reflejante";
    const finalLabel =
      QUOTE_REVIEW_FIELD_LABELS[segments[5]] ?? formatFieldLabel(segments[5]);

    return `${itemLabel} - ${specGroupLabel} ${
      Number.isFinite(specIndex) ? specIndex + 1 : ""
    } - ${finalLabel}`.trim();
  }

  const finalLabel =
    QUOTE_REVIEW_FIELD_LABELS[fieldSegment] ?? formatFieldLabel(fieldSegment);
  return `${itemLabel} - ${finalLabel}`;
};

/** Convierte una ruta dot-notation a un label legible como fallback. */
function formatFieldLabel(path: string): string {
  const lastSegment = path.split(".").pop() ?? path;
  return lastSegment
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^\w/, (c) => c.toUpperCase());
}
