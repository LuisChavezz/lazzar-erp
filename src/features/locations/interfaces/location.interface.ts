import { Branch } from "../../branches/interfaces/branch.interface"
import { Company } from "../../companies/interfaces/company.interface"
import { Warehouse } from "../../warehouses/interfaces/warehouse.interface";

/** `EstatusUbicacion` (nucleo-erp, `inventarios/models.py`). */
export const LOCATION_STATUSES = ["ACTIVO", "INACTIVO", "BLOQUEADO"] as const;
export type LocationStatus = (typeof LOCATION_STATUSES)[number];

/** `TipoUbicacion` (nucleo-erp, `inventarios/models.py`). */
export const LOCATION_TYPES = [
  "INVENTARIO",
  "RECIBO",
  "PICKING",
  "RESERVA",
  "STAGING",
  "EMBARQUE",
  "CUARENTENA",
  "DEVOLUCION",
] as const;
export type LocationType = (typeof LOCATION_TYPES)[number];

/**
 * Ubicación tal como la devuelven `GET /inventarios/ubicaciones/` (arreglo sin
 * `limit`, página `{count, results}` con él) y su detalle. `almacen_nombre`
 * llega resuelto desde EC-1038; `nombre_completo` es "Almacén - P-R-N-Pos".
 */
export interface Location {
  id_ubicacion: number;
  empresa: Company["id"];
  sucursal: Branch["id"];
  almacen: Warehouse["id_almacen"];
  almacen_nombre: string | null;
  tipo_ubicacion: LocationType;
  estatus: LocationStatus;
  pasillo: string;
  rack: string;
  nivel: string;
  posicion: string;
  nombre_completo: string;
  created_at: string;
  updated_at: string;
}

export interface LocationCreate {
  almacen: Warehouse["id_almacen"];
  pasillo: string;
  rack: string;
  estatus: LocationStatus;
}

/**
 * Edición (PATCH): solo los campos que cambiaron. Con PUT, el backend guardaba
 * vacíos `nivel` y `posicion`, que el formulario no muestra (EC-1165).
 */
export type LocationPatch = Partial<LocationCreate>;

/** `GET /inventarios/ubicaciones/filtros/`: lo presente en las ubicaciones visibles. */
export interface LocationsFiltros {
  almacenes: { id: number; nombre: string | null }[];
  sucursales: { id: number; nombre: string | null }[];
  estatus: string[];
  tipos_ubicacion: string[];
}
