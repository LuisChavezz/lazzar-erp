/**
 * Sesión de NextAuth para montar `SessionProvider` en pruebas: un usuario sin
 * rol de admin (`role: "user"`, así `hasPermission` no cortocircuita) con
 * exactamente los códigos de permiso dados. Vence lejos para que next-auth no
 * la dé por expirada.
 */
export const session = (permissions: string[]) => ({
  expires: "2099-01-01T00:00:00.000Z",
  user: { id: "1", role: "user", permissions },
});
