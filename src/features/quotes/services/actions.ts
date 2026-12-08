import { v1_api } from "@/src/api/v1.api";
import {
  readQuoteResource,
  type QuoteDetailSource,
  type QuoteResource,
  type QuoteResourceRead,
  type QuoteResourceReaders,
} from "../utils/quoteResource";
import {
  QuoteById,
  QuoteComentario,
  QuoteCreate,
  QuoteOnboardingContext,
  QuoteOnboardingProduct,
  QuoteOnboardingProductsPage,
  QuoteSubmitForReviewResponse,
} from "../interfaces/quote.interface";
import {
  chunkOnboardingProductIds,
  normalizeOnboardingProductIds,
} from "../utils/onboardingProductIds";
import type {
  QuoteBoard,
  QuoteFilterOptions,
  QuoteKpis,
  QuoteListResponse,
} from "../interfaces/quote-list.interface";


// ─── Listado en modo servidor (EC-811) ─────────────────────────────────────────

/** Una página del listado (`?limit=&offset=`, filtros, `q` y `ordering`). */
export const getQuotesPage = async (
  params: Record<string, string | number>,
): Promise<QuoteListResponse> => {
  const response = await v1_api.get<QuoteListResponse>("/ventas/cotizaciones/", { params });
  return response.data;
};

/** Catálogo del filtro de cliente; no acepta parámetros (un desconocido → 400). */
export const getQuoteFilterOptions = async (): Promise<QuoteFilterOptions> => {
  const response = await v1_api.get<QuoteFilterOptions>("/ventas/cotizaciones/opciones/");
  return response.data;
};

/**
 * Conteos por estatus e importes por moneda con los filtros del listado. Solo
 * filtros: `ordering`, `limit` u `offset` responden 400.
 */
export const getQuoteKpis = async (params: Record<string, string>): Promise<QuoteKpis> => {
  const response = await v1_api.get<QuoteKpis>("/ventas/cotizaciones/kpis/", { params });
  return response.data;
};

/** Las 5 columnas del tablero con sus primeras `por_columna` filas; sin `ordering`. */
export const getQuoteBoard = async (
  params: Record<string, string | number>,
): Promise<QuoteBoard> => {
  const response = await v1_api.get<QuoteBoard>("/ventas/cotizaciones/tablero/", { params });
  return response.data;
};

export const getQuoteById = async (id: number): Promise<QuoteById> => {
  const response = await v1_api.get<QuoteById>(`/ventas/cotizaciones/${id}/`);
  return response.data;
};

/**
 * Detalle de una cotización leído desde el recurso de Mesa de Control.
 *
 * Misma forma de respuesta que `getQuoteById`: `MesaControlViewSet` hereda
 * `retrieve` de `CotizacionViewSet` sin redefinirlo, así que ambas rutas
 * serializan con `CotizacionFullSerializer`. Lo único que cambia es el
 * queryset: `/ventas/cotizaciones/{id}/` filtra por `vendedor` para usuarios
 * no admin —404 para mesa de control, que casi nunca es el vendedor—, mientras
 * que `/ventas/mesa-control/{id}/` acota por empresa y estatus [2, 5].
 *
 * Existe aparte en lugar de reapuntar `getQuoteById` porque ese lo consumen
 * también la pestaña general de Cotizaciones, Ventas y el detalle de pedido,
 * donde el alcance de mesa de control (solo estatus 2 y 5) escondería registros.
 */
export const getMesaControlQuoteById = async (
  id: number
): Promise<QuoteById> => {
  const response = await v1_api.get<QuoteById>(`/ventas/mesa-control/${id}/`);
  return response.data;
};

export type { QuoteDetailSource, QuoteResource } from "../utils/quoteResource";

const QUOTE_DETAIL_READERS: QuoteResourceReaders<QuoteById> = {
  cotizaciones: getQuoteById,
  "mesa-control": getMesaControlQuoteById,
};

/**
 * Detalle de cotización por el recurso que declara la pantalla (ver
 * `QuoteDetailSource`), con el recurso que lo sirvió: los comentarios de esa
 * cotización se leen de ese mismo recurso.
 */
export const getQuoteDetailById = (
  id: number,
  source: QuoteDetailSource
): Promise<QuoteResourceRead<QuoteById>> =>
  readQuoteResource(QUOTE_DETAIL_READERS, id, source);

const QUOTE_COMENTARIOS_READERS: QuoteResourceReaders<QuoteComentario[]> = {
  cotizaciones: async (id) =>
    (await v1_api.get<QuoteComentario[]>(`/ventas/cotizaciones/${id}/comentarios/`)).data,
  "mesa-control": async (id) =>
    (await v1_api.get<QuoteComentario[]>(`/ventas/mesa-control/${id}/comentarios/`)).data,
};

