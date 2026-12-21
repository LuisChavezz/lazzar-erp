import { z } from "zod";

export const WarehouseFormSchema = z.object({
  sucursal: z.number().min(1, "La sucursal es requerida"),
  codigo: z.string().min(1, "El código es requerido"),
  nombre: z.string().min(1, "El nombre del almacén es requerido"),
});

export type WarehouseFormValues = z.infer<typeof WarehouseFormSchema>;

export type WarehouseFormField = keyof WarehouseFormValues;

/** Campos con su propio lugar para un error del backend; el resto va al toast. */
export const WAREHOUSE_FORM_FIELDS: readonly WarehouseFormField[] = ["sucursal", "codigo", "nombre"];
