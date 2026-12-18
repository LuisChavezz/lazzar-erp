import { toLocalDateKey } from "@/src/utils/formatDate";
import { parsePositiveId } from "@/src/utils/parsePositiveId";
import {
  csvEnumParam,
  defineServerTable,
  normalizeServerTableSearch,
  type ServerTableParam,
} from "@/src/utils/serverTableParams";
import { KANBAN_COLUMNS } from "../constants/kanbanColumns";
import { SIN_CLIENTE } from "../interfaces/quote-list.interface";

/**
 * Parámetros del listado de cotizaciones en MODO SERVIDOR (EC-809 sobre el
 * contrato de EC-811). Todo es puro: lo leen la tabla (`useQuotesTable`), los
 * KPIs y las pruebas.
 */

/** Estatus del catálogo como texto (`?estatus=1,4`), en su orden: el del tablero (EC-751). */
export const QUOTE_ESTATUS_VALUES: readonly string[] = KANBAN_COLUMNS.map((column) =>
  String(column.estatus),
);

/** `?cliente=<id>` o `?cliente=sin_cliente`. Cualquier otro valor es inválido (ausente). */
export const quoteClienteParam: ServerTableParam<number | typeof SIN_CLIENTE> = {
  parse: (raw) => (raw === SIN_CLIENTE ? SIN_CLIENTE : parsePositiveId(raw)),
  serialize: (value) => String(value),
};

/**
 * Campos de `?ordering=` que la tabla ofrece, todos en la lista blanca del
 * backend. `importe_sin_iva` ordena agrupando por moneda (código), sin moneda
 * al final en los dos sentidos (nucleo-erp#1817).
 */
export const QUOTE_ORDERING_FIELDS = [
  "id",
  "estatus",
  "created_at",
  "cliente__razon_social",
  "importe_sin_iva",
] as const;

/**
 * Búsqueda de cotizaciones (`q`): sin el "#" con que se pinta el folio. El
 * backend busca igual "#01850" que "01850" (nucleo-erp#1864); quitarlo aquí
 * deja una sola forma en la URL y en la llave de la consulta, y evita buscar un
 * "#" solo. Lo comparten Ventas y Mesa de Control.
 */
export const normalizeQuoteSearch = (value: string): string => value.replace(/^#\s*/, "");

/**
 * Contrato de la tabla con `GET /ventas/cotizaciones/`.
 *
 * - `estatus` acepta uno o varios (CSV): el filtro del encabezado escribe uno,
 *   y una URL con varios (`?estatus=1,4`) sigue valiendo.
 * - Orden por defecto: el del backend sin `?ordering=` (`-created_at` con los
 *   nulos al final, luego `-id`), el mismo del tablero; no se envía. Al elegir
 *   un orden se envía con `-id` de desempate.
 */
export const quotesTable = defineServerTable({
  filters: {
    estatus: csvEnumParam(QUOTE_ESTATUS_VALUES),
    cliente: quoteClienteParam,
  },
  search: { param: "q", normalize: normalizeQuoteSearch },
  ordering: {
    fields: QUOTE_ORDERING_FIELDS,
    default: "-created_at",
    tiebreaker: "-id",
    // Sin orden elegido no se envía `ordering`: el del backend pone las
    // cotizaciones sin `created_at` al final (como `tablero/` y su "cargar
    // más"), y `?ordering=-created_at` las pondría primero.
    omitDefault: true,
  },
});

/**
 * Búsqueda del tablero (EC-1092): la MISMA `q` que manda el listado por el
 * mismo texto. Sin NUL, sin espacios en los extremos, con tope de largo y sin
 * el "#" inicial del folio; un "#" solo queda vacío, es decir, sin búsqueda.
 *
 * El listado normaliza al teclear (`normalizeServerTableSearch`), guarda ese
 * valor en la URL y lo vuelve a normalizar al leerla (`readServerTableState`).
 * Como quitar el "#" no es idempotente, "##01850" termina en `q=01850`. Aquí
 * se reproducen esas dos pasadas en UN solo lugar: el tablero llama a esta
 * función una vez y nadie la vuelve a aplicar (`quoteBoardSearchParams` no
 * normaliza).
 */
export const normalizeQuoteBoardSearch = (raw: string): string =>
  normalizeServerTableSearch(quotesTable, normalizeServerTableSearch(quotesTable, raw));

/**
 * Parámetros de búsqueda de `tablero/` y de su "cargar más": `{ q }` con la
 * búsqueda YA normalizada (`normalizeQuoteBoardSearch`), o nada si está vacía.
 * No vuelve a normalizar: el ajuste del "#" no es idempotente, así que otra
 * pasada cambiaría la `q` ("###01850" pasaría de "#01850" a "01850").
 */
export const quoteBoardSearchParams = (normalizedSearch: string): Record<string, string> =>
  normalizedSearch ? { q: normalizedSearch } : {};

/** Días que abarca el indicador "Cotizaciones · 30 días", hoy incluido. */
export const QUOTE_RECENT_DAYS = 30;

/**
 * Rango de `kpis/` de los últimos 30 días con hoy incluido: `fecha_desde` =
 * hoy − 29 y `fecha_hasta` = hoy, en el día LOCAL del navegador. El backend
 * compara contra el día local de `created_at` (ambos inclusivos).
 */
export const getRecentQuotesRange = (now: Date): { fecha_desde: string; fecha_hasta: string } => {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (QUOTE_RECENT_DAYS - 1));
  return { fecha_desde: toLocalDateKey(from), fecha_hasta: toLocalDateKey(now) };
};
