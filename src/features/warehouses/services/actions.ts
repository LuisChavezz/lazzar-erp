import { v1_api } from "@/src/api/v1.api";
import { Warehouse, WarehouseCreate, WarehousePatch } from "../interfaces/warehouse.interface";

export const getWarehouses = async (): Promise<Warehouse[]> => {
  const response = await v1_api.get("/inventarios/almacenes/");

  return response.data;
};

export const createWarehouse = async (warehouse: WarehouseCreate): Promise<Warehouse> => {
  const response = await v1_api.post("/inventarios/almacenes/", warehouse);

  return response.data;
};

/**
 * PATCH y no PUT: un PUT sin `sucursal` la deja en `null`, y uno completo regresa
 * lo que otra persona haya cambiado (EC-1160).
 */
export const updateWarehouse = async (id: number, changes: WarehousePatch): Promise<Warehouse> => {
  const response = await v1_api.patch(`/inventarios/almacenes/${id}/`, changes);

  return response.data;
};

export const deleteWarehouse = async (id: number): Promise<void> => {
  await v1_api.delete(`/inventarios/almacenes/${id}/`);
};