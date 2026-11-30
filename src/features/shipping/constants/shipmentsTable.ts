import {
  booleanParam,
  csvEnumParam,
  defineServerTable,
  enumParam,
  monthParam,
  positiveIdParam,
  type ServerTableParam,
} from "@/src/utils/serverTableParams";
import type { ShipmentEstado } from "../interfaces/shipping.interface";
import { SHIPMENT_PAQUETERIAS } from "../schemas/shipping.schema";

/** `?estado=` del endpoint. Un entregado sigue `ACTIVO`. */
export const SHIPMENT_ESTADO_VALUES = ["ACTIVO", "CANCELADO"] as const satisfies readonly ShipmentEstado[];

const exactEstadoParam = enumParam(SHIPMENT_ESTADO_VALUES);

/** `?estado=` sin distinguir mayúsculas ni espacios, como en los enlaces guardados (`?estado=cancelado`). */
const estadoParam: ServerTableParam<ShipmentEstado> = {
  parse: (raw) => exactEstadoParam.parse(raw.trim().toUpperCase()),
  serialize: exactEstadoParam.serialize,
};

/**
 * Códigos de `?transporte=` (nucleo-erp#1509), uno o varios separados por coma:
 * local, cada paquetería, con guía y sin paquetería (`PAQUETERIA`), o sin dato.
 * Otro código daría 400. Las opciones que se ofrecen salen de `filtros/`, solo
 * las que están en esta lista (`acceptedTransporteOptions`).
 */
export const SHIPMENT_TRANSPORTE_VALUES = [
  "LOCAL",
  ...SHIPMENT_PAQUETERIAS.map((paqueteria) => paqueteria.value),
  "PAQUETERIA",
  "SIN_DATO",
] as const;

const transporteParam = csvEnumParam(SHIPMENT_TRANSPORTE_VALUES);

/**
 * Opciones de transporte que el filtro acepta. Una paquetería nueva del backend
 * no se ofrece hasta agregarla a la lista: elegirla no haría nada.
 */
export const acceptedTransporteOptions = <T extends { value: string }>(options: readonly T[]): T[] =>
  options.filter((option) => transporteParam.parse(option.value) !== null);

/**
 * Rangos de piezas sin huecos entre sí: `piezas_min` es inclusivo y
 * `piezas_max` EXCLUSIVO, así que 50 cae en el primero y 200 en el segundo. Con
 * un rango, el backend no devuelve cancelados (sus piezas regresaron al almacén).
 */
export const SHIPMENT_PIEZAS_RANGES = [
  { value: "1-50", label: "1 a 50 pzas", params: { piezas_min: "1", piezas_max: "51" } },
  { value: "51-200", label: "51 a 200 pzas", params: { piezas_min: "51", piezas_max: "201" } },
  { value: "mas-200", label: "Más de 200 pzas", params: { piezas_min: "201" } },
] as const;

/**
 * Contrato del listado con `GET /wms/despachos/?vista=lista` (nucleo-erp#1509):
 * - `estado`, `mes`, `cliente`, `transporte`, `con_guia`: tal cual al backend.
 * - `rango_piezas` es de la URL: `shipmentsApiParams` lo traduce a
 *   `piezas_min`/`piezas_max`.
 * - `search`: folio del embarque o del pedido, cliente, guía, transporte o chofer.
 * - Orden por defecto: el del backend (el embarque más reciente primero,
 *   `-packing.created_at, -id`), que `?ordering=` no puede expresar: sin orden
 *   elegido no se envía. El `-id` de `default` no corresponde a ninguna columna,
 *   así que ningún encabezado muestra flecha.
 */
export const shipmentsTable = defineServerTable({
  filters: {
    estado: estadoParam,
    mes: monthParam,
    cliente: positiveIdParam,
    transporte: transporteParam,
    con_guia: booleanParam,
    rango_piezas: enumParam(SHIPMENT_PIEZAS_RANGES.map((range) => range.value)),
  },
  search: { param: "search" },
  ordering: {
    fields: ["packing_folio", "fecha_creacion", "cliente", "transporte", "guia", "contenido"],
    default: "-id",
    tiebreaker: "-id",
    omitDefault: true,
  },
});
