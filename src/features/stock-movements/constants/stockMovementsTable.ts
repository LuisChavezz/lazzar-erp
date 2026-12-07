import { STOCK_MOVEMENTS_QUERY_KEY } from "@/src/constants/stockQueryKeys";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import {
  dateParam,
  defineServerTable,
  enumParam,
  positiveIdParam,
  serverTableDefaultQuery,
  type ServerTableFilterValues,
} from "@/src/utils/serverTableParams";
import { STOCK_MOVEMENT_TIPOS, type StockMovement } from "../interfaces/stock-movements.interface";
import { getStockMovementsPage } from "../services/actions";

/**
 * Contrato del listado con `GET /inventarios/movimientos/?vista=lista`
 * (EC-1038, nucleo-erp#1705):
 * - Filtros: `tipo`, `usuario`, `almacen` (algún renglón que sale de él o entra
 *   a él), `sucursal` y `fecha_desde`/`fecha_hasta` (días de México,
 *   inclusivos). Un valor inválido es 400, así que todos se validan aquí.
 * - `search`: folio del documento de origen (también `AJ-`, `DEV-`, `MOV-<id>`),
 *   usuario, observaciones o SKU/producto de algún renglón.
 * - `ordering`: la lista blanca del backend, con `-id` de desempate.
 * - Paginación `limit`/`offset` (tope 500).
 *
 * Vive en Configuración, donde varias tablas en modo servidor comparten
 * `/config`: el prefijo `mov_` evita que herede la búsqueda o la página de otra.
 */
export const stockMovementsTable = defineServerTable({
  filters: {
    tipo: enumParam(STOCK_MOVEMENT_TIPOS),
    usuario: positiveIdParam,
    almacen: positiveIdParam,
    sucursal: positiveIdParam,
    fecha_desde: dateParam,
    fecha_hasta: dateParam,
  },
  dateRanges: [{ from: "fecha_desde", to: "fecha_hasta" }],
  search: { param: "search" },
  ordering: {
    fields: ["fecha_movimiento", "tipo_movimiento", "usuario_nombre", "sucursal_nombre", "almacen_nombre", "renglones"],
    default: "-fecha_movimiento",
    tiebreaker: "-id",
  },
  urlPrefix: "mov_",
});

export type StockMovementsFilterValues = ServerTableFilterValues<(typeof stockMovementsTable)["filters"]>;

// A nivel de módulo: una referencia estable entre renders.
export const stockMovementsAdapter = limitOffsetAdapter<StockMovement>();

/** Vista por defecto, SIN React: para el prefetch de la tarjeta de Configuración. */
export const stockMovementsTableDefaultQuery = () =>
  serverTableDefaultQuery({
    definition: stockMovementsTable,
    adapter: stockMovementsAdapter,
    queryKey: STOCK_MOVEMENTS_QUERY_KEY,
    queryFn: getStockMovementsPage,
  });
