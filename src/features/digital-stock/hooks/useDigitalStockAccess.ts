"use client";

import { useRouteAccess } from "@/src/hooks/useRouteAccess";

/** Rutas de la pantalla de stock digital (EC-977): sus reglas son la puerta. */
export const DIGITAL_STOCK_ROUTES = ["/sales/digital-stock", "/operations/digital-stock"] as const;

/**
 * ¿Puede el usuario ver stock digital fuera de su pantalla (EC-978)? Lo mismo
 * que el proxy deja abrir en alguna de las dos rutas de EC-977, que son los
 * códigos del backend (`CODIGOS_STOCK_DIGITAL`; admin pasa): sin acceso, el
 * endpoint responde 403. `false` mientras la sesión carga, así que no se pide
 * nada ni se pinta la columna hasta saber que sí.
 */
export const useDigitalStockAccess = (): boolean => {
  const { canOpen } = useRouteAccess();
  return DIGITAL_STOCK_ROUTES.some((route) => canOpen(route));
};