/**
 * Historial de rechazos y reenvíos, en orden cronológico. Mismos alcances que
 * el detalle, así que se lee del recurso CONCRETO del detalle al que acompaña
 * —el fijo de su `source` o el que resolvió su respaldo—, nunca con un
 * respaldo propio: así detalle y comentarios no pueden divergir.
 */
export const getQuoteComentarios = (
  id: number,
  resource: QuoteResource
): Promise<QuoteComentario[]> => QUOTE_COMENTARIOS_READERS[resource](id);

export const createQuote = async (quote: QuoteCreate): Promise<QuoteCreate> => {
  const response = await v1_api.post<QuoteCreate>("/ventas/cotizaciones/onboarding/", quote);
  return response.data;
};

// ─── Onboarding de cotización (EC-1044 / EC-1045) ─────────────────────────────
//
// Sin parámetros de producto el endpoint regresa el catálogo COMPLETO (~2700
// productos, 6.6 MB). Toda llamada lleva un parámetro de producto explícito:
// el contexto (`solo=contexto`), productos por id o una búsqueda.

const QUOTE_ONBOARDING_URL = "/ventas/cotizaciones/onboarding/";

/** Tope de la búsqueda de productos del selector (EC-1045). */
export const QUOTE_PRODUCT_SEARCH_LIMIT = 50;

/**
 * Vendedor, catálogos, clientes y matriz, sin productos: `solo=contexto`
 * (nucleo-erp#1734) responde lo mismo que el modo normal con
 * `busqueda.productos: []`, sin consultar productos ni variantes. El tipo
 * omite esas dos llaves para que nadie las lea como catálogo.
 */
export const getQuoteOnboardingContext = async (): Promise<QuoteOnboardingContext> => {
  const { data } = await v1_api.get<QuoteOnboardingContext>(QUOTE_ONBOARDING_URL, {
    // `producto_limit=1` es una red: con #1734 se ignora bajo `solo=contexto`;
    // un backend anterior ignora `solo` y sin el tope bajaría el catálogo completo.
    params: { solo: "contexto", producto_limit: 1 },
  });
  return data;
};

/**
 * Los productos `ids` (los de una cotización o pedido ya guardado), incluidos
 * los inactivos y los que no tienen variantes activas. Un id inexistente o de
 * otra empresa simplemente no llega. Con `ids` vacío no pide nada:
 * `producto_ids=` vacío regresaría el catálogo completo. `producto_limit=1` es
 * una red: el backend ignora el tope con `producto_ids`.
 */
export const getQuoteOnboardingProductsByIds = async (
  ids: readonly number[],
): Promise<QuoteOnboardingProduct[]> => {
  const normalized = normalizeOnboardingProductIds(ids);
  if (normalized.length === 0) return [];
  const pages = await Promise.all(
    chunkOnboardingProductIds(normalized).map(async (chunk) => {
      const { data } = await v1_api.get<{ busqueda: QuoteOnboardingProductsPage }>(
        QUOTE_ONBOARDING_URL,
        { params: { solo: "productos", producto_ids: chunk.join(","), producto_limit: 1 } },
      );
      return data.busqueda.productos;
    }),
  );
  return pages.flat();
};

/**
 * Búsqueda del selector: activos con variantes activas cuyo `nombre`,
 * `descripcion`, `cod_proscai` o `codigo` contienen `q` (sin `q`, los primeros
 * por nombre), hasta `QUOTE_PRODUCT_SEARCH_LIMIT`.
 */
export const searchQuoteOnboardingProducts = async (
  q: string,
  signal?: AbortSignal,
): Promise<QuoteOnboardingProductsPage> => {
  const params: Record<string, string | number> = {
    solo: "productos",
    producto_limit: QUOTE_PRODUCT_SEARCH_LIMIT,
  };
  if (q) params.producto_q = q;
  const { data } = await v1_api.get<{ busqueda: QuoteOnboardingProductsPage }>(
    QUOTE_ONBOARDING_URL,
    { params, signal },
  );
  return data.busqueda;
};

export const updateQuote = async (cotizacion_id: number, quote: Partial<QuoteCreate>): Promise<QuoteById> => {
  const response = await v1_api.post<QuoteById>(`/ventas/cotizaciones/onboarding/`, { ...quote, cotizacion_id });
  return response.data;
};

// ─── Envía la cotización a revisión (Borrador/Rechazada → Por Autorizar) ──────
/**
 * `comentario` es OPCIONAL: el backend solo lo guarda (entrada `REENVIO` del
 * historial) si la cotización está en estatus 4; desde 1 o 5 lo ignora. Por
 * eso solo se manda cuando hay texto, y sin él la petición va sin cuerpo,
 * exactamente como antes.
 */
export const submitQuoteForReview = async (
  id: number,
  comentario?: string
): Promise<QuoteSubmitForReviewResponse> => {
  const response = await v1_api.post<QuoteSubmitForReviewResponse>(
    `/ventas/cotizaciones/${id}/enviar-revision/`,
    comentario ? { comentario } : undefined
  );
  return response.data;
};