"use client";

import { useForm, useStore } from "@tanstack/react-form";
import { AxiosError } from "axios";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFormSubmitLock } from "@/src/hooks/useFormSubmitLock";
import toast from "react-hot-toast";

import type { Customer } from "@/src/features/customers/interfaces/customer.interface";
import { useCustomerAddresses } from "@/src/features/customers/hooks/useCustomerAddresses";
import type { CustomerAddress } from "@/src/features/customers/interfaces/customer-address.interface";
import { useCurrencies } from "@/src/features/currency/hooks/useCurrencies";
import { getCurrencyLabel } from "@/src/features/currency/utils/currencyLookup";
import { useSatInfo } from "@/src/features/sat/hooks/useSatInfo";
import type { RegimenFiscal as SatRegimenFiscal } from "@/src/features/sat/interfaces/sat-info.interface";
import { useSizes } from "@/src/features/sizes/hooks/useSizes";
import type { FormFieldError } from "@/src/utils/getFieldError";
import {
  quoteFormSchema,
  quoteSubmitSchema,
  type QuoteFormValues,
} from "@/src/features/quotes/schemas/quote.schema";
import type {
  QuoteItem,
  QuoteOnboardingContext,
  QuoteOnboardingProduct,
  QuotePaymentCondition,
} from "@/src/features/quotes/interfaces/quote.interface";
import { createEmptyValues, type ExtraService } from "@/src/features/quotes/hooks/useQuoteForm";
import { useQuoteOnboardingContext } from "@/src/features/quotes/hooks/useQuoteOnboardingData";
import { useResolvedQuoteProducts } from "@/src/features/quotes/hooks/useResolvedQuoteProducts";
import { lineProductIds } from "@/src/features/quotes/utils/resolvedQuoteProducts";
import { IVA_TASA_FIJA } from "@/src/features/quotes/constants/iva";
import {
  isQuoteCrossRuleField,
  useQuoteCrossRules,
  useRevalidateAnticipoOnTotalChange,
} from "@/src/features/quotes/hooks/useQuoteCrossRules";
import {
  collectQuoteSubmitIssues,
  useQuoteSubmitErrorSummary,
} from "@/src/features/quotes/hooks/useQuoteSubmitErrorSummary";
import { nonNegativeAmount } from "@/src/features/quotes/utils/quoteAmounts";
import { withMirroredShippingPhones } from "@/src/features/quotes/utils/shippingPhones";
import { EMPTY_MATRIZ } from "@/src/features/quotes/utils/processCompatibility";
import { deriveTiposServicio } from "@/src/features/quotes/utils/deriveTiposServicio";
import {
  REQUIRED_COLOR_KEY,
  type QuoteValidationIssue,
} from "@/src/features/quotes/utils/quoteValidationErrors";
import { scrollToFirstValidationError } from "@/src/features/quotes/utils/scrollToFirstValidationError";
import { getVariantSizes } from "@/src/features/quotes/utils/variantSizes";
import {
  getMissingColorLines,
  getServerColorIssues,
  MISSING_COLOR_MESSAGE,
} from "@/src/features/quotes/utils/requiredColor";
import {
  getPathValue,
  normalizeItem,
  setErrorByPath,
  type ErrorNode,
} from "@/src/features/quotes/utils/quoteFormErrorTree";

import {
  canEditPedidoMesaControl,
  isPedidoClasificacion,
  TIPO_PEDIDO,
} from "../constants/pedidoStatus";
import { usePedidoDetail } from "./usePedidoDetail";
import { getLocalTodayDate } from "@/src/utils/formatDate";
import { usePedidoMesaControlContexto } from "./usePedidoMesaControlContexto";
import type { PedidoMesaControlContexto } from "../interfaces/pedido-mesa-control-contexto.interface";
import { useUpdatePedidoMesaControl } from "./useUpdatePedidoMesaControl";
import {
  computeCarriedDiscountSubtotals,
  getCarriedDiscountAdjustment,
} from "@/src/features/quotes/utils/quoteFormSubtotals";
import {
  computePedidoMesaControlTotals,
  isDroppedServiceRow,
  requiresServiceName,
  toPayloadServiceQuantity,
  withPayloadPrices,
} from "../utils/pedidoMesaControlTotals";
import type {
  PedidoDetail,
  PedidoDetalleLinea,
  PedidoDetalleTalla,
  ServicioConfig,
} from "../interfaces/order.interface";
import type {
  PedidoBordadoConfig,
  PedidoMesaControlDetalleInput,
  PedidoMesaControlTallaInput,
  PedidoMesaControlUpdate,
  PedidoReflejanteConfig,
} from "../interfaces/pedido-mesa-control.interface";

/**
 * Formulario de EDICIÓN DE PEDIDO por Mesa de Control.
 *
 * Produce exactamente el mismo contrato que `useQuoteForm`/`useQuoteEditForm`
 * (`QuoteFormHookResult`) para poder renderizarse con `QuoteFormContent`, el
 * mismo JSX que usan el alta y la edición de cotizaciones. Lo que cambia es de
 * dónde se hidrata (el detalle del PEDIDO) y a dónde se envía
 * (`POST /ventas/pedidos/{id}/editar-mesa-control/`).
 *
 * Además del contrato compartido devuelve un puñado de claves propias
 * (`pedido`, `pedidoLoadFailed`, el estado del diálogo de confirmación…) que el
 * WRAPPER desestructura antes de hacer spread, igual que hace `QuoteEditForm`
 * con `quoteLoadFailed`.
 *
 * PERMISOS: la pantalla se protege en el frontend (guard de ruta + botones) con
 * `canActAsMesaControl`, que lee `es_mesa_control` de la sesión: la misma
 * decisión de `PedidoViewSet._require_mesa_control` (superuser,
 * `is_admin_empresa` o un rol activo de la empresa del usuario con clave de
 * departamento `MESACONTROL`), EC-943. La frontera real sigue siendo esa regla,
 * evaluada en cada guardado: una sesión anterior que aún decide por el código
 * `E-MESACONTROL-PEDIDOS`, o un rol que cambió después de iniciar sesión, puede
 * llegar a la pantalla y recibir un 400 `{ permiso }` al guardar.
 */

// ─── Catálogos y constantes (mismos valores que los hooks de cotización) ──────

const PAYMENT_CONDITION_OPTIONS: { value: QuotePaymentCondition; label: string }[] = [
  { value: "100_anticipo", label: "100% Anticipo" },
  { value: "50_anticipo", label: "50% Anticipo" },
  { value: "vendedor_autoriza", label: "Vendedor autoriza" },
  { value: "pago_antes_embarque", label: "Pago antes de embarque" },
  { value: "por_confirmar", label: "Por confirmar" },
  { value: "otra_cantidad", label: "Otra cantidad" },
];

const DEFAULT_USO_CFDI_VALUE = "G03";
const DEFAULT_USO_CFDI_LABEL = "G03 - Gastos en general";

/** Listado de Mesa de Control: destino del "Volver" y de las denegaciones. */
const OPERATIONS_ORDERS_PATH = "/operations/orders";

type OnboardingCustomer = QuoteOnboardingContext["busqueda"]["clientes"][number];

// ─── Estrechado de las configuraciones congeladas ─────────────────────────────

/**
 * `bordado_config` llega como `ServicioConfig` (el tipo laxo y honesto de un
 * `JSONField`). Aquí se estrecha a la forma que sí escribe este formulario, sin
 * confiar en que el JSON la cumpla: un pedido viejo puede no traer `notas` ni
 * `ubicaciones`. Devuelve `null` cuando el valor no es un objeto (p. ej. si
 * llegara el ARRAY que sí usa `reflejante_config`).
 */
