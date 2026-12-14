/** Datos del usuario autenticado que hacen falta para nombrar al operador. */
export interface AssignedOperatorSessionUser {
  name?: string | null;
  email?: string | null;
}

/**
 * Nombre del operador que quedará asignado a una orden de bordado, reflejante
 * o corte de manga.
 *
 * SIEMPRE es el usuario autenticado: los tres services hacen
 * `usuario_asignado=user` ignorando el body (`usuario_asignado` es de solo
 * lectura en sus serializers). Esta función NO elige operador —no hay nada que
 * elegir—, solo resuelve cómo NOMBRARLO en la UI.
 *
 * Sale de la sesión: su nombre y, si no hay, su correo (EC-1095). Antes se
 * buscaba en el catálogo `operadores` del onboarding, que el alta ya no pide:
 * `?vista=catalogos` no lo trae. El nombre de la sesión es el que armó
 * `authorize()` al iniciar sesión (nombre y apellido, o el `username` sin
 * ellos); el del catálogo era `get_full_name()` o el correo.
 */
export function resolveAssignedOperator(
  sessionUser: AssignedOperatorSessionUser | null | undefined,
): string {
  return sessionUser?.name?.trim() || sessionUser?.email?.trim() || "Usuario actual";
}
