import type { QueryClient } from "@tanstack/react-query";

/**
 * Relee TODAS las variantes del listado de pagos tras un alta o una cancelación,
 * también un filtro que sigue en su PRIMERA carga: `invalidateQueries` sola no
 * la reinicia (espera a la que ya está en vuelo), y esa lectura pudo salir antes
 * del cambio. Cancelarla primero la deja sin datos, y la invalidación la vuelve
 * a pedir; si ya no está en pantalla, se pide al volver a ella. Una variante ya
 * cargada conserva sus filas mientras se relee.
 */
export const refreshPagoLists = async (queryClient: QueryClient) => {
  await queryClient.cancelQueries({ queryKey: ["pagos"] });
  await queryClient.invalidateQueries({ queryKey: ["pagos"] });
};
