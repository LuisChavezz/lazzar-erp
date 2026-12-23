import { z } from "zod";
import { INTERNATIONAL_GOODS } from "../constants/supplierTypes";

const emailSchema = z.string().email();

/**
 * La regla de "Internacional" va en `superRefine` del objeto: conserva `.shape`,
 * que usan la validación por campo (`useSupplierForm`) y la lista de campos que
 * pueden mostrar un error del backend (`supplierErrorMessages`).
 */
export const SupplierFormSchema = z
  .object({
    // ── Campos requeridos ──────────────────────────────────────────────────
    nombre: z.string().min(1, "El nombre es requerido"),
    razon_social: z.string().min(1, "La razón social es requerida"),
    rfc: z.string().min(1, "El RFC es requerido"),

    // ── Campos opcionales ──────────────────────────────────────────────────
    // Se mantienen las validaciones de formato/valor, pero no son obligatorios.
    // Contacto, teléfono y correo vacíos son `""`: el backend no acepta `null`.
    email: z
      .string()
      .trim()
      .refine((value) => value === "" || emailSchema.safeParse(value).success, "Email inválido"),
    telefono: z.string().trim(),
    contacto_principal: z.string().trim(),
    dias_credito: z.coerce.number().int().min(0, "No puede ser negativo"),
    limite_credito: z.string(),

    // ── Clasificación (EC-1173) ────────────────────────────────────────────
    es_proveedor_mp: z.boolean(),
    es_proveedor_pt: z.boolean(),
    es_bordador: z.boolean(),
    es_maquilero: z.boolean(),
    es_internacional: z.boolean(),
    internacional_telas: z.boolean(),
    internacional_avios: z.boolean(),
    internacional_prendas: z.boolean(),
    pais: z.string().trim().max(60, "Máximo 60 caracteres"),
    tax_id: z.string().trim().max(40, "Máximo 40 caracteres"),

    // ── Catálogos (obligatorios) ───────────────────────────────────────────
    // `0` es el "Seleccionar..." del select: sin opción elegida no se envía. En
    // edición, un valor que su catálogo no trae se vacía a `0`
    // (`useCatalogFieldValue`) en vez de sustituirse por el id 1.
    sat_regimen_fiscal: z.coerce.number().int().positive("Selecciona un régimen fiscal"),
    sat_forma_pago: z.coerce.number().int().positive("Selecciona una forma de pago"),
    sat_metodo_pago: z.coerce.number().int().positive("Selecciona un método de pago"),
    moneda: z.coerce.number().int().positive("Selecciona una moneda"),
  })
  .superRefine((values, ctx) => {
    // Mismas reglas y textos que `ProveedorSerializer.validate`. Sin
    // "Internacional" no hay nada que exigir: al guardar se apaga lo demás.
    if (!values.es_internacional) return;
    if (!INTERNATIONAL_GOODS.some((good) => values[good])) {
      ctx.addIssue({
        code: "custom",
        path: ["es_internacional"],
        message: "Indica qué se le compra: telas, avíos o prendas.",
      });
    }
    if (values.pais === "") {
      ctx.addIssue({
        code: "custom",
        path: ["pais"],
        message: "Indica el país del proveedor internacional.",
      });
    }
  });

export type SupplierFormValues = z.infer<typeof SupplierFormSchema>;
