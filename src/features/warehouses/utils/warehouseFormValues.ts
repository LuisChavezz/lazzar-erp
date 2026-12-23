import { NO_BRANCH } from "@/src/features/branches/utils/branchSelectOptions";
import type { Warehouse, WarehousePatch } from "../interfaces/warehouse.interface";
import type { WarehouseFormValues } from "../schemas/warehouse.schema";

/**
 * Valores con que arranca la EDICIÓN. Salen solo del almacén: su sucursal nunca
 * se sustituye, esté o no en la lista cargada (EC-1160).
 */
export const warehouseEditValues = (
  warehouse: Pick<Warehouse, "sucursal" | "codigo" | "nombre">,
): WarehouseFormValues => ({
  // La columna admite `null` en el backend: sin sucursal hay que elegir una.
  sucursal: warehouse.sucursal ?? NO_BRANCH,
  codigo: warehouse.codigo,
  nombre: warehouse.nombre,
});

/**
 * Solo los campos que cambiaron respecto a como se ABRIÓ el formulario. Lo que
 * no se tocó no viaja, así que una fila vieja no regresa lo que otra persona
 * haya cambiado entretanto (p. ej. la sucursal).
 */
export const diffWarehouseValues = (
  original: WarehouseFormValues,
  next: WarehouseFormValues,
): WarehousePatch => {
  const changes: WarehousePatch = {};
  if (next.sucursal !== original.sucursal) changes.sucursal = next.sucursal;
  if (next.codigo !== original.codigo) changes.codigo = next.codigo;
  if (next.nombre !== original.nombre) changes.nombre = next.nombre;
  return changes;
};