const asBordadoConfig = (value: ServicioConfig): PedidoBordadoConfig | null => {
  if (!value || Array.isArray(value) || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  return {
    notas: typeof record.notas === "string" ? record.notas : "",
    ubicaciones: Array.isArray(record.ubicaciones)
      ? (record.ubicaciones as PedidoBordadoConfig["ubicaciones"])
      : [],
  };
};

/** Objeto JSON llano, o `null` para cualquier otra cosa (array, escalar…). */
const asPlainObject = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

/** `reflejante_config` es ARRAY (a diferencia de bordado y corte de manga). */
const asReflejanteConfig = (value: ServicioConfig): PedidoReflejanteConfig =>
  Array.isArray(value) ? (value as PedidoReflejanteConfig) : [];

/**
 * Un JSON de config está "vacío" para el backend. Réplica exacta de
 * `_is_empty_json` (`value in (None, "", [], {})`), incluida la CADENA VACÍA:
 * sin ella, una talla con `lleva_cambio_talla=true` y `cambio_talla_config=""`
 * pasaba el guard de aquí y luego el backend la rechazaba con 400 en cada
 * intento de guardar.
 */
const isEmptyConfig = (value: unknown) =>
  value === null ||
  value === undefined ||
  value === "" ||
  (Array.isArray(value) && value.length === 0) ||
  (typeof value === "object" && Object.keys(value as object).length === 0);

/**
 * Huella de los servicios de UNA talla. Se usa solo para comparar tallas de la
 * MISMA línea entre sí, escritas por el mismo productor en la misma operación,
 * así que el orden de claves de `JSON.stringify` es estable en la práctica; un
 * falso positivo bloquea la edición, que es el lado seguro del error.
 */
const tallaServiciosFingerprint = (talla: PedidoDetalleTalla) =>
  JSON.stringify([
    talla.lleva_bordado,
    talla.bordado_config ?? null,
    talla.lleva_reflejante,
    talla.reflejante_config ?? null,
    talla.lleva_corte_manga,
    talla.corte_manga_config ?? null,
    talla.lleva_cambio_talla,
    talla.cambio_talla_config ?? null,
  ]);

/**
 * Líneas que este formulario NO PUEDE representar sin destruir datos.
 *
 * `PedidoDetalleTalla` guarda `lleva_bordado`/`lleva_reflejante`/
 * `lleva_corte_manga`/`lleva_cambio_talla` y sus cuatro JSON **por talla**, y
 * `_save_pedido_detalle` los recrea uno por uno desde el payload. En cambio
 * `QuoteFormContent` —el JSX compartido con cotizaciones— modela los servicios
 * a nivel de LÍNEA: `QuoteItem` lleva `bordados`, `reflejantes` y
 * `lleva_corte_manga` sueltos, y sus `tallas` solo tienen
 * `{ tallaId, nombre, cantidad }`. No hay dónde poner una variación por talla.
 *
 * Aplanarla en silencio significaba propagar la config de `tallas[0]` a todas:
 * o se perdía el bordado de las tallas grandes, o se inventaba en las que no lo
 * llevaban. Aquí se DETECTA y la pantalla se niega a abrir, que es lo único que
 * no pierde nada. Se detecta también la talla con `lleva_cambio_talla` y config
 * vacía, que el backend rechaza con 400 al recrearla.
 */
const findLineasNoRepresentables = (pedido: PedidoDetail): PedidoDetalleLinea[] =>
  (pedido.detalles ?? []).filter((linea) => {
    if (linea.tallas.some((t) => t.lleva_cambio_talla && isEmptyConfig(t.cambio_talla_config))) {
      return true;
    }
    if (linea.tallas.length <= 1) return false;
    const first = tallaServiciosFingerprint(linea.tallas[0]);
    return linea.tallas.some((talla) => tallaServiciosFingerprint(talla) !== first);
  });

// ─── Utilidades de mapeo ─────────────────────────────────────────────────────

/** Banderas booleanas de condición de pago → enum del formulario. */
const reverseMapCondicionPago = (pedido: PedidoDetail): QuotePaymentCondition => {
  if (pedido.anticipo_total) return "100_anticipo";
  if (pedido.anticipo_parcial) return "50_anticipo";
  if (pedido.vendedor_autoriza) return "vendedor_autoriza";
  if (pedido.pago_antes_embarque) return "pago_antes_embarque";
  if (pedido.por_confirmar) return "por_confirmar";
  if (pedido.otra_cantidad) return "otra_cantidad";
  return "100_anticipo";
};

/**
 * Renglón del pedido → partida del formulario.
 *
 * A diferencia del mapeo de cotizaciones —que fija `tipo: "catalogo"` y deja la
 * edición de muestras como deuda—, aquí SÍ se ramifica: `PedidoDetalle.producto`
 * es nullable y una muestra abierta en esta pantalla tiene que poder volver a
 * guardarse. Con `tipo: "catalogo"` forzado caería en `productoId >= 1` de
 * `quoteItemSchema` y el pedido quedaría imposible de guardar entero.
 */
const mapLineaToQuoteItem = (
  linea: PedidoDetalleLinea,
  productsById?: ReadonlyMap<number, QuoteOnboardingProduct>,
): QuoteItem => {
  const primeraTalla = linea.tallas[0];
  const llevaBordado = primeraTalla?.lleva_bordado ?? false;
  const llevaReflejante = primeraTalla?.lleva_reflejante ?? false;
  const llevaCorteManga = primeraTalla?.lleva_corte_manga ?? false;

  const cantidadTotal = linea.tallas.reduce((sum, talla) => sum + talla.cantidad, 0);
  const precio = Number(linea.precio_unitario) || 0;
  // El importe se calcula local, no se lee de `subtotal_linea`: el formulario
  // lo recalcula al editar cantidades y precios, y esa columna (que el servidor
  // llena al guardar desde nucleo-erp#1121) sigue en 0 en los pedidos que no se
  // han vuelto a guardar. Mismo criterio que la edición de cotizaciones.
  const importe = Number((cantidadTotal * precio).toFixed(2));
  const bordadoConfig = asBordadoConfig(primeraTalla?.bordado_config ?? null);

  const base = {
    unidad: "PZA",
    cantidad: cantidadTotal,
    precio,
    descuento: 0,
    importe,
    colorId: linea.color ?? undefined,
    colorNombre: linea.color_nombre ?? undefined,
    colorHex: linea.color_codigo_hex ?? undefined,
    // PK de la fila: sin ella el UPSERT del backend crearía un renglón nuevo y
    // el chequeo de sobrantes tumbaría el guardado con 400.
    pedido_detalle_id: linea.id,
    // Passthrough opacos: no se editan en ninguna parte del formulario, viajan
    // de la lectura al payload; el UPSERT del backend reescribe la fila
    // entera, así que lo que no viaja se pierde igual.
    //
    // Los tres de servicios (más abajo: `bordados`, `reflejantes` y
    // `lleva_corte_manga`) se leen de `tallas[0]` SIN riesgo de aplanamiento:
    // `findLineasNoRepresentables` ya rechazó cualquier línea cuyas tallas no
    // coincidan, así que ahí la primera talla habla por todas.
    precio_lista: linea.precio_lista != null ? Number(linea.precio_lista) : undefined,
    // `|| null`: el backend trata el 0 como "sin dirección" y lo colapsa a
    // `None`, así que se normaliza aquí en vez de arrastrar un cero que solo
    // significa ausencia.
    direccion_envio_cliente: linea.direccion_envio_cliente || null,
    corte_manga_config: primeraTalla?.corte_manga_config ?? null,
    lleva_cambio_talla: primeraTalla?.lleva_cambio_talla ?? false,
    cambio_talla_config: primeraTalla?.cambio_talla_config ?? null,
    // Los dos JSON de bordado/reflejante COMPLETOS, sin estrechar: son la base
    // sobre la que se fusiona al serializar, para no perder las claves que el
    // formulario no modela. `asBordadoConfig`/`asReflejanteConfig` siguen
    // usándose aparte, solo para pintar lo que sí se edita.
    bordado_config_original: primeraTalla?.bordado_config ?? null,
    reflejante_config_original: primeraTalla?.reflejante_config ?? null,
    // Tallas disponibles según las variantes del producto para ese color; si no
    // hay coincidencia queda `undefined` y el diálogo cae al catálogo global.
    availableSizes: (() => {
      if (linea.producto == null) return undefined;
      const product = productsById?.get(linea.producto);
      if (!product?.variantes?.length) return undefined;
      const sizesList = getVariantSizes(product.variantes, linea.color ?? null);
      return sizesList.length > 0 ? sizesList : undefined;
    })(),
    tallas: linea.tallas.map((talla) => ({
      tallaId: talla.talla,
      nombre: talla.talla_nombre,
      cantidad: talla.cantidad,
    })),
    bordados: llevaBordado
      ? {
          activo: true,
          observaciones: bordadoConfig?.notas ?? "",
          especificaciones: (bordadoConfig?.ubicaciones ?? []).map((ubicacion) => ({
            posicionCodigo: ubicacion.codigo,
            posicionNombre: ubicacion.descripcion_posicion?.trim() || ubicacion.codigo,
            posicionPersonalizada: ubicacion.descripcion_posicion ?? "",
            // null/cero → undefined para que Zod los omita en `.optional()`.
            ancho: Number(ubicacion.ancho_cm) > 0 ? ubicacion.ancho_cm : undefined,
            alto: Number(ubicacion.alto_cm) > 0 ? ubicacion.alto_cm : undefined,
            colorHilo: ubicacion.color_hilo ?? undefined,
            pantones: ubicacion.pantones ?? undefined,
            imagen: ubicacion.imagen ?? "",
            // `?? false` para los pedidos anteriores a estas claves: sin ellas,
            // abrir y guardar borraría las técnicas capturadas y, con ellas, el
            // agregado `tipos_servicio` que lee Producción.
            nuevoPonchado: ubicacion.nuevo_ponchado ?? false,
            serigrafia: ubicacion.serigrafia ?? false,
            sublimado: ubicacion.sublimado ?? false,
            dtf: ubicacion.dtf ?? false,
            revelado: ubicacion.revelado ?? false,
          })),
        }
      : { activo: false, observaciones: "", especificaciones: [] },
    reflejantes: llevaReflejante
      ? {
          activo: true,
          observaciones: "",
          especificaciones: asReflejanteConfig(primeraTalla?.reflejante_config ?? null).map(
            (spec) => ({
              opcion: spec.opcion || "",
              posicion: spec.posicion || "",
              tipo: spec.tipo || "",
            }),
          ),
        }
      : { activo: false, observaciones: "", especificaciones: [] },
    lleva_corte_manga: llevaCorteManga,
  };

  if (linea.producto == null) {
    return {
      ...base,
      tipo: "muestra",
      productoId: null,
      descripcion: linea.producto_nombre_externo ?? "",
      producto_nombre_externo: linea.producto_nombre_externo ?? "",
    } satisfies QuoteItem;
  }

  return {
    ...base,
    tipo: "catalogo",
    productoId: linea.producto,
    descripcion: linea.producto_nombre ?? "",
  } satisfies QuoteItem;
};

/** Detalle del pedido → valores iniciales del formulario. */
const mapPedidoDetailToFormValues = (
  pedido: PedidoDetail,
  todayStr: string,
  userName: string,
  satRegimenes: SatRegimenFiscal[],
  customer?: OnboardingCustomer,
  productsById?: ReadonlyMap<number, QuoteOnboardingProduct>,
): QuoteFormValues => {
  const oc = pedido.oc ?? "";

  /**
   * El pedido lleva su PROPIO snapshot fiscal (foto al momento del pedido) y es
   * el que se reenvía, así que se hidrata de ahí y NO del catálogo de clientes
   * —lo contrario reescribiría el snapshot con los datos actuales del cliente
   * solo por abrir y guardar—. El cliente del catálogo entra únicamente como
   * respaldo cuando el snapshot no se puede resolver.
   *
   * TRADUCCIÓN OBLIGATORIA: `pedido.cliente_regimen_fiscal` es el PK de
   * `SatRegimenFiscal` y el campo del formulario habla en CÓDIGOS SAT (el
   * catálogo de onboarding se arma con `value = codigo`). Se traduce con el
   * catálogo SAT, que expone las dos mitades. Sin esta traducción el select
   * mostraba el régimen del CLIENTE en vez del guardado en el pedido.
   */
  const regimenFiscal = (() => {
    if (pedido.cliente_regimen_fiscal != null) {
      const match = satRegimenes.find(
        (regimen) => regimen.id_sat_regimen_fiscal === pedido.cliente_regimen_fiscal,
      );
      /* Si el pedido YA tiene régimen pero no se puede nombrar (fila dada de
       * baja: los catálogos filtran `activo=True`), se deja VACÍO en vez de
       * caer al del cliente. Caer al del cliente pintaba un régimen que el
       * pedido no tiene y, al guardar, lo escribía encima del snapshot — justo
       * lo que este bloque existe para impedir. Vacío hace que la clave se
       * omita del payload y el pedido conserve el suyo. */
      return match?.codigo ?? "";
    }
    return customer?.sat_regimen_fiscal__codigo ?? "";
  })();

  return {
    clienteBusqueda: pedido.cliente_razon_social || pedido.cliente_nombre || "",
    clienteNombre: pedido.cliente_nombre || "",
    razonSocial: pedido.cliente_razon_social || "",
    rfc: pedido.cliente_rfc || customer?.rfc || "",
    regimenFiscal,
    direccionFiscal: pedido.cliente_direccion_fiscal || customer?.direccion_fiscal || "",
    coloniaFiscal: pedido.cliente_colonia || customer?.colonia || "",
    codigoPostalFiscal: pedido.cliente_codigo_postal || customer?.codigo_postal || "",
    ciudadFiscal: pedido.cliente_ciudad || customer?.ciudad || "",
    estadoFiscal: pedido.cliente_estado || customer?.estado || "",
    persona_pagos: pedido.persona_pagos || "",
    correo_facturas: pedido.correo_facturas || "",
    telefono_pagos: pedido.telefono_pagos || "",
    oc,
    forma_pago: pedido.forma_pago || "03",
    metodo_pago: pedido.metodo_pago || "PUE",
    uso_cfdi: pedido.uso_cfdi || DEFAULT_USO_CFDI_VALUE,
    referenciarOcFactura: false,
    condicionPago: reverseMapCondicionPago(pedido),
    condicionPagoMonto: Number(pedido.monto) || 0,
    fecha: todayStr,
    agente: userName,
    tipo_pedido: pedido.tipo_pedido ?? TIPO_PEDIDO.PEDIDO_DE_VENTA,
    // Ausente, `null` o fuera del catálogo → sin selección.
    clasificacion: isPedidoClasificacion(pedido.clasificacion) ? pedido.clasificacion : null,
    destinatario: pedido.destinatario || "",
    empresaEnvio: pedido.empresa_envio || "",
    telefonoEnvio: pedido.telefono_envio || "",
    celularEnvio: pedido.celular_envio || "",
    direccionEnvio: pedido.direccion_envio || "",
    coloniaEnvio: pedido.colonia_envio || "",
    codigoPostalEnvio: pedido.codigo_postal || "",
    ciudadEnvio: pedido.ciudad_envio || "",
    estadoEnvio: pedido.estado_envio || "",
    referenciasEnvio: pedido.referencias || "",
    enviarDomicilioFiscal: false,
    usarMismoTelefono: false,
    embarcarConOtrosPedidos: false,
    embarque_parcial: Boolean(pedido.embarque_parcial),
    comentarios_parcialidad: pedido.comentarios_parcialidad || "",
    servicioEnvioActivo: Number(pedido.envio) > 0,
    envio: Number(pedido.envio) || 0,
    programaBordadosActivo: Number(pedido.programa_bordados) > 0,
    programa_bordados: Number(pedido.programa_bordados) || 0,
    bordadoPantalonesExtrasActivo: Number(pedido.bordado_pantalones_extras) > 0,
    bordado_pantalones_extras: Number(pedido.bordado_pantalones_extras) || 0,
    serigrafiaActivo: Number(pedido.serigrafia) > 0,
    serigrafia: Number(pedido.serigrafia) || 0,
    reflejanteActivo: Number(pedido.reflejante) > 0,
    reflejante: Number(pedido.reflejante) || 0,
    bordado_logotipo: Boolean(pedido.bordado_logotipo),
    /* Campo SOLO DE FORMULARIO en este flujo: el serializer de cabecera EXCLUYE
     * `estatus`, así que nunca viaja. Se deja en el valor por defecto del schema
     * para no inventar una lectura que no se usa. */
    estatusPedido: "Pendiente",
    docRelacionado: `pedido-oc${oc.trim()}`,
    observaciones: pedido.observaciones || "",
    flete: Number(pedido.flete) || 0,
    seguros: Number(pedido.seguros) || 0,
    anticipo: Number(pedido.anticipo) || 0,
    // Se ignora la tasa guardada (un pedido viejo puede traer 8 o 0): el IVA es
    // fijo y así el resumen muestra desde el inicio lo que se guardará.
    iva: IVA_TASA_FIJA,
    moneda: pedido.moneda || 0,
    items: (pedido.detalles ?? []).map((linea) => mapLineaToQuoteItem(linea, productsById)),
  };
};

/*
 * Subtotal y descuento global del pedido: `computeCarriedDiscountSubtotals`
 * (`quotes/utils/quoteFormSubtotals.ts`).
 *
 * `descuento_global` es un IMPORTE de cabecera que el cliente fija por su
 * cuenta: el backend nunca lo calcula ni lo deriva de las líneas, y ninguna
 * tabla de renglón guarda un descuento. Tampoco es recuperable de
 * `precio_lista`/`precio_unitario`: son dos valores independientes,
 * `precio_lista` es nullable y su diferencia mezcla descuento, ajuste y desfase
 * de catálogo. Por eso se ARRASTRA el guardado (antes, abrir y guardar sin
 * tocar nada lo mandaba en 0 y subía el `gran_total` facturado).
 *
 * `subtotal` es BRUTO y el descuento se resta antes del IVA, sobre
 * `baseSubtotal`. Desde nucleo-erp#1915 (#1832) el servidor recalcula
 * `subtotal` y `gran_total` del pedido en cada guardado, con la cuenta de la
 * cotización, y los copia a su cotización: el formulario ya no los envía, y su
 * resumen solo los anticipa (`computePedidoMesaControlTotals`). El servidor
 * rechaza un descuento mayor que el subtotal; el recorte de
 * `computeCarriedDiscountSubtotals` lo evita y la pantalla avisa cuando aplica
 * (`getCarriedDiscountAdjustment`).
 */

/**
 * Renglones del payload a partir de las partidas del formulario.
 *
 * Vive a nivel de MODULO y no dentro del submit para que el detector de
 * fusiones trabaje sobre LOS MISMOS renglones que se van a enviar: si el
 * detector reconstruyera su propia version, podria dejar de coincidir con el
 * payload y avisar de mas o de menos.
 */
const buildDetalleFromItems = (
  items: QuoteItem[],
): PedidoMesaControlDetalleInput[] =>
  items.map((item) => {
    const llevaBordado = Boolean(item.bordados?.activo);
    /* FUSIÓN, no reconstrucción. El JSON de bordado lo escriben también los
     * módulos de Producción, que leen de él claves que este formulario no
     * modela: a nivel del config, `foto`/`imagen`/`imagen_url`/`foto_url`,
     * `observaciones`/`comentarios` y `posicion`; y dentro de cada ubicación,
     * `nombre` (produccion/api/views.py:139-175, que además publica el
     * config CRUDO íntegro cuando arma OR). Armar el objeto desde cero las
     * borraba en cada guardado: el UPSERT reescribe la columna entera con lo
     * que venga en el payload.
     *
     * Se parte del original y se sobreescriben SOLO las claves que el
     * formulario posee; lo mismo por ubicación, emparejadas por índice (el
     * diálogo conserva el orden). Una ubicación nueva no tiene original que
     * fusionar y se arma con los campos del formulario, que es correcto. */
    const bordadoOriginal = asPlainObject(item.bordado_config_original);
    const ubicacionesOriginales = Array.isArray(bordadoOriginal?.ubicaciones)
      ? bordadoOriginal.ubicaciones
      : [];
    const ubicaciones = llevaBordado
      ? (item.bordados?.especificaciones?.map((spec, index) => ({
          ...(asPlainObject(ubicacionesOriginales[index]) ?? {}),
          codigo: spec.posicionCodigo,
          descripcion_posicion: spec.posicionPersonalizada?.trim() || null,
          ancho_cm: Math.max(0, Number(spec.ancho) || 0),
          alto_cm: Math.max(0, Number(spec.alto) || 0),
          color_hilo: spec.colorHilo ?? null,
          pantones: spec.pantones ?? null,
          imagen: spec.imagen,
          nuevo_ponchado: spec.nuevoPonchado,
          serigrafia: spec.serigrafia,
          sublimado: spec.sublimado,
          dtf: spec.dtf,
          revelado: spec.revelado,
        })) ?? [])
      : [];
    /* Con el bordado APAGADO no se fusiona: apagarlo es una acción
     * deliberada del usuario y el config vacío es el resultado correcto. */
    const bordadoConfig: Record<string, unknown> = {
      ...(llevaBordado ? (bordadoOriginal ?? {}) : {}),
      ubicaciones,
      notas: llevaBordado ? (item.bordados?.observaciones ?? "") : "",
      // Agregado que lee Producción — se deriva de las casillas por
      // ubicación, igual que en cotizaciones.
      tipos_servicio: deriveTiposServicio(ubicaciones),
    };
    const llevaReflejante = Boolean(item.reflejantes?.activo);
    /* Misma fusión por entrada que en bordado. `reflejante_config` es un
     * ARRAY, así que no hay nivel superior donde fusionar: el original se
     * empareja por índice con cada especificación. Producción publica este
     * config crudo íntegro en el onboarding de OR, de modo que cualquier
     * clave extra por entrada importa. */
    const reflejanteOriginales = Array.isArray(item.reflejante_config_original)
      ? item.reflejante_config_original
      : [];
    const reflejanteConfig: Record<string, unknown>[] = llevaReflejante
      ? (item.reflejantes?.especificaciones?.map((spec, index) => ({
          ...(asPlainObject(reflejanteOriginales[index]) ?? {}),
          opcion: spec.opcion,
          posicion: spec.posicion,
          tipo: spec.tipo,
        })) ?? [])
      : [];
    const llevaCorteManga = Boolean(item.lleva_corte_manga);
    /* Se REENVÍA la config congelada que traía la línea, no un literal:
     * el formulario solo tiene la bandera, y `_save_pedido_detalle` recrea
     * la columna desde el payload, así que reconstruirla como `{tipo:"1"}`
     * pisaba el tipo de corte que hubiera elegido Producción. El literal
     * queda solo como valor de arranque para una línea a la que se le acaba
     * de marcar la casilla y por tanto no tiene config previa. */
    const corteMangaConfig = llevaCorteManga
      ? (isEmptyConfig(item.corte_manga_config) ? { tipo: "1" } : item.corte_manga_config)
      : null;
    /* Cambio de talla: el formulario no lo expone en absoluto. Sin
     * reenviarlo, el UPSERT deja las dos columnas en `false`/`null`. */
    const llevaCambioTalla = Boolean(item.lleva_cambio_talla);
    const cambioTallaConfig = llevaCambioTalla ? (item.cambio_talla_config ?? null) : null;

    /* Aquí NO se filtran tallas en cero: no puede haberlas. `cantidad` de
     * `quoteItemSizeSchema` exige `>= 1`, así que una talla vacía revienta
     * en `quoteSubmitSchema.safeParse` mucho antes de llegar a este punto —
     * el `.filter(cantidad > 0)` que había era código muerto que prometía
     * una tolerancia inexistente.
     *
     * El manejo de verdad —descartar la talla que el usuario dejó en cero
     * en vez de bloquearlo con un error en `items.N.tallas.M.cantidad`, una
     * ruta que ningún input pinta— NO se implementa aquí a propósito: haría
     * falta filtrarlas ANTES del `safeParse`, y ese arreglo pertenece al
     * diálogo de tallas, que es COMPARTIDO con cotizaciones. Descartarlas
     * solo en este flujo silenciaría un renglón que el usuario quizá sigue
     * queriendo, y con distinto criterio que el alta de cotización. */
    const tallas: PedidoMesaControlTallaInput[] = (item.tallas ?? []).map((talla) => ({
      talla: talla.tallaId,
      cantidad: Math.max(0, Number(talla.cantidad) || 0),
      lleva_bordado: llevaBordado,
      bordado_config: bordadoConfig,
      lleva_reflejante: llevaReflejante,
      reflejante_config: reflejanteConfig,
      lleva_corte_manga: llevaCorteManga,
      corte_manga_config: corteMangaConfig,
      lleva_cambio_talla: llevaCambioTalla,
      cambio_talla_config: cambioTallaConfig,
    }));

    const precioUnitario = String(Number(item.precio).toFixed(2));
    /* `precio_lista` explícito: ESTE endpoint sí lo respeta (a diferencia
     * del alta de cotización). En un renglón sin precio de lista propio
     * —uno agregado en esta sesión— va `null` y el backend lo resuelve
     * desde `producto.precio_base`, que es el precio de lista del catálogo. */
    const precioLista =
      item.precio_lista != null ? String(Number(item.precio_lista).toFixed(2)) : null;

    /* `id` SOLO cuando la partida venía del servidor. Presente ⇒ el backend
     * actualiza esa misma fila; ausente ⇒ crea una nueva, que es justo lo que
     * queremos para una partida agregada en esta sesión. Se emite con spread
     * condicional para no mandar `id: null`, que no significa lo mismo. */
    const identidad = item.pedido_detalle_id != null ? { id: item.pedido_detalle_id } : {};

    if (item.tipo === "muestra") {
      return {
        ...identidad,
        producto: null,
        producto_nombre_externo: item.producto_nombre_externo,
        precio_lista: precioLista,
        precio_unitario: precioUnitario,
        // Una muestra nace sin color y aquí no hay dónde elegirlo, pero el alta
        // de SKU de producción (`special-orders`) se lo asigna a la línea. El
        // UPSERT reescribe la fila entera, así que se devuelve el que se leyó
        // (`colorId` viene de `linea.color`): un `null` fijo borraría el color
        // del que depende el SKU. En una muestra nueva sigue yendo `null`.
        color: item.colorId ?? null,
        direccion_envio_cliente: item.direccion_envio_cliente ?? null,
        tallas,
      };
    }

    return {
      ...identidad,
      producto: item.productoId,
      precio_lista: precioLista,
      precio_unitario: precioUnitario,
      color: item.colorId ?? null,
      direccion_envio_cliente: item.direccion_envio_cliente ?? null,
      tallas,
    };
  });

/** `JSON.stringify` con las claves de objeto ordenadas, a cualquier nivel. */
const stableStringify = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
};

