import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import type { Quote } from "@/src/features/quotes/interfaces/quote.interface";
import type {
  QuoteClienteOption,
  SIN_VENDEDOR,
} from "@/src/features/quotes/interfaces/quote-list.interface";

/**
 * Una fila del listado de Mesa de Control (`GET /ventas/mesa-control/`): la
 * MISMA forma que el de Cotizaciones de Ventas (`CotizacionDashboardItemSerializer`,
 * `Quote`) con las claves que Mesa lee además. El listado NO trae `detalles`,
 * `servicios_extras`, `anticipo`, `flete`, `seguros` ni los datos de envío,
 * pago o facturación: esos viven en el detalle (`QuoteById`), que se pide al
 * abrir "Ver detalles".
 */
export interface OperationsQuote extends Quote {
  /** PK del vendedor; `null` sin vendedor. */
  vendedor: number | null;
  /** Nombre del vendedor (o su correo); `null` sin vendedor. */
  vendedor_nombre: string | null;
  /**
   * C.P. de ENVÍO de la cotización (EC-1081), tal como se capturó: puede venir
   * sucio (espacios, letras). `null` sin capturar.
   */
  codigo_postal: string | null;
  motivo_rechazo: string | null;
}

/** `?limit=&offset=` → `{ count, next, previous, results }`. Sin `limit`, el arreglo completo. */
export type OperationsQuoteListResponse = PaginatedListResponse<OperationsQuote>;

/** Una opción del filtro de vendedor: su id, o `"sin_vendedor"`. */
export interface QuoteVendedorOption {
  value: number | typeof SIN_VENDEDOR;
  label: string;
}

/** Una opción del filtro de moneda: su código (`"MXN"`), o `"sin_moneda"`. */
export interface QuoteMonedaOption {
  value: string;
  label: string;
}

/**
 * `GET /ventas/mesa-control/opciones/`: clientes, vendedores y monedas de TODAS
 * las cotizaciones del listado (estatus 2 y 5), sin reaccionar a los filtros.
 * Cada `value` es el parámetro del listado; las marcas "Sin …" van al final y
 * solo si existen.
 */
export interface OperationsQuoteFilterOptions {
  cliente: QuoteClienteOption[];
  vendedor: QuoteVendedorOption[];
  moneda: QuoteMonedaOption[];
}

/**
 * Respuesta de las cuatro acciones de mesa de control (`autorizar`, `rechazar`,
 * `aceptar-cambios`, `rechazar-cambios`). NO es la fila del listado:
 * `cotizacion` llega con `CotizacionSerializer` —el modelo plano, sin
 * `estatus_label`, `cliente_nombre`, `pedido_id` ni lo demás que el listado
 * deriva aparte—. Solo se tipa lo que se usa. `pedido` solo viene al autorizar,
 * que es cuando nace. `pedido_id` solo viene al aceptar cambios: la acción
 * reescribe los renglones, servicios extras y totales de ese pedido.
 * `rechazar` y `rechazar-cambios` no traen ninguno de los dos.
 */
export interface OperationsQuoteActionResponse {
  cotizacion: Pick<
    OperationsQuote,
    "id" | "estatus" | "autorizada_at" | "cambios_solicitados_at" | "updated_at" | "motivo_rechazo"
  >;
  pedido?: { id: number; folio: string | null };
  pedido_id?: number;
}
