import { z } from "zod";
import { isFolioRangeValid } from "../utils/folioRange";

export const FOLIO_RANGE_MESSAGE = "El folio final debe ser mayor o igual al folio inicial";

// Los textos se recortan antes de validar (EC-1170): el backend guarda vacío uno de
// solo espacios. Se envía la salida del esquema, ya recortada. El separador es
// obligatorio porque sin él dos series distintas pueden generar el mismo folio
// (`F` con 10012 y `F1` con 12).
export const SerieFolioFormSchema = z
  .object({
    tipo_documento: z.string().trim().min(1, "El tipo de documento es requerido"),
    serie: z.string().trim().min(1, "La serie es requerida").max(20, "La serie no puede tener más de 20 caracteres"),
    // `null` = campo vacío. Un final de 0 el backend lo lee como rango agotado, no
    // como "sin límite".
    folio_inicial: z.number("El folio inicial debe ser un número").min(0, "El folio inicial no puede ser negativo").nullable(),
    folio_final: z.number("El folio final debe ser un número").min(1, "El folio final debe ser al menos 1").nullable(),
    prefijo: z.string().trim().max(20, "El prefijo no puede tener más de 20 caracteres"),
    sufijo: z.string().trim().max(20, "El sufijo no puede tener más de 20 caracteres"),
    relleno_ceros: z.number().min(0, "El relleno de ceros no puede ser negativo"),
    separador: z.string().trim().min(1, "El separador es requerido").max(5, "El separador no puede tener más de 5 carácter"),
    incluir_anio: z.boolean(),
    reiniciar_anual: z.boolean(),
    sucursal: z.number().min(1, "La sucursal es requerida"),
  })
  .refine((data) => isFolioRangeValid(data.folio_inicial, data.folio_final), {
    path: ["folio_final"],
    message: FOLIO_RANGE_MESSAGE,
  });

export type SerieFolioFormValues = z.infer<typeof SerieFolioFormSchema>;

export type SerieFolioFormField = keyof SerieFolioFormValues;

/** Campos con su propio lugar para un error del backend; el resto va al toast. */
export const SERIE_FOLIO_FORM_FIELDS: readonly SerieFolioFormField[] = [
  "tipo_documento",
  "serie",
  "folio_inicial",
  "folio_final",
  "prefijo",
  "sufijo",
  "relleno_ceros",
  "separador",
  "incluir_anio",
  "reiniciar_anual",
  "sucursal",
];