/**
 * Llave de agrupación de `_merge_detalle`, replicada.
 *
 * `_merge_detalle` agrupa por `(producto, producto_nombre_externo, color,
 * direccion, json.dumps(tallas, sort_keys=True))` — **el precio NO entra**. Se
 * replica su `0`/`""` → `None` de color y dirección.
 *
 * DÓNDE APLICA HOY: desde `ab63ce2` ya NO se usa sobre `PedidoDetalle` —
 * `_save_pedido_detalle` es un UPSERT por `id` y el pedido conserva sus
 * renglones. Su único llamador es `_save_cotizacion_detalle`, que sí sigue
 * borrando y recreando. O sea que el efecto se desplazó: dos partidas que
 * coincidan en todo salvo el precio sobreviven en el PEDIDO pero se colapsan en
 * la COTIZACIÓN espejo, y los dos documentos quedan con distinto número de
 * renglones. Sigue mereciendo un aviso; ya no es pérdida de datos del pedido.
 */
const mergeGroupKey = (row: PedidoMesaControlDetalleInput): string =>
  stableStringify([
    row.producto ?? null,
    row.producto_nombre_externo ?? null,
    row.color || null,
    row.direccion_envio_cliente || null,
    row.tallas,
  ]);

/** Grupos de 2+ partidas que el backend fusionaría, con su índice en la tabla. */
export interface MergeCollision {
  descripcion: string;
  /** Posición (base 1) de cada partida en la tabla del formulario. */
  posiciones: number[];
  /** Precios distintos dentro del grupo — lo que de verdad se pierde. */
  precios: string[];
}

const findMergeCollisions = (items: QuoteItem[]): MergeCollision[] => {
  const detalle = buildDetalleFromItems(items);
  const groups = new Map<string, number[]>();
  detalle.forEach((row, index) => {
    const key = mergeGroupKey(row);
    groups.set(key, [...(groups.get(key) ?? []), index]);
  });
  return [...groups.values()]
    .filter((indices) => indices.length > 1)
    .map((indices) => ({
      descripcion: items[indices[0]]?.descripcion || `Partida ${indices[0] + 1}`,
      posiciones: indices.map((index) => index + 1),
      precios: [...new Set(indices.map((index) => detalle[index].precio_unitario))],
    }));
};

type QuoteField = keyof QuoteFormValues;

// ─── Hook principal ──────────────────────────────────────────────────────────

