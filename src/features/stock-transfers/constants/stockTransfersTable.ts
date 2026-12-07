import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import {
  dateParam,
  defineServerTable,
  enumParam,
  positiveIdParam,
  serverTableDefaultQuery,
} from "@/src/utils/serverTableParams";
import { TRANSFERENCIA_STATUSES, type TransferenciaListItem } from "../interfaces/stock-transfer.interface";
import { getTransferenciasPage } from "../services/actions";

/**
 * Prefijo de TODAS las consultas de la lista de traspasos (lista y `filtros/`).
 * Alta (`useCreateStockTransfer`), surtido (`useCreatePicking`,
 * `useTransferPicking`) y cancelaciones WMS lo invalidan, y `revertir/` escribe
 * su resultado en las páginas en caché (`replaceCachedRow`, que acepta la
 * página `{results}`).
 */
export const TRANSFERENCIAS_KEY = ["transferencias"] as const;

/**
 * Contrato del listado con `GET /wms/transferencias/?vista=lista` (EC-1038,
 * nucleo-erp#1705):
 * - Filtros: `status`, `almacen` (de origen o de destino), `usuario` y
 *   `fecha_desde`/`fecha_hasta` sobre `fecha_creacion` (días de México,
 *   inclusivos). Inválido = 400, así que todos se validan aquí.
 * - `search`: folio, almacén de origen o destino, usuario u observaciones.
 * - `ordering`: la lista blanca del backend, con `-id` de desempate.
 * - Paginación `limit`/`offset` (tope 500).
 *
 * Vive en Configuración junto a otras tablas en modo servidor: prefijo `tr_`.
 */
export const stockTransfersTable = defineServerTable({
  filters: {
    status: enumParam(TRANSFERENCIA_STATUSES),
    almacen: positiveIdParam,
    usuario: positiveIdParam,
    fecha_desde: dateParam,
    fecha_hasta: dateParam,
  },
  dateRanges: [{ from: "fecha_desde", to: "fecha_hasta" }],
  search: { param: "search" },
  ordering: {
    fields: ["folio", "status", "fecha_creacion", "usuario_nombre", "almacen_origen_nombre", "almacen_destino_nombre"],
    default: "-fecha_creacion",
    tiebreaker: "-id",
  },
  urlPrefix: "tr_",
});

// A nivel de módulo: una referencia estable entre renders.
export const stockTransfersAdapter = limitOffsetAdapter<TransferenciaListItem>();

/** Vista por defecto, SIN React: para el prefetch de la tarjeta de Configuración. */
export const stockTransfersTableDefaultQuery = () =>
  serverTableDefaultQuery({
    definition: stockTransfersTable,
    adapter: stockTransfersAdapter,
    queryKey: TRANSFERENCIAS_KEY,
    queryFn: getTransferenciasPage,
  });
