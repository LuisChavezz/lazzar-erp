import { z } from "zod";
import { LOCATION_STATUSES } from "../interfaces/location.interface";

export const LocationFormSchema = z.object({
  almacen: z.number().min(1, "El almacén es requerido"),
  pasillo: z.string().min(1, "El pasillo es requerido"),
  rack: z.string().min(1, "El rack es requerido"),
  // Los tres de `EstatusUbicacion`: una ubicación BLOQUEADA también se edita.
  estatus: z.enum(LOCATION_STATUSES, {
    message: "El estatus es requerido.",
  }),
});

export type LocationFormValues = z.infer<typeof LocationFormSchema>;

/** Campos con su propio lugar para un error del backend; el resto va al toast. */
export const LOCATION_FORM_FIELDS: readonly (keyof LocationFormValues)[] = [
  "almacen",
  "pasillo",
  "rack",
  "estatus",
];
