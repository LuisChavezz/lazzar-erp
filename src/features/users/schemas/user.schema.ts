import { z } from "zod";

// Los textos obligatorios se recortan antes del "requerido" (EC-1170): el backend
// guarda vacío uno de solo espacios. Se envía la salida del esquema, ya recortada.
// La contraseña NO se recorta: viaja tal como se escribió.
export const UserFormSchema = z.object({
  username: z.string().trim().min(1, "El nombre de usuario es requerido"),
  email: z.string().email("Email inválido"),
  password: z.string().min(6, "La contraseña debe tener al menos 6 caracteres"),
  first_name: z.string().trim().min(1, "El nombre es requerido"),
  last_name: z.string().trim().min(1, "El apellido es requerido"),
  sucursal_default: z.coerce.number().min(1, "La sucursal por defecto es requerida"),
  sucursales: z.array(z.coerce.number()).min(1, "Debe seleccionar al menos una sucursal"),
  roles: z.array(z.coerce.number()).min(1, "Debe seleccionar al menos un rol"),
});

export type UserFormValues = z.infer<typeof UserFormSchema>;