export function usePedidoMesaControlEditForm(pedidoId: number) {
  const router = useRouter();
  const { data: session } = useSession();
  const { data: currencies, isLoading: isCurrenciesLoading } = useCurrencies();
  const {
    data: onboardingData,
    isLoading: isContextLoading,
    isFetching: isContextFetching,
    isInitialError: isContextError,
    refetch: refetchContext,
  } = useQuoteOnboardingContext();
  const { data: satInfo, isInitialError: isSatInfoError } = useSatInfo();
  // A diferencia de la edición de cotizaciones —que lee `catalogos.tallas`, un
  // campo que el backend nunca envía, y se queda con `[]`—, esta pantalla usa el
  // catálogo global real, como el alta. Sin él, el diálogo de tallas queda
  // inservible en cuanto un producto pierde sus variantes.
  const { sizes, isLoading: isSizesLoading, isInitialError: isErrorSizes } = useSizes();

  /**
   * Detalle leído EN ESTE MONTAJE, nunca el de la caché. El formulario se
   * hidrata una sola vez y el guardado reenvía TODOS los campos, así que
   * hidratarlo con la caché (compartida con el detalle 360°, `staleTime` de
   * 15 min) reescribiría en silencio lo que alguien cambió mientras tanto.
   * Mismo criterio que "Programar pedido" (`PedidoProgramacionDialog`).
   *
   * `pedidoData` queda en `undefined` hasta que la lectura de este montaje
   * responde con éxito, de modo que TODO lo que se deriva de él —hidratación,
   * bloqueos, importes arrastrados al payload— ve la misma versión fresca. Si
   * esa lectura falla, tampoco se cae a la caché: `pedidoError` lleva a la
   * pantalla de reintento.
   *
   * La puerta vale SOLO para esa primera lectura. `hydrationPedido` es un
   * cerrojo que guarda el pedido de esa lectura y ya no cambia:
   *
   * - Un refetch posterior FALLIDO (una invalidación, un reconnect) —que en
   *   TanStack v5 pone `error` pero CONSERVA `data`— dejaba `pedidoData` en
   *   `undefined` y cambiaba el formulario por la pantalla de reintento,
   *   perdiendo lo capturado sin guardar. Ya hidratado, ese error se ignora.
   * - Un refetch posterior EXITOSO no se mezcla con lo hidratado: el formulario
   *   se hidrata UNA vez y el payload arrastra valores del pedido (`sucursal`,
   *   `ieps`, `descuento_global`, los `id` de servicios extra, los renglones
   *   para las tallas). Leídos de otra versión, el guardado mezclaría dos
   *   pedidos. Todo sale del MISMO snapshot con el que se hidrató; lo que haya
   *   cambiado en el servidor lo vuelve a validar el backend (409 incluido).
   */
  const {
    data: cachedOrFreshPedido,
    isLoading: isPedidoLoading,
    isFetching: isPedidoFetching,
    isFetchedAfterMount: isPedidoFetchedAfterMount,
    error: pedidoQueryError,
    refetch: refetchPedido,
  } = usePedidoDetail(pedidoId, { refetchOnMount: "always" });
  const [hydrationPedido, setHydrationPedido] = useState<PedidoDetail | null>(null);
  // Ajuste de estado derivado EN RENDER (patrón de React para derivar de una
  // prop sin `useEffect`), el mismo que usa `useInlineDraft`.
  if (!hydrationPedido && isPedidoFetchedAfterMount && !pedidoQueryError && cachedOrFreshPedido) {
    setHydrationPedido(cachedOrFreshPedido);
  }
  const hasFreshPedido = hydrationPedido !== null;
  const pedidoData = hydrationPedido ?? undefined;
  // Productos de las partidas, por id (EC-1045): inactivos y sin variantes
  // activas incluidos, así que las tallas y el color se deciden con su dato
  // real. Se piden en cuanto se fija el pedido de hidratación; el contexto
  // salió en paralelo (o ya venía del prefetch del detalle).
  const resolvedProducts = useResolvedQuoteProducts(lineProductIds(pedidoData?.detalles));
  const { loadedProductsById, productsById: resolvedProductsById } = resolvedProducts;
  const isOnboardingLoading = isContextLoading || resolvedProducts.isLoading;
  const isOnboardingError = isContextError || resolvedProducts.isInitialError;
  const pedidoError = hasFreshPedido ? null : pedidoQueryError;

  /**
   * Precheck de edición estricta. No es un adorno: desde `ab63ce2` el backend
   * rechaza con 409 el guardado de un pedido con documentos ligados, así que
   * montar el formulario sin consultarlo sería invitar a capturar cambios que no
   * se van a poder guardar.
   *
   * NO sustituye al manejo del 409 en la mutación: el bloqueo puede aparecer
   * entre abrir la pantalla y pulsar Guardar.
   */
  const {
    data: contexto,
    isLoading: isContextoLoading,
    error: contextoError,
  } = usePedidoMesaControlContexto(pedidoId);

  /* 404/403: denegaciones DEFINITIVAS del backend. Este hook es el punto
   * AUTORITATIVO de verificación de acceso al DATO: el guard del servidor solo
   * valida la forma del id y el permiso del JWT de NextAuth, porque en esta
   * topología `auth-jwt` vive en el dominio del backend y el servidor de Next
   * nunca la recibe. */
  const pedidoErrorStatus =
    pedidoError instanceof AxiosError ? pedidoError.response?.status : undefined;
  const pedidoAccessDenied = pedidoErrorStatus === 404 || pedidoErrorStatus === 403;
  /* Cualquier otro fallo (500, red, timeout) es TÉCNICO: el wrapper pinta un
   * estado con reintento en vez de dejar el loader girando para siempre. */
  const pedidoLoadFailed = Boolean(pedidoError) && !pedidoAccessDenied;

  /**
   * Sin cotización ligada NO hay nada que editar por aquí: el endpoint responde
   * 400 ("El pedido no tiene cotización relacionada para sincronizar") porque su
   * contrato es editar-y-espejar, no editar a secas. Se detecta al cargar el
   * detalle —el listado de pedidos no expone `cotizacion`, así que la acción de
   * la tabla no puede filtrarlo antes— y el wrapper lo explica en pantalla en
   * lugar de dejar que reviente al guardar.
   */
  const hasSourceQuote = Boolean(pedidoData?.cotizacion);
  const pedidoNotSyncable = Boolean(pedidoData) && !hasSourceQuote;

  /**
   * Estatus no editable (hoy: CANCELADO, y cualquier valor fuera del enum).
   *
   * Es la ÚLTIMA línea, no la única: los dos disparadores ya ocultan la acción
   * con la misma regla (`canEditPedidoMesaControl`). Se repite aquí porque la
   * ruta es alcanzable escribiendo la URL, y el guard del servidor solo mira la
   * forma del id y el permiso del JWT — nunca el estatus, que vive en el
   * backend de negocio al que este servidor no puede consultar.
   */
  const pedidoNotEditableStatus =
    Boolean(pedidoData) && !canEditPedidoMesaControl(pedidoData?.estatus);

  /**
   * Bloqueo por documentos ligados, según el precheck. Es la puerta REAL —
   * `pedidoNotEditableStatus` sigue existiendo pero mira otra cosa (el estatus
   * del pedido, que el backend no evalúa) y por eso no la duplica: un pedido
   * cancelado sin documentos ligados es "editable" para el backend y aun así no
   * queremos abrirlo.
   *
   * El fallo de la consulta NO bloquea: el POST vuelve a comprobarlo por su
   * cuenta y responde 409, así que un precheck caído degrada a "intentar y que
   * el servidor decida" en vez de dejar la pantalla inaccesible.
   */
  const contextoBloqueos = contexto && !contexto.editable ? contexto : null;

  /**
   * El retrieve pasa por `filtrar_campos_contabilidad_pedido`, que ELIMINA (no
   * anula) ~24 claves cuando el usuario no tiene rol contable: en la cabecera
   * `gran_total`, `subtotal`, `iva`, `forma_pago`, `metodo_pago`, `uso_cfdi`,
   * las banderas de condición de pago y los cargos; y en cada renglón
   * `precio_unitario`, `precio_lista`, `costo_unitario` y `subtotal_linea`.
   *
   * Esta pantalla NO PUEDE trabajar con esa respuesta, y el fallo sería
   * silencioso y catastrófico: los precios hidratarían en 0 y el guardado
   * los escribiría en 0 de verdad, además de
   * reescribir forma/método de pago con los defaults del formulario. Por eso se
   * detecta y se corta ANTES de montar el formulario, en vez de confiar en que
   * quien llega aquí siempre tenga el rol contable.
   *
   * La ausencia de `gran_total` es el detector: `PedidoSerializer` usa
   * `fields="__all__"`, así que la clave solo puede faltar por este filtro.
   *
   * No es un caso teórico: son dos comprobaciones DISTINTAS del backend. Editar
   * exige mesa de control (clave de departamento `MESACONTROL`, ver arriba) y
   * ver los campos contables depende de `puede_ver_contabilidad`, que consulta
   * su propia lista de claves de departamento. Nada garantiza que quien pasa la
   * primera pase la segunda.
   */
  const pedidoAccountingHidden =
    Boolean(pedidoData) && pedidoData?.gran_total === undefined;

  /**
   * Líneas con servicios que varían POR TALLA (o con un cambio de talla mal
   * formado). El JSX compartido solo sabe describirlos por línea, así que
   * editarlas aquí las aplanaría. Ver `findLineasNoRepresentables`.
   */
  const lineasNoRepresentables = useMemo(
    () => (pedidoData ? findLineasNoRepresentables(pedidoData) : []),
    [pedidoData],
  );
  const pedidoNotRepresentable = lineasNoRepresentables.length > 0;

  /**
   * Descuento global e IEPS GUARDADOS. Son importes de cabecera que el
   * formulario no captura por ningún lado, así que se arrastran para que un
   * guardado sin cambios no los ponga en cero (ver `computeCarriedDiscountSubtotals`).
   *
   * `ieps` se reenvía como el MISMO string que devolvió el servidor, sin
   * reformatear, y SÍ entra en el `gran_total`: el servidor lo suma a la base
   * antes del IVA (nucleo-erp#1915), así que la vista previa también
   * (`computePedidoMesaControlTotals`).
   */
  const storedDescuentoGlobal = Number(pedidoData?.descuento_global) || 0;
  const storedIeps = pedidoData?.ieps ?? "0.00";
  const storedIepsAmount = Number(storedIeps) || 0;

  const userName = session?.user?.name || "Usuario";
  const sellerName = userName;
  const todayStr = getLocalTodayDate();
  const formRef = useRef<HTMLFormElement | null>(null);
  const emptyValues = useMemo(() => createEmptyValues(todayStr, userName), [todayStr, userName]);

  const customers = useMemo(
    () => onboardingData?.busqueda.clientes ?? [],
    [onboardingData?.busqueda.clientes],
  );
  const isCustomersLoading = isOnboardingLoading;

  const [errorTree, setErrorTree] = useState<ErrorNode>({});
  const [isAddProductsOpen, setIsAddProductsOpen] = useState(false);
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [isCustomerDialogOpen, setIsCustomerDialogOpen] = useState(false);
  /**
   * Salida tras un guardado correcto: `onSubmit` la marca justo antes del
   * `router.push` al detalle, con el candado todavía tomado, y
   * `useFormSubmitLock` deja de enviar. El formulario sigue montado durante la
   * navegación; lo que esto cubre son los envíos PROGRAMÁTICOS en ese hueco
   * (`requestSubmit()`…). Un Enter del teclado ya no llega: "Guardar cambios
   * del pedido" sigue deshabilitado y el navegador no hace el envío implícito
   * con el botón por defecto deshabilitado. Se declara antes de `useForm`
   * porque su `onSubmit` la escribe.
   */
  const leavingRef = useRef(false);
  const [isRouteTransitioning, setIsRouteTransitioning] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState(0);
  const [customerSelectedFromSearch, setCustomerSelectedFromSearch] = useState(false);
  const [extraServices, setExtraServices] = useState<ExtraService[]>([]);
  /**
   * Los `id` de los servicios extra que tenía el pedido al cargarse, EN ORDEN.
   *
   * `_save_pedido_servicios_extras` los empareja por índice POSICIONAL (los
   * guardados en orden de `id`) y, si el arreglo encoge, BORRA los guardados
   * que sobran al final, salvo uno que alguna vez se facturó: ese lo rechaza
   * con 400 `servicios_extras` ("ya se facturó; no se puede eliminar."). Hoy
   * gana antes el 409 `factura_detalle_ligado`, que bloquea la edición entera
   * en cuanto un servicio tiene renglón de factura.
   *
   * Esta pantalla no quita servicios guardados (ver `setExtraServicesGuarded`).
   * No basta con vigilar la longitud: añadir uno
   * y luego borrar uno guardado deja el mismo total y aun así rompe el
   * emparejamiento (el nuevo ocuparía la posición del borrado y le reescribiría
   * el nombre y el monto encima, conservando su id). Por eso se guardan las
   * identidades y no un contador.
   */
  const [serviciosExtrasBaseIds, setServiciosExtrasBaseIds] = useState<string[]>([]);
  const serviciosExtrasBase = serviciosExtrasBaseIds.length;

  const [embroideryEditIndex, setEmbroideryEditIndex] = useState<number | null>(null);
  const [isEmbroideryEditOpen, setIsEmbroideryEditOpen] = useState(false);
  const [reflectiveEditIndex, setReflectiveEditIndex] = useState<number | null>(null);
  const [isReflectiveEditOpen, setIsReflectiveEditOpen] = useState(false);
  const [sizesEditIndex, setSizesEditIndex] = useState<number | null>(null);
  const [isSizesEditOpen, setIsSizesEditOpen] = useState(false);

  const [extraServicesInitialized, setExtraServicesInitialized] = useState(false);
  /**
   * `visible_en_factura` por servicio extra, indexado por el `id` que usa la
   * tabla del formulario. `ExtraService` no lo lleva —es un campo que solo
   * existe en pedidos— y el payload lo exige, así que se conserva aparte para no
   * reescribir a `true` un servicio marcado como no facturable. Los servicios
   * capturados en esta sesión no están en el mapa y salen con `true`, el mismo
   * default del modelo.
   */
  const extraServicesVisibilityRef = useRef<Record<string, boolean>>({});

  /**
   * El catálogo SAT es REQUISITO de hidratación, no un adorno: es la única
   * tabla que relaciona el PK del régimen (lo que guarda el pedido) con su
   * código (lo que habla el formulario). Si se hidratara sin él, el select
   * caería al respaldo del cliente y `form.reset` —que corre UNA sola vez— no
   * se volvería a ejecutar cuando el catálogo llegara tarde.
   */
  const satRegimenes = satInfo?.regimenes_fiscales;

  const initialFormValues = useMemo(() => {
    if (!pedidoData || !onboardingData || !loadedProductsById || !satRegimenes) return null;
    if (pedidoAccessDenied || pedidoNotSyncable || pedidoAccountingHidden) return null;
    if (pedidoNotEditableStatus || contextoBloqueos) return null;
    if (pedidoNotRepresentable) return null;
    const matchedCustomer = onboardingData.busqueda.clientes.find(
      (c) => c.id === pedidoData.cliente,
    );
    return mapPedidoDetailToFormValues(
      pedidoData,
      todayStr,
      userName,
      satRegimenes,
      matchedCustomer,
      loadedProductsById,
    );
  }, [
    pedidoData,
    todayStr,
    userName,
    onboardingData,
    loadedProductsById,
    satRegimenes,
    pedidoAccessDenied,
    pedidoNotSyncable,
    pedidoAccountingHidden,
    pedidoNotRepresentable,
    pedidoNotEditableStatus,
    contextoBloqueos,
  ]);

  /**
   * Código SAT del formulario → PK que espera el backend.
   *
   * `null` cuando no se puede traducir (catálogo aún sin cargar, valor vacío, o
   * un código que no está en el catálogo). Quien lo consume decide qué hacer con
   * ese `null`: NUNCA mandarlo como `cliente_regimen_fiscal: null`, que borraría
   * el régimen guardado en el snapshot fiscal del pedido.
   */
  const resolveRegimenFiscalPk = useCallback(
    (codigo: string | undefined): number | null => {
      const normalized = (codigo ?? "").trim();
      if (!normalized || !satRegimenes) return null;
      return (
        satRegimenes.find((regimen) => regimen.codigo === normalized)
          ?.id_sat_regimen_fiscal ?? null
      );
    },
    [satRegimenes],
  );

  /**
   * ¿El valor del formulario sigue siendo el que ya tiene guardado el pedido?
   *
   * Distingue los dos motivos por los que la traducción puede fallar. Si no
   * cambió, omitir la clave es exactamente lo correcto: el pedido conserva su
   * régimen. Si SÍ cambió y no se puede traducir, omitir se tragaría una
   * edición deliberada, así que el guardado se detiene con el error en el campo.
   */
  const isRegimenFiscalUnchanged = useCallback(
    (codigo: string | undefined) => {
      const normalized = (codigo ?? "").trim();
      const storedPk = pedidoData?.cliente_regimen_fiscal ?? null;
      const storedCodigo =
        storedPk != null
          ? (satRegimenes?.find((regimen) => regimen.id_sat_regimen_fiscal === storedPk)
              ?.codigo ?? "")
          : "";
      return normalized === storedCodigo;
    },
    [pedidoData?.cliente_regimen_fiscal, satRegimenes],
  );

  // Denegación definitiva del backend: de vuelta al listado de Mesa de Control.
  useEffect(() => {
    if (!pedidoAccessDenied) return;
    router.replace(OPERATIONS_ORDERS_PATH);
  }, [pedidoAccessDenied, router]);

  useEffect(() => {
    if (!pedidoData || !initialFormValues || extraServicesInitialized) return;

    setSelectedCustomerId(pedidoData.cliente || 0);
    setCustomerSelectedFromSearch(pedidoData.cliente > 0);
    const visibility: Record<string, boolean> = {};
    setExtraServices(
      (pedidoData.servicios_extras ?? []).map((service) => {
        visibility[String(service.id)] = service.visible_en_factura;
        return {
          id: String(service.id),
          nombre: service.nombre,
          monto: Number(service.monto) || 0,
          cantidad: service.cantidad,
        };
      }),
    );
    extraServicesVisibilityRef.current = visibility;
    setServiciosExtrasBaseIds(
      (pedidoData.servicios_extras ?? []).map((service) => String(service.id)),
    );
    setExtraServicesInitialized(true);
  }, [extraServicesInitialized, initialFormValues, pedidoData]);

  /**
   * `setExtraServices` blindado: acepta añadir y editar, rechaza ENCOGER.
   *
   * `QuoteFormContent` entrega el setter crudo a un botón de papelera por fila.
   * Un arreglo más corto no es un 400 por sí mismo: `_save_pedido_servicios_extras`
   * empareja por posición y borra los guardados que sobran AL FINAL (salvo los
   * facturados alguna vez, que rechaza con 400 `servicios_extras`), así que
   * quitar uno de en medio reescribiría los siguientes sobre la fila equivocada
   * y borraría el último. Se envuelve aquí para que ninguna ruta —incluido ese
   * botón, que además se pinta deshabilitado— quite un servicio guardado.
   *
   * Nota sobre el ORDEN: el backend empareja por índice posicional, así que
   * reordenar reescribiría valores sobre filas ajenas. El JSX compartido NO
   * permite reordenar (no hay drag, ni mover arriba/abajo, ni sort), y los dos
   * únicos cambios de orden posibles son añadir —que anexa al final— y quitar,
   * que es lo que este guard impide. Con eso el emparejamiento posicional queda
   * a salvo sin tener que tocar el componente.
   */
  const setExtraServicesGuarded = useCallback<typeof setExtraServices>(
    (update) => {
      setExtraServices((prev) => {
        const next = typeof update === "function" ? update(prev) : update;
        /* Los servicios guardados tienen que seguir estando, EN SU MISMA
         * POSICIÓN. Comparar identidades y no longitudes es lo que cierra el
         * caso "añadir uno y borrar uno guardado", que deja el total igual. */
        const conservaLaBase = serviciosExtrasBaseIds.every(
          (id, index) => next[index]?.id === id,
        );
        if (!conservaLaBase) {
          toast.error(
            "No se pueden quitar ni reordenar los servicios extras existentes. Cancela primero los documentos ligados al pedido.",
          );
          return prev;
        }
        return next;
      });
    },
    [serviciosExtrasBaseIds],
  );

  /**
   * Cliente cuyas direcciones se piden (EC-768).
   *
   * Antes de hidratar —el efecto de arriba fija `selectedCustomerId` solo
   * cuando ya llegaron pedido, onboarding y catálogo SAT— se piden las del
   * cliente DEL PEDIDO, que es lo único que necesitan: así salen en cuanto
   * responde el detalle, en paralelo con onboarding y SAT. Mientras tanto el
   * formulario no se pinta (`showForm`), así que no hay selección del usuario
   * que pisar.
   *
   * Ya hidratado manda el estado del formulario, igual que antes: la
   * hidratación fija ese mismo cliente (misma llave, sin segunda petición) y
   * cualquier cambio posterior del usuario (`handleSelectCustomer`,
   * `handleReset`) se sigue tal cual.
   *
   * No se piden cuando YA se sabe que el formulario no se va a hidratar: por lo
   * que dice el detalle, porque el precheck ya respondió con bloqueos, o porque
   * onboarding o el catálogo SAT ya fallaron sin datos. Solo cuentan fallos ya
   * ocurridos: nunca se espera a que el precheck, onboarding o SAT respondan,
   * que reintroduciría la cascada. Si un bloqueo llega después, queda una
   * petición de direcciones de más.
   */
  const isPedidoHydrationBlocked =
    pedidoNotSyncable ||
    pedidoAccountingHidden ||
    pedidoNotEditableStatus ||
    pedidoNotRepresentable ||
    Boolean(contextoBloqueos) ||
    isOnboardingError ||
    isSatInfoError;
  const addressesCustomerId = extraServicesInitialized
    ? selectedCustomerId
    : (pedidoData?.cliente ?? 0);
  const addressesEnabled = extraServicesInitialized
    ? customerSelectedFromSearch && selectedCustomerId > 0
    : !isPedidoHydrationBlocked && addressesCustomerId > 0;
  const { addresses: customerAddresses } = useCustomerAddresses({
    customerId: addressesCustomerId,
    enabled: addressesEnabled,
  });

  const showForm =
    Boolean(initialFormValues) &&
    extraServicesInitialized &&
    !isContextoLoading &&
    !isOnboardingLoading &&
    !isCurrenciesLoading;

  /**
   * Partidas que viajaron en el último Guardar. El 400 `color` (EC-641) no dice
   * qué partida falló —solo nombres de producto—, así que se recalculan sobre
   * lo que se ENVIÓ, no sobre lo que el usuario haya tocado desde entonces.
   */
  const submittedItemsRef = useRef<QuoteItem[]>([]);

  const applyServerValidationIssues = useCallback((rawIssues: QuoteValidationIssue[]) => {
    const issues = rawIssues.flatMap((issue) =>
      issue.path === REQUIRED_COLOR_KEY
        ? getServerColorIssues(submittedItemsRef.current, resolvedProductsById)
        : [issue],
    );
    const nextErrors: ErrorNode = {};
    issues.forEach((issue) => {
      setErrorByPath(nextErrors, issue.path.split(".").filter(Boolean), issue.message);
    });
    setErrorTree((prev) => ({ ...prev, ...nextErrors }));
    const issuePaths = issues.map((issue) => issue.path).filter(Boolean);
    if (formRef.current) {
      requestAnimationFrame(() => {
        if (!formRef.current) return;
        scrollToFirstValidationError(formRef.current, issuePaths);
      });
    }
  }, [resolvedProductsById]);

  /**
   * Bloqueo aparecido DESPUÉS de abrir la pantalla: el 409 del guardado. Se
   * guarda para pintarlo con la misma lista que el precheck en vez de dejar solo
   * un toast, y no se limpia — el pedido ya no es editable en esta sesión.
   */
  const [bloqueoTardio, setBloqueoTardio] = useState<PedidoMesaControlContexto | null>(null);

  const { mutateAsync: updatePedidoMutation, isPending: isUpdatingPedido } =
    useUpdatePedidoMesaControl({
      onValidationError: applyServerValidationIssues,
      onBloqueado: setBloqueoTardio,
    });

  /**
   * Marca UN campo del formulario con un error y hace scroll hasta él.
   *
   * Genérico a propósito: lo usan las validaciones previas al envío que no
   * vienen de Zod ni del backend (`requireSelectedCustomer`,
   * `requireResolvableRegimenFiscal`). Para un campo nuevo con la misma
   * necesidad, se llama a esto — no se escribe otro ayudante igual al lado.
   */
  const setFieldError = useCallback((path: string, message: string) => {
    const nextErrors: ErrorNode = {};
    setErrorByPath(nextErrors, path.split("."), message);
    setErrorTree((prev) => ({ ...prev, ...nextErrors }));
    if (formRef.current) {
      const formElement = formRef.current;
      requestAnimationFrame(() => scrollToFirstValidationError(formElement, [path]));
    }
  }, []);

  /**
   * `Pedido.cliente` es un FK OBLIGATORIO (a diferencia de `Cotizacion`, que sí
   * admite `null`). Sin cliente seleccionado el backend responde un 400 sobre
   * `pedido.cliente`, una ruta que no corresponde a ningún campo del formulario
   * y que por tanto no se pinta en ninguna parte. Se corta aquí, señalando el
   * buscador de cliente, que es donde se arregla.
   */
  const requireSelectedCustomer = useCallback(() => {
    if (selectedCustomerId > 0) return true;
    setFieldError("clienteBusqueda", "Selecciona un cliente");
    return false;
  }, [selectedCustomerId, setFieldError]);

  /**
   * Un servicio extra que YA existía no puede quedarse sin nombre: el backend lo
   * exige (`CharField` requerido) y el payload no lo puede descartar: sacarlo
   * del arreglo desalinearía el emparejamiento posicional y el backend borraría
   * otro servicio, el último. Se corta con el error sobre su propio campo.
   */
  const requireNombresDeServiciosBase = useCallback(() => {
    // También uno AÑADIDO con monto u otro dato y sin nombre: el payload ya no lo
    // descarta en silencio (solo descarta filas nuevas vacías, `isDroppedServiceRow`).
    const index = extraServices.findIndex((service, i) =>
      requiresServiceName(service, i, serviciosExtrasBase),
    );
    if (index === -1) return true;
    setFieldError(
      `servicios_extras.${index}.nombre`,
      index < serviciosExtrasBase
        ? "Este servicio ya existe en el pedido: ponle nombre en vez de vaciarlo."
        : "Ponle nombre a este servicio o quítalo.",
    );
    return false;
  }, [extraServices, serviciosExtrasBase, setFieldError]);

  /**
   * Corta el guardado solo cuando el usuario CAMBIÓ el régimen fiscal a un valor
   * que no se puede traducir a PK. Si no lo cambió, no hay nada que validar: la
   * clave simplemente no viajará y el pedido conserva la que ya tiene.
   */
  const requireResolvableRegimenFiscal = useCallback(
    (codigo: string | undefined) => {
      if (resolveRegimenFiscalPk(codigo) != null) return true;
      if (isRegimenFiscalUnchanged(codigo)) return true;
      /* VACÍO no es un cambio: es "no tengo nada que decir de este campo". Se
       * omite la clave y el pedido conserva su régimen. Bloquear aquí dejaba el
       * guardado muerto —el select de régimen está `disabled` en el JSX
       * compartido, así que el mensaje "vuelve a seleccionarlo" no tenía dónde
       * cumplirse— en cuanto se elegía un cliente sin régimen registrado. */
      if (!(codigo ?? "").trim()) return true;
      setFieldError(
        "regimenFiscal",
        "No se pudo resolver el régimen fiscal en el catálogo SAT. Vuelve a seleccionarlo.",
      );
      return false;
    },
    [isRegimenFiscalUnchanged, resolveRegimenFiscalPk, setFieldError],
  );

  const form = useForm({
    defaultValues: initialFormValues ?? emptyValues,
    onSubmit: async ({ value }) => {
      // Con "Usar el mismo teléfono" se validan y envían los teléfonos derivados.
      const parsed = quoteSubmitSchema.safeParse({
        ...withMirroredShippingPhones(value),
        servicios_extras: extraServices,
      });

      // eslint-disable-next-line @typescript-eslint/no-use-before-define -- crossRules (hook que necesita form) se declara abajo; binding no primitivo, ver CLAUDE.md (EC-701)
      const anticipoIssue = crossRules.getAnticipoIssue(value);
      const submitIssues = collectQuoteSubmitIssues(
        parsed.success ? [] : parsed.error.issues,
        value,
        anticipoIssue,
        // Procesos que la categoría de la partida no admite (CO-04 / CO-05).
        {
          matriz: onboardingData?.catalogos.matriz_compatibilidad ?? EMPTY_MATRIZ,
          products: resolvedProducts.products,
        },
      );
      /* Color obligatorio con variantes (EC-641): `editar-mesa-control` lo
       * rechaza con 400 aunque la edición solo toque la cabecera. Se corta aquí
       * SOLO en las partidas cuyo producto está en el catálogo, que son las que
       * se pueden arreglar con "Asignar color". Las que no están (o un catálogo
       * que no cargó) no se bloquean: puede que su producto no tenga variantes y
       * el backend las acepte; si no, el 400 las marca (ver
       * `applyServerValidationIssues`).
       * Solo en este flujo: un borrador de cotización se guarda incompleto. */
      submitIssues.push(
        ...getMissingColorLines(
          value.items ?? [],
          resolvedProductsById,
        )
          .filter((line) => line.state === "assignable")
          .map((line) => ({
            path: ["items", line.index, "colorId"],
            message: MISSING_COLOR_MESSAGE,
          })),
      );
      if (submitIssues.length > 0) {
        const nextErrors: ErrorNode = {};
        submitIssues.forEach((issue) => {
          if (issue.path.length === 0) return;
          setErrorByPath(nextErrors, issue.path, issue.message);
        });
        // eslint-disable-next-line @typescript-eslint/no-use-before-define -- crossRules (hook que necesita form) se declara abajo; binding no primitivo, ver CLAUDE.md (EC-701)
        crossRules.markCrossRulesFired(submitIssues, nextErrors);
        setErrorTree(nextErrors);
        // Resumen de errores; al cerrarlo, la vista va al primer campo inválido.
        // eslint-disable-next-line @typescript-eslint/no-use-before-define -- showErrorSummary sale de un hook declarado abajo; binding no primitivo, ver CLAUDE.md (EC-701)
        showErrorSummary(submitIssues);
        return;
      }
      // Inalcanzable (un schema fallido siempre trae issues); estrecha el tipo.
      if (!parsed.success) return;
      // Inalcanzable también: el formulario solo se monta con el pedido ya
      // hidratado (`initialFormValues`); estrecha el tipo para `sucursal`.
      if (!pedidoData) return;

      if (!requireSelectedCustomer()) return;
      if (!requireResolvableRegimenFiscal(parsed.data.regimenFiscal)) return;
      if (!requireNombresDeServiciosBase()) return;

      setErrorTree({});

      // ── Importes de cabecera ──────────────────────────────────────────────
      // `subtotal` y `gran_total` no viajan: desde nucleo-erp#1915 el servidor
      // los recalcula de los renglones y cargos en cada guardado e ignora los
      // del cliente (los dos tienen default en el modelo: son opcionales). Sí
      // viaja el descuento global, que el servidor no deriva de nada.
      // Mismas partidas que la vista previa y el aviso: el precio a centavos que
      // viaja en `detalle` (`withPayloadPrices`), así el recorte nunca deja un
      // descuento mayor al subtotal que calcula el servidor.
      const payloadItems = withPayloadPrices(parsed.data.items ?? []);
      const { descuentoTotal: descuentoTotalAmount } = computeCarriedDiscountSubtotals(
        payloadItems,
        storedDescuentoGlobal,
      );

      const servicioEnvio = parsed.data.servicioEnvioActivo ? (parsed.data.envio ?? 0) : 0;
      const programaBordados = parsed.data.programaBordadosActivo
        ? (parsed.data.programa_bordados ?? 0)
        : 0;
      const bordadoPantalones = parsed.data.bordadoPantalonesExtrasActivo
        ? (parsed.data.bordado_pantalones_extras ?? 0)
        : 0;
      const serigrafia = parsed.data.serigrafiaActivo ? (parsed.data.serigrafia ?? 0) : 0;
      const reflejante = parsed.data.reflejanteActivo ? (parsed.data.reflejante ?? 0) : 0;

      const condicion = parsed.data.condicionPago ?? "100_anticipo";
      const resolvedRegimenFiscalPk = resolveRegimenFiscalPk(parsed.data.regimenFiscal);

      // ── Detalle COMPLETO: nada se puede omitir (ver buildDetalleFromItems) ─
      const detalle = buildDetalleFromItems(parsed.data.items ?? []);

      const payload: PedidoMesaControlUpdate = {
        pedido: {
          // `empresa`, `estatus`, `activo`, `cotizacion`, folios y timestamps NO
          // viajan: el serializer de cabecera los excluye. `sucursal` sí es
          // obligatoria y viaja tal cual: `Pedido.sucursal` no admite null, así
          // que el detalle siempre la trae.
          sucursal: pedidoData.sucursal,
          cliente: selectedCustomerId,
          moneda: parsed.data.moneda || 1,
          persona_pagos: parsed.data.persona_pagos ?? "",
          correo_facturas: parsed.data.correo_facturas ?? "",
          telefono_pagos: parsed.data.telefono_pagos ?? "",
          forma_pago: parsed.data.forma_pago ?? "",
          metodo_pago: parsed.data.metodo_pago ?? "",
          uso_cfdi: parsed.data.uso_cfdi ?? "",
          tipo_pedido: parsed.data.tipo_pedido ?? 0,
          /* Código tal cual, o `null` para la opción vacía — nunca `""` (400).
           * Se normaliza AQUÍ, sin confiar en el `onChange` del select: `??`
           * dejaría pasar un `""` que se colara al estado, `isPedidoClasificacion`
           * no. */
          clasificacion: isPedidoClasificacion(parsed.data.clasificacion)
            ? parsed.data.clasificacion
            : null,
          oc: parsed.data.oc?.trim() || "",
          anticipo_total: condicion === "100_anticipo",
          anticipo_parcial: condicion === "50_anticipo",
          vendedor_autoriza: condicion === "vendedor_autoriza",
          pago_antes_embarque: condicion === "pago_antes_embarque",
          por_confirmar: condicion === "por_confirmar",
          otra_cantidad: condicion === "otra_cantidad",
          monto: parsed.data.condicionPagoMonto
            ? String(parsed.data.condicionPagoMonto)
            : "0",
          cliente_razon_social: parsed.data.razonSocial || "",
          cliente_nombre: parsed.data.clienteNombre || "",
          cliente_rfc: parsed.data.rfc || "",
          /* El formulario habla en CÓDIGOS SAT y el backend espera el PK de
           * `SatRegimenFiscal`. Antes se mandaba `Number(codigo)` —o sea el
           * literal 626— y el serializer respondía 400 ("Clave primaria 626
           * inválida - objeto no existe"), bloqueando el guardado aunque no se
           * hubiera tocado nada.
           *
           * Si la traducción no se puede hacer, la clave se OMITE. Omitir
           * PRESERVA lo guardado (la vista solo hace `setattr` de las claves
           * recibidas); mandar `null` lo BORRARÍA, porque el campo es nullable.
           * El caso en que omitir se tragaría una edición real ya quedó cortado
           * arriba por `requireResolvableRegimenFiscal`. */
          ...(resolvedRegimenFiscalPk != null
            ? { cliente_regimen_fiscal: resolvedRegimenFiscalPk }
            : {}),
          cliente_direccion_fiscal: parsed.data.direccionFiscal || "",
          cliente_colonia: parsed.data.coloniaFiscal || "",
          cliente_codigo_postal: parsed.data.codigoPostalFiscal || "",
          cliente_ciudad: parsed.data.ciudadFiscal || "",
          cliente_estado: parsed.data.estadoFiscal || "",
          destinatario: parsed.data.destinatario || "",
          empresa_envio: parsed.data.empresaEnvio || "",
          telefono_envio: parsed.data.telefonoEnvio || "",
          celular_envio: parsed.data.celularEnvio || "",
          direccion_envio: parsed.data.direccionEnvio || "",
          colonia_envio: parsed.data.coloniaEnvio || "",
          codigo_postal: parsed.data.codigoPostalEnvio || "",
          ciudad_envio: parsed.data.ciudadEnvio || "",
          estado_envio: parsed.data.estadoEnvio || "",
          referencias: parsed.data.referenciasEnvio || "",
          embarque_parcial: Boolean(parsed.data.embarque_parcial),
          comentarios_parcialidad: parsed.data.embarque_parcial
            ? parsed.data.comentarios_parcialidad || ""
            : "",
          observaciones: parsed.data.observaciones || "",
          envio: servicioEnvio ? String(servicioEnvio.toFixed(2)) : "0.00",
          programa_bordados: programaBordados ? String(programaBordados.toFixed(2)) : "0.00",
          bordado_pantalones_extras: bordadoPantalones
            ? String(bordadoPantalones.toFixed(2))
            : "0.00",
          serigrafia: serigrafia ? String(serigrafia.toFixed(2)) : "0.00",
          reflejante: reflejante ? String(reflejante.toFixed(2)) : "0.00",
          bordado_logotipo: Boolean(parsed.data.bordado_logotipo),
          flete: parsed.data.flete ? String(parsed.data.flete.toFixed(2)) : "0.00",
          seguros: parsed.data.seguros ? String(parsed.data.seguros.toFixed(2)) : "0.00",
          anticipo: parsed.data.anticipo ? String(parsed.data.anticipo.toFixed(2)) : "0.00",
          descuento_global: String(descuentoTotalAmount.toFixed(2)),
          // Arrastre verbatim: el formulario no tiene campo de IEPS (el resumen
          // solo pinta el guardado), así que recalcularlo solo podía borrarlo.
          ieps: storedIeps,
          iva: IVA_TASA_FIJA,
        },
        detalle,
        /* `nombre` es `CharField(max_length=150)` requerido y no admite blanco,
         * así que un servicio sin nombre tumbaría el guardado.
         *
         * Solo se descartan los servicios AÑADIDOS en esta sesión que quedaron
         * sin nombre. Los que venían del pedido no se pueden filtrar: el
         * emparejamiento es posicional y el backend borra los guardados que
         * sobran al final, así que quitar uno de en medio reescribiría los
         * siguientes sobre la fila equivocada y borraría el último. Uno guardado
         * que se quede sin nombre se corta antes, en
         * `requireNombresDeServiciosBase`. */
        servicios_extras: parsed.data.servicios_extras
          .filter((service, index) => !isDroppedServiceRow(service, index, serviciosExtrasBase))
          .map((service) => ({
            nombre: (service.nombre ?? "").trim(),
            monto: String((service.monto ?? 0).toFixed(2)),
            // `min_value=1` en el serializer; la vista previa usa la misma regla.
            cantidad: toPayloadServiceQuantity(service.cantidad),
            visible_en_factura:
              service.id != null
                ? (extraServicesVisibilityRef.current[service.id] ?? true)
                : true,
          })),
      };

      submittedItemsRef.current = value.items ?? [];
      try {
        await updatePedidoMutation({
          pedidoId,
          cotizacionId: pedidoData?.cotizacion ?? null,
          payload,
        });
      } catch {
        // `useUpdatePedidoMesaControl` ya avisó (toast + errores de campo).
        return;
      }

      leavingRef.current = true;
      setIsRouteTransitioning(true);
      router.push(`/orders/${pedidoId}?from=operations`);
    },
  });

  // Reglas cruzadas del schema de cotización (condición de pago → monto,
  // embarque parcial → comentarios): se reevalúan fuera del submit, igual que
  // en el alta y la edición de cotización. Ver `useQuoteCrossRules`.
  // El gran total se lee en vivo para la regla del anticipo (EC-563, CO-03).
  // eslint-disable-next-line @typescript-eslint/no-use-before-define -- granTotal (primitivo del store) se calcula abajo; el hook no se compila y, compilado, el compilador rechaza esta lectura en vez de memoizarla, ver CLAUDE.md (EC-701)
  const crossRules = useQuoteCrossRules(() => form.state.values, setErrorTree, () => granTotal);
  const { showErrorSummary, errorSummaryProps } = useQuoteSubmitErrorSummary(formRef);

  // Hidrata el formulario una sola vez, en cuanto el detalle está disponible.
  const wasInitializedRef = useRef(false);
  useEffect(() => {
    if (initialFormValues && !wasInitializedRef.current) {
      wasInitializedRef.current = true;
      form.reset(initialFormValues);
      crossRules.resetCrossRules();
    }
  }, [form, initialFormValues, crossRules]);

  const values = useStore(form.baseStore, (state) => state.values);

  // Los teléfonos NO se copian (EC-563, T-021): el fiscal no trae teléfono de
  // envío, y copiar "Teléfono pagos" solo se hace a petición con la casilla
  // "Usar el mismo teléfono".
  useEffect(() => {
    if (!values.enviarDomicilioFiscal) return;
    form.setFieldValue("destinatario", values.clienteNombre || "");
    form.setFieldValue("empresaEnvio", values.razonSocial || "");
    form.setFieldValue("direccionEnvio", values.direccionFiscal || "");
    form.setFieldValue("coloniaEnvio", values.coloniaFiscal || "");
    form.setFieldValue("codigoPostalEnvio", values.codigoPostalFiscal || "");
    form.setFieldValue("ciudadEnvio", values.ciudadFiscal || "");
    form.setFieldValue("estadoEnvio", values.estadoFiscal || "");
  }, [
    form,
    values.ciudadFiscal,
    values.clienteNombre,
    values.codigoPostalFiscal,
    values.coloniaFiscal,
    values.direccionFiscal,
    values.enviarDomicilioFiscal,
    values.estadoFiscal,
    values.razonSocial,
  ]);

  const watchedDocRelacionado = useMemo(
    () => `pedido-oc${(values.oc ?? "").trim()}`,
    [values.oc],
  );

  useEffect(() => {
    if (values.docRelacionado === watchedDocRelacionado) return;
    form.setFieldValue("docRelacionado", watchedDocRelacionado);
  }, [form, values.docRelacionado, watchedDocRelacionado]);

  const normalizePath = (field: string) => field.replace(/\[(\d+)\]/g, ".$1");

  const clearFieldErrors = useCallback((field: string) => {
    const path = field.replace(/\[(\d+)\]/g, ".$1").split(".");
    setErrorTree((prev) => {
      if (!prev || typeof prev !== "object") return prev;
      const next = structuredClone(prev) as ErrorNode;
      let current: unknown = next;
      for (let index = 0; index < path.length - 1; index += 1) {
        const key = path[index];
        if (!current || typeof current !== "object") return next;
        current = (current as Record<string, unknown>)[key];
      }
      if (current && typeof current === "object") {
        delete (current as Record<string, unknown>)[path[path.length - 1]];
      }
      return next;
    });
  }, []);

  const clienteSearchTerm = values.clienteBusqueda ?? "";

  const setClienteSearchTerm = (value: string) => {
    form.setFieldValue("clienteBusqueda", value);
    clearFieldErrors("clienteBusqueda");
  };

  const validateField = (field: QuoteField, value: QuoteFormValues[QuoteField]) => {
    const fieldSchema = quoteFormSchema.shape[field];
    const parsed = fieldSchema.safeParse(value);
    // El schema de UN campo no ve las reglas cruzadas (0 pasa `min(0)`, ""
    // pasa `.optional()`): sin esto, salir del campo borraba su error aunque
    // la regla siguiera rota.
    if (parsed.success && isQuoteCrossRuleField(field) && crossRules.validateCrossRuleOnBlur(field, value)) {
      return false;
    }
    if (parsed.success) {
      // En un campo de regla cruzada el blur solo retira el error PROPIO de la
      // regla: uno del servidor (el del anticipo trae el mismo texto) se queda
      // hasta que se edite el campo, que lo limpia en su `onChange`.
      if (isQuoteCrossRuleField(field)) {
        crossRules.clearOwnCrossRuleError(field);
      } else {
        clearFieldErrors(field);
      }
      return true;
    }
    setErrorTree((prev) => {
      const next = structuredClone(prev) as ErrorNode;
      next[field] = { message: parsed.error.issues[0]?.message ?? "Valor inválido" };
      return next;
    });
    return false;
  };

  const getError = (field: string): FormFieldError | undefined => {
    const value = getPathValue(errorTree, normalizePath(field));
    if (value && typeof value === "object" && "message" in value) {
      return value as FormFieldError;
    }
    return undefined;
  };

  const watchedItems = useMemo(() => values.items ?? [], [values.items]);
  // Las partidas con el precio a centavos que manda el payload (`withPayloadPrices`):
  // vista previa, aviso del recorte y guardado parten del mismo bruto que el servidor.
  const payloadPricedItems = useMemo(() => withPayloadPrices(watchedItems), [watchedItems]);
  const { subtotal, descuentoTotal, ivaAmount, granTotal, saldoPendiente } = useMemo(() => {
    // El descuento con la MISMA función y las mismas partidas que el payload
    // (`computeCarriedDiscountSubtotals`); IVA y gran total con la cuenta del servidor
    // (`computePedidoMesaControlTotals`), que es quien los guarda.
    const {
      subtotal: nextSubtotal,
      descuentoTotal: nextDescuentoTotal,
      baseSubtotal: nextBaseSubtotal,
    } = computeCarriedDiscountSubtotals(payloadPricedItems, storedDescuentoGlobal);
    const servicioEnvioTotal = values.servicioEnvioActivo ? Number(values.envio) || 0 : 0;
    const programaBordadosTotal = values.programaBordadosActivo
      ? Number(values.programa_bordados) || 0
      : 0;
    const bordadoPantalonesTotal = values.bordadoPantalonesExtrasActivo
      ? Number(values.bordado_pantalones_extras) || 0
      : 0;
    const serigrafiaTotal = values.serigrafiaActivo ? Number(values.serigrafia) || 0 : 0;
    const reflejanteTotal = values.reflejanteActivo ? Number(values.reflejante) || 0 : 0;
    const extraServicesAmounts = extraServices
      .filter((service, index) => !isDroppedServiceRow(service, index, serviciosExtrasBase))
      .map((service) => ({
      monto: Number(service.monto) || 0,
      cantidad: toPayloadServiceQuantity(service.cantidad),
    }));
    const { ivaAmount: nextIvaAmount, granTotal: nextGranTotal } = computePedidoMesaControlTotals(
      nextBaseSubtotal,
      {
        flete: nonNegativeAmount(values.flete),
        seguros: nonNegativeAmount(values.seguros),
        ieps: storedIepsAmount,
        envio: servicioEnvioTotal,
        programaBordados: programaBordadosTotal,
        bordadoPantalonesExtras: bordadoPantalonesTotal,
        serigrafia: serigrafiaTotal,
        reflejante: reflejanteTotal,
        serviciosExtras: extraServicesAmounts,
      },
      IVA_TASA_FIJA,
    );
    const nextSaldoPendiente = Number(
      (nextGranTotal - nonNegativeAmount(values.anticipo)).toFixed(2),
    );
    return {
      subtotal: nextSubtotal,
      descuentoTotal: nextDescuentoTotal,
      ivaAmount: nextIvaAmount,
      granTotal: nextGranTotal,
      saldoPendiente: nextSaldoPendiente,
    };
  }, [
    payloadPricedItems,
    values.anticipo,
    values.bordadoPantalonesExtrasActivo,
    values.bordado_pantalones_extras,
    values.envio,
    values.flete,
    values.programaBordadosActivo,
    values.programa_bordados,
    values.reflejante,
    values.reflejanteActivo,
    values.serigrafia,
    values.serigrafiaActivo,
    values.seguros,
    values.servicioEnvioActivo,
    extraServices,
    serviciosExtrasBase,
    storedDescuentoGlobal,
    storedIepsAmount,
  ]);

  /* El recorte del descuento arrastrado (`computeCarriedDiscountSubtotals`) se
   * guarda sin preguntar: el servidor lo acepta y sube el `gran_total`. La
   * pantalla lo avisa con el antes y el después (EC-1135). */
  const descuentoAjuste = getCarriedDiscountAdjustment(payloadPricedItems, storedDescuentoGlobal);

  useRevalidateAnticipoOnTotalChange(crossRules, granTotal);

  const fields = useMemo(
    () =>
      watchedItems.map((item: QuoteItem, index: number) => ({
        id: `${item.productoId || "item"}-${index}`,
      })),
    [watchedItems],
  );

  /**
   * Partidas que el backend FUSIONARÍA al guardar. Se calcula sobre los mismos
   * renglones que se van a enviar y se enseña en la confirmación: el merge
   * ocurre en el servidor y no se puede impedir desde aquí, pero sí se puede
   * dejar de ser una sorpresa.
   */
  const mergeCollisions = useMemo(() => findMergeCollisions(watchedItems), [watchedItems]);

  const append = (itemOrItems: QuoteItem | QuoteItem[]) => {
    const incomingItems = Array.isArray(itemOrItems) ? itemOrItems : [itemOrItems];
    if (incomingItems.length === 0) return;
    const normalizedItems = incomingItems.map(normalizeItem);
    const currentItems = form.state.values.items ?? [];
    form.setFieldValue("items", [...currentItems, ...normalizedItems]);
    clearFieldErrors("items");
  };

  /**
   * Quitar partidas está PROHIBIDO en este flujo.
   *
   * Desde `ab63ce2` omitir del payload un renglón que existe no significa
   * "bórralo": el backend lo detecta como sobrante y responde 400. Una partida
   * agregada en esta sesión (sin `pedido_detalle_id`) sí se puede quitar, porque
   * no existe en el servidor y su ausencia no deja ningún sobrante.
   *
   * El botón de la papelera ya viene deshabilitado desde `QuoteFormContent` para
   * las partidas del servidor; esto es la última línea, no la única.
   */
  const remove = (index: number) => {
    const item = watchedItems[index];
    if (item?.pedido_detalle_id != null) {
      toast.error(
        "No se puede quitar una partida existente. Cancela primero los documentos ligados al pedido.",
      );
      return;
    }
    form.setFieldValue(
      "items",
      watchedItems.filter((_: QuoteItem, itemIndex: number) => itemIndex !== index),
    );
    // Los errores de las partidas van por índice (`items.N.*`) y quitar una
    // corre los índices: se limpian para que ninguno quede en otra fila.
    clearFieldErrors("items");
  };

  const update = (index: number, item: QuoteItem) => {
    const normalized = normalizeItem(item);
    form.setFieldValue(
      "items",
      watchedItems.map((current: QuoteItem, itemIndex: number) =>
        itemIndex === index ? normalized : current,
      ),
    );
    clearFieldErrors(`items.${index}`);
  };

  const openEmbroideryEdit = useCallback((index: number) => {
    setEmbroideryEditIndex(index);
    setIsEmbroideryEditOpen(true);
  }, []);

  const handleEmbroideryEditSave = useCallback(
    (updatedItem: QuoteItem) => {
      if (embroideryEditIndex === null) return;
      update(embroideryEditIndex, updatedItem);
      setIsEmbroideryEditOpen(false);
      setEmbroideryEditIndex(null);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [embroideryEditIndex],
  );

  const handleEmbroideryEditOpenChange = useCallback((nextOpen: boolean) => {
    setIsEmbroideryEditOpen(nextOpen);
    if (!nextOpen) setEmbroideryEditIndex(null);
  }, []);

  const openReflectiveEdit = useCallback((index: number) => {
    setReflectiveEditIndex(index);
    setIsReflectiveEditOpen(true);
  }, []);

  const handleReflectiveEditSave = useCallback(
    (updatedItem: QuoteItem) => {
      if (reflectiveEditIndex === null) return;
      update(reflectiveEditIndex, updatedItem);
      setIsReflectiveEditOpen(false);
      setReflectiveEditIndex(null);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reflectiveEditIndex],
  );

  const handleReflectiveEditOpenChange = useCallback((nextOpen: boolean) => {
    setIsReflectiveEditOpen(nextOpen);
    if (!nextOpen) setReflectiveEditIndex(null);
  }, []);

  const openSizesEdit = useCallback((index: number) => {
    setSizesEditIndex(index);
    setIsSizesEditOpen(true);
  }, []);

  /**
   * Guardar el diálogo de tallas, comprobando que NINGUNA talla existente haya
   * desaparecido.
   *
   * El diálogo compartido no tiene botón de "quitar talla", pero sí la deja
   * caer: `useSizesState.getItemSizes` filtra las de cantidad 0, y su validación
   * solo exige que el TOTAL del renglón sea > 0. O sea que poner una talla en 0
   * la borra del arreglo — y desde `ab63ce2` una talla que existe y no viaja en
   * el payload es un 400, no una baja.
   *
   * Se compara contra las tallas que traía el pedido para esta partida
   * (localizada por su `pedido_detalle_id`, no por índice, que se desplaza).
   */
  const handleSizesEditSave = useCallback(
    (updatedItem: QuoteItem) => {
      if (sizesEditIndex === null) return;
      const lineaOriginal =
        updatedItem.pedido_detalle_id != null
          ? pedidoData?.detalles.find((linea) => linea.id === updatedItem.pedido_detalle_id)
          : undefined;
      if (lineaOriginal) {
        /* Se comparan CONTEOS por talla, no pertenencia a un conjunto: nada
         * impide en el modelo (`PedidoDetalleTalla` no tiene índice único sobre
         * `(pedido_detalle, talla)`) que una línea tenga DOS filas de la misma
         * talla. Con un `Set`, perder una de las dos pasaba desapercibido y el
         * backend respondía 400 con "Tallas sobrantes: N", un mensaje que no
         * corresponde a ningún campo y que el formulario no puede pintar. */
        const contar = (ids: number[]) =>
          ids.reduce<Map<number, number>>(
            (acc, id) => acc.set(id, (acc.get(id) ?? 0) + 1),
            new Map(),
          );
        const antes = contar(lineaOriginal.tallas.map((talla) => talla.talla));
        const despues = contar((updatedItem.tallas ?? []).map((talla) => talla.tallaId));
        const perdidas = lineaOriginal.tallas.filter(
          (talla, index, todas) =>
            // Solo se nombra una vez cada talla con déficit.
            todas.findIndex((otra) => otra.talla === talla.talla) === index &&
            (despues.get(talla.talla) ?? 0) < (antes.get(talla.talla) ?? 0),
        );
        if (perdidas.length > 0) {
          toast.error(
            `No se pueden quitar tallas existentes (${perdidas
              .map((talla) => talla.talla_nombre)
              .join(", ")}). Ajusta la cantidad en lugar de dejarla en cero.`,
          );
          return;
        }
      }
      update(sizesEditIndex, updatedItem);
      setIsSizesEditOpen(false);
      setSizesEditIndex(null);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sizesEditIndex, pedidoData],
  );

  const handleSizesEditOpenChange = useCallback((nextOpen: boolean) => {
    setIsSizesEditOpen(nextOpen);
    if (!nextOpen) setSizesEditIndex(null);
  }, []);

  const handleSelectShippingAddress = useCallback(
    (address: CustomerAddress) => {
      form.setFieldValue("destinatario", address.destinatario ?? "");
      form.setFieldValue("empresaEnvio", address.empresa_envio ?? "");
      form.setFieldValue("telefonoEnvio", address.telefono_envio ?? "");
      form.setFieldValue("celularEnvio", address.celular_envio ?? "");
      form.setFieldValue("direccionEnvio", address.direccion_envio ?? "");
      form.setFieldValue("coloniaEnvio", address.colonia_envio ?? "");
      form.setFieldValue("codigoPostalEnvio", address.codigo_postal ?? "");
      form.setFieldValue("ciudadEnvio", address.ciudad_envio ?? "");
      form.setFieldValue("estadoEnvio", address.estado_envio ?? "");
      form.setFieldValue("referenciasEnvio", address.referencias ?? "");
    },
    [form],
  );

  const handleSelectCustomer = useCallback(
    (customer: OnboardingCustomer, fromSearch = true) => {
      /* El campo `regimenFiscal` habla en CÓDIGOS SAT (el catálogo de
       * onboarding se arma con `value = codigo`), y el cliente trae el PK en
       * `sat_regimen_fiscal_id`. Se traduce con el catálogo SAT, que expone las
       * dos mitades; el respaldo es el código que ya trae el propio cliente.
       *
       * NUNCA se cae a `String(sat_regimen_fiscal_id)`: eso metía un PK en un
       * campo de códigos y luego `requireResolvableRegimenFiscal` bloqueaba el
       * guardado por un valor que había escrito el propio formulario. Vacío es
       * el respaldo correcto — se omite la clave y el pedido conserva la suya. */
      const regimenValue =
        satRegimenes?.find(
          (regimen) => regimen.id_sat_regimen_fiscal === Number(customer.sat_regimen_fiscal_id),
        )?.codigo ??
        customer.sat_regimen_fiscal__codigo ??
        "";
      form.setFieldValue("clienteBusqueda", customer.razon_social ?? customer.nombre ?? "");
      form.setFieldValue("clienteNombre", customer.nombre ?? "");
      form.setFieldValue("razonSocial", customer.razon_social ?? "");
      form.setFieldValue("rfc", customer.rfc ?? "");
      form.setFieldValue("regimenFiscal", regimenValue);
      form.setFieldValue("direccionFiscal", customer.direccion_fiscal ?? "");
      form.setFieldValue("coloniaFiscal", customer.colonia ?? "");
      form.setFieldValue("codigoPostalFiscal", customer.codigo_postal ?? "");
      form.setFieldValue("ciudadFiscal", customer.ciudad ?? "");
      form.setFieldValue("estadoFiscal", customer.estado ?? "");
      // Cambiar de un cliente a OTRO deja sin sentido los teléfonos de envío del
      // anterior: se vacían, sin copiar el del nuevo (EC-563, T-021). Con "Usar el
      // mismo teléfono" se siguen derivando de "Teléfono pagos". La hidratación de
      // una cotización guardada no pasa por aquí, así que no los toca.
      const nextCustomerId = Number(customer.id) || 0;
      if (selectedCustomerId > 0 && selectedCustomerId !== nextCustomerId) {
        form.setFieldValue("telefonoEnvio", "");
        form.setFieldValue("celularEnvio", "");
      }
      setSelectedCustomerId(nextCustomerId);
      setCustomerSelectedFromSearch(fromSearch);
      form.setFieldValue("telefono_pagos", customer.telefono ?? "");
      form.setFieldValue("correo_facturas", customer.correo ?? "");
      form.setFieldValue("enviarDomicilioFiscal", true);
      form.setFieldValue("destinatario", customer.nombre ?? "");
      form.setFieldValue("empresaEnvio", customer.razon_social ?? "");
      form.setFieldValue("direccionEnvio", customer.direccion_fiscal ?? "");
      form.setFieldValue("coloniaEnvio", customer.colonia ?? "");
      form.setFieldValue("codigoPostalEnvio", customer.codigo_postal ?? "");
      form.setFieldValue("ciudadEnvio", customer.ciudad ?? "");
      form.setFieldValue("estadoEnvio", customer.estado ?? "");
      clearFieldErrors("clienteBusqueda");
    },
    [clearFieldErrors, form, satRegimenes, selectedCustomerId],
  );

  const handleCustomerCreated = (customer?: Customer) => {
    setIsCustomerDialogOpen(false);
    if (!customer) return;
    const satRegimen = satInfo?.regimenes_fiscales.find(
      (item) => item.id_sat_regimen_fiscal === customer.sat_regimen_fiscal,
    );
    handleSelectCustomer(
      {
        id: Number(customer.id),
        razon_social: customer.razon_social,
        nombre: customer.nombre,
        rfc: customer.rfc,
        correo: customer.correo,
        telefono: customer.telefono,
        direccion_fiscal: customer.direccion_fiscal,
        colonia: customer.colonia,
        codigo_postal: customer.codigo_postal,
        ciudad: customer.ciudad,
        estado: customer.estado,
        sat_regimen_fiscal_id: Number(customer.sat_regimen_fiscal),
        sat_regimen_fiscal__codigo: satRegimen?.codigo ?? "",
        sat_regimen_fiscal__descripcion: satRegimen?.descripcion ?? "",
      },
      false,
    );
  };

  /**
   * Submit directo, SIN confirmación intermedia.
   *
   * Hasta `ab63ce2` este guardado borraba y recreaba el detalle, arrastrando por
   * CASCADE los renglones de picking, factura y producción; por eso exigía
   * teclear el folio. Ese riesgo ya no existe por ninguno de sus dos lados: si
   * hay documentos ligados el backend responde 409 y no se guarda nada, y si no
   * los hay no queda nada que arrastrar. Mantener el diálogo describiría un
   * peligro imposible y entrenaría al usuario a teclear folios por costumbre.
   *
   * La validación —Zod, cliente, régimen fiscal y nombres de servicios
   * existentes— NO se repite aquí: vive entera en `form.onSubmit`, que es el
   * único camino que envía. Duplicarla tenía sentido cuando el diálogo se
   * interponía entre las dos (la primera decidía si abrirlo, la segunda corría
   * al confirmar); sin diálogo quedaban consecutivas y se pagaba dos veces el
   * `safeParse` completo del formulario en cada pulsación de Guardar.
   */
  // Candado del envío, guarda del reinicio y "Guardando..." (EC-753).
  const { handleFormSubmit, isSubmitLocked, isFormSubmitting } = useFormSubmitLock(form, {
    leavingRef,
  });

  const handleReset = () => {
    // Con un envío en curso no se toca el formulario que se está enviando.
    if (isSubmitLocked()) return;
    if (initialFormValues) {
      form.reset(initialFormValues);
      crossRules.resetCrossRules();
      const visibility: Record<string, boolean> = {};
      setExtraServices(
        (pedidoData?.servicios_extras ?? []).map((service) => {
          visibility[String(service.id)] = service.visible_en_factura;
          return {
            id: String(service.id),
            nombre: service.nombre,
            monto: Number(service.monto) || 0,
            cantidad: service.cantidad,
          };
        }),
      );
      extraServicesVisibilityRef.current = visibility;
      setSelectedCustomerId(pedidoData?.cliente || 0);
      setCustomerSelectedFromSearch((pedidoData?.cliente ?? 0) > 0);
    }
    setErrorTree({});
    toast.success("Formulario restablecido a los datos originales del pedido");
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
  };

  const handleBack = () => {
    router.push(`/orders/${pedidoId}?from=operations`);
  };

  const isPending = isFormSubmitting || isUpdatingPedido || isRouteTransitioning;

  const itemErrors = getError("items");
  const tipoPedidoError = getError("tipo_pedido");

  const tiposPedidoOptions = useMemo(
    () => [{ value: 0, label: "Seleccionar..." }, ...(onboardingData?.catalogos.tipos_pedido ?? [])],
    [onboardingData?.catalogos.tipos_pedido],
  );

  const formasPagoOptions = useMemo(
    () => [{ value: "", label: "Seleccionar..." }, ...(onboardingData?.catalogos.formas_pago ?? [])],
    [onboardingData?.catalogos.formas_pago],
  );

  const metodosPagoOptions = useMemo(
    () => [
      { value: "", label: "Seleccionar..." },
      ...(onboardingData?.catalogos.metodos_pago ?? []),
    ],
    [onboardingData?.catalogos.metodos_pago],
  );

  const regimenFiscalOptions = useMemo(
    () => [
      { value: "", label: "Seleccionar..." },
      ...(onboardingData?.catalogos.regimenes_fiscales ?? []),
    ],
    [onboardingData?.catalogos.regimenes_fiscales],
  );

  const usoCfdiOptions = useMemo(
    () => onboardingData?.catalogos.usos_cfdi ?? [],
    [onboardingData?.catalogos.usos_cfdi],
  );

  /**
   * Código ISO de la moneda elegida (`moneda` es su id): todos los importes del
   * formulario lo muestran (EC-563, CO-02). `null` mientras no hay una elegida.
   */
  const monedaCodigo =
    (currencies ?? []).find((item) => item.id === Number(values.moneda))?.codigo_iso ?? null;

  const currencyOptions = useMemo(() => {
    const preferredCodes = ["MXN", "USD", "EUR"];
    const activeCurrencies = (currencies ?? []).filter((item) => item.activo);
    const sortedCurrencies = activeCurrencies.sort((left, right) => {
      const leftIndex = preferredCodes.indexOf(left.codigo_iso);
      const rightIndex = preferredCodes.indexOf(right.codigo_iso);
      const leftPriority = leftIndex === -1 ? Number.MAX_SAFE_INTEGER : leftIndex;
      const rightPriority = rightIndex === -1 ? Number.MAX_SAFE_INTEGER : rightIndex;
      if (leftPriority !== rightPriority) return leftPriority - rightPriority;
      return left.nombre.localeCompare(right.nombre);
    });
    return [
      { value: 0, label: "Seleccionar..." },
      ...sortedCurrencies.map((item) => ({
        value: item.id,
        label: getCurrencyLabel(item),
      })),
    ];
  }, [currencies]);

  useEffect(() => {
    if (!values.moneda && currencyOptions.length > 1) {
      form.setFieldValue("moneda", Number(currencyOptions[1].value));
    }
  }, [currencyOptions, form, values.moneda]);

  useEffect(() => {
    if (usoCfdiOptions.length === 0) return;
    const preferredCfdiOption = usoCfdiOptions.find(
      (option) =>
        option.value === DEFAULT_USO_CFDI_VALUE ||
        option.label.trim().toLowerCase() === DEFAULT_USO_CFDI_LABEL.toLowerCase(),
    );
    const fallbackCfdiOption = usoCfdiOptions[0];
    const defaultCfdiValue = preferredCfdiOption?.value ?? fallbackCfdiOption.value;
    const isCurrentValueValid = usoCfdiOptions.some((option) => option.value === values.uso_cfdi);
    if (!values.uso_cfdi || !isCurrentValueValid) {
      form.setFieldValue("uso_cfdi", defaultCfdiValue);
    }
  }, [form, usoCfdiOptions, values.uso_cfdi]);

  return {
    // ── Claves PROPIAS de este flujo (las consume el wrapper, no
    //    QuoteFormContent, que las ignora por no estar en su contrato) ────────
    pedido: pedidoData,
    // Un fallo del onboarding (contexto o productos de las partidas) deja el
    // formulario sin hidratar igual que uno del pedido: mismo estado y reintento.
    pedidoLoadFailed: pedidoLoadFailed || isOnboardingError,
    /* El pedido sí cargó y lo que falló es el onboarding (clientes, catálogos o
     * los productos de sus partidas): el wrapper lo dice así. */
    onboardingLoadFailed: !pedidoLoadFailed && isOnboardingError,
    pedidoNotSyncable,
    pedidoAccountingHidden,
    pedidoNotRepresentable,
    pedidoNotEditableStatus,
    lineasNoRepresentables,
    mergeCollisions,
    // El reintento puede ser del pedido, del contexto o de sus productos.
    isPedidoRetrying: isPedidoFetching || isContextFetching || resolvedProducts.isFetching,
    retryPedidoLoad: () => {
      if (pedidoLoadFailed) void refetchPedido();
      if (isContextError) void refetchContext();
      if (resolvedProducts.isInitialError) void resolvedProducts.refetch();
    },
    contextoBloqueos: bloqueoTardio ?? contextoBloqueos,
    contextoError,
    serviciosExtrasBase,
    descuentoAjuste,

    // ── Contrato compartido con QuoteFormContent ─────────────────────────────
    form,
    formRef,
    formKey: `pedido-mesa-control-edit-${pedidoId}`,
    getError,
    clearFieldErrors,
    validateField,
    revalidateCrossRule: crossRules.revalidateCrossRule,
    isPending,
    sellerName,
    userName,
    todayStr,
    tiposPedidoOptions,
    paymentConditionOptions: PAYMENT_CONDITION_OPTIONS,
    regimenFiscalOptions,
    usoCfdiOptions,
    currencyOptions,
    monedaCodigo,
    errorSummaryProps,
    formasPagoOptions,
    metodosPagoOptions,
    sizes,
    products: resolvedProducts.products,
    productsById: resolvedProducts.productsById,
    onProductsPicked: resolvedProducts.registerProducts,
    // Matriz prenda/proceso: qué admite cada categoría (CO-04 / CO-05).
    matrizCompatibilidad: onboardingData?.catalogos.matriz_compatibilidad ?? EMPTY_MATRIZ,
    isCustomersLoading,
    isCurrenciesLoading,
    isOnboardingLoading: isOnboardingLoading || isPedidoLoading || !hasFreshPedido,
    isSizesLoading,
    isErrorSizes,
    showForm,
    /* Este flujo no tiene pantalla de éxito propia: al guardar se vuelve al
     * detalle 360° del pedido, que ya muestra el resultado real. */
    isCreationSuccessVisible: false,
    isRouteTransitioning,
    handleFormSubmit,
    handleReset,
    handleBack,
    fields,
    append,
    remove,
    update,
    watchedItems,
    watchedFecha: values.fecha,
    watchedDocRelacionado,
    watchedEnviarDomicilioFiscal: values.enviarDomicilioFiscal,
    watchedUsarMismoTelefono: values.usarMismoTelefono,
    watchedTelefonoPagos: values.telefono_pagos,
    watchedCondicionPago: values.condicionPago,
    hasCustomerSelected: selectedCustomerId !== 0,
    subtotal,
    descuentoTotal,
    ivaAmount,
    granTotal,
    saldoPendiente,
    itemsError: itemErrors,
    tipoPedidoError,
    isAddProductsOpen,
    setIsAddProductsOpen,
    editIndex,
    setEditIndex,
    clienteSearchTerm,
    setClienteSearchTerm,
    isCustomerDialogOpen,
    setIsCustomerDialogOpen,
    customers,
    handleSelectCustomer,
    handleCustomerCreated,
    customerAddresses,
    handleSelectShippingAddress,
    extraServices,
    setExtraServices: setExtraServicesGuarded,
    embroideryEditIndex,
    isEmbroideryEditOpen,
    openEmbroideryEdit,
    handleEmbroideryEditSave,
    handleEmbroideryEditOpenChange,
    reflectiveEditIndex,
    isReflectiveEditOpen,
    openReflectiveEdit,
    handleReflectiveEditSave,
    handleReflectiveEditOpenChange,
    sizesEditIndex,
    isSizesEditOpen,
    openSizesEdit,
    handleSizesEditSave,
    handleSizesEditOpenChange,
    // El renglón IEPS del resumen: el mismo importe que ya entra en `granTotal`.
    iepsAmount: storedIepsAmount,
  };
}
