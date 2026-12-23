import { z } from "zod";

// Los textos obligatorios se recortan antes del "requerido" (EC-1170): el backend
// guarda vacío uno de solo espacios. Se envía la salida del esquema, ya recortada.
export const CurrencyFormSchema = z.object({
  codigo_iso: z
    .string()
    .min(3, "El código ISO debe tener 3 caracteres")
    .max(3, "El código ISO debe tener 3 caracteres")
    .regex(/^[A-Z]{3}$/, "El código ISO debe ser 3 letras mayúsculas"),
  nombre: z.string().trim().min(1, "El nombre es requerido"),
  simbolo: z.string().trim().min(1, "El símbolo es requerido"),
  decimales: z.number().min(0, "Los decimales no pueden ser negativos").max(10, "Máximo 10 decimales"),
});

export type CurrencyFormValues = z.infer<typeof CurrencyFormSchema>;

export type CurrencyFormField = keyof CurrencyFormValues;

/** En la edición el código no se captura: es de solo lectura (EC-1174). */
export const CurrencyEditSchema = CurrencyFormSchema.omit({ codigo_iso: true });

/** Campos con su propio lugar para un error del backend; el resto va al toast. */
export const CURRENCY_FORM_FIELDS: readonly CurrencyFormField[] = [
  "codigo_iso",
  "nombre",
  "simbolo",
  "decimales",
];
