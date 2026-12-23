import { z } from "zod";

const MIN_PASSWORD_LENGTH = 6;

// Los textos obligatorios se recortan antes del "requerido" (EC-1170): el backend
// guarda vacío uno de solo espacios. Se envía la salida del esquema, ya recortada.
// La contraseña NO se recorta: viaja tal como se escribió. Su mínimo sí se cuenta
// sin los espacios de las orillas, porque el backend los quita al guardar (EC-1171).
export const UserFormSchema = z.object({
  username: z.string().trim().min(1, "El nombre de usuario es requerido"),
  email: z.string().email("Email inválido"),
  password: z.string().refine((value) => value.trim().length >= MIN_PASSWORD_LENGTH, {
    message: `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres`,
  }),
  first_name: z.string().trim().min(1, "El nombre es requerido"),
  last_name: z.string().trim().min(1, "El apellido es requerido"),
  sucursal_default: z.coerce.number().min(1, "La sucursal por defecto es requerida"),
  sucursales: z.array(z.coerce.number()).min(1, "Debe seleccionar al menos una sucursal"),
  roles: z.array(z.coerce.number()).min(1, "Debe seleccionar al menos un rol"),
});

/** Edición sin cambio de contraseña: su salida no tiene la clave `password`. */
export const UserFormSchemaWithoutPassword = UserFormSchema.omit({ password: true });

export type UserFormValues = z.infer<typeof UserFormSchema>;

export type UserFormField = keyof UserFormValues;

/** Campos con su propio lugar para un error del backend; el resto va al toast. */
export const USER_FORM_FIELDS = Object.keys(UserFormSchema.shape) as UserFormField[];

/** Lo que envía la edición: `password` solo si se pidió cambiarla. */
export type UserUpdateValues = z.infer<typeof UserFormSchemaWithoutPassword> &
  Partial<Pick<UserFormValues, "password">>;
