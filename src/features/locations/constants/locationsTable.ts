import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import {
  defineServerTable,
  enumParam,
  positiveIdParam,
  serverTableDefaultQuery,
} from "@/src/utils/serverTableParams";
import { LOCATION_STATUSES, LOCATION_TYPES, type Location } from "../interfaces/location.interface";
import { getLocationsPage } from "../services/actions";

/**
 * Prefijo de TODAS las consultas de ubicaciones: la tabla
 * (`["locations", "list", params]`), sus catálogos (`"filtros"`) y las de los
 * formularios (`"por-almacen"`, `"activas-total"`). Alta, edición y baja lo
 * invalidan, así que tabla y selectores se releen juntos.
 */
export const LOCATIONS_KEY = ["locations"] as const;

/**
 * Contrato del listado con `GET /inventarios/ubicaciones/` (EC-1038,
 * nucleo-erp#1705):
 * - Filtros: `almacen`, `estatus` y `tipo_ubicacion`. Inválido = 400.
 * - `search`: pasillo, rack, nivel, posición o nombre del almacén.
 * - `ordering`: la lista blanca del backend; `-id` desempata (el backend lo
 *   traduce a `id_ubicacion`).
 * - Paginación `limit`/`offset` (tope 500).
 *
 * Vive en Configuración junto a otras tablas en modo servidor: prefijo `ubi_`.
 */
export const locationsTable = defineServerTable({
  filters: {
    almacen: positiveIdParam,
    estatus: enumParam(LOCATION_STATUSES),
    tipo_ubicacion: enumParam(LOCATION_TYPES),
  },
  search: { param: "search" },
  ordering: {
    fields: ["almacen_nombre", "pasillo", "rack", "nivel", "posicion", "estatus", "tipo_ubicacion", "created_at"],
    default: "-created_at",
    tiebreaker: "-id",
  },
  urlPrefix: "ubi_",
});

// A nivel de módulo: una referencia estable entre renders.
export const locationsAdapter = limitOffsetAdapter<Location>();

/** Vista por defecto, SIN React: para el prefetch de la tarjeta de Configuración. */
export const locationsTableDefaultQuery = () =>
  serverTableDefaultQuery({
    definition: locationsTable,
    adapter: locationsAdapter,
    queryKey: LOCATIONS_KEY,
    queryFn: getLocationsPage,
  });
