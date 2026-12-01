import type { QueryClient, QueryKey } from "@tanstack/react-query";

/** Una lectura que debe responder bien: su llave en caché y su petición. */
export interface RequiredRead {
  queryKey: QueryKey;
  read: () => Promise<unknown>;
}

/**
 * Lee del servidor TODAS las `reads` y las guarda en caché; rechaza si alguna
 * falla, ya que terminaron todas.
 *
 * Para cuando hace falta SABER que los datos son nuevos, p. ej. antes de repetir
 * un alta que se quedó sin respuesta. `invalidateQueries` no sirve: ignora los
 * errores y, sin conexión, deja la consulta en pausa y termina enseguida. Por eso
 * la petición va directa, como en `fetchFresh`. Antes de guardar cancela lo que
 * esté en vuelo para esa llave: pudo salir antes y pisaría el dato nuevo.
 */
export const rereadQueries = async (queryClient: QueryClient, reads: readonly RequiredRead[]) => {
  const results = await Promise.allSettled(
    reads.map(async ({ queryKey, read }) => {
      const data = await read();
      await queryClient.cancelQueries({ queryKey, exact: true });
      queryClient.setQueryData(queryKey, data);
    }),
  );
  const failed = results.find((result) => result.status === "rejected");
  if (failed) throw failed.reason;
};
