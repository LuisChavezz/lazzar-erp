import type { PedidoSearchParams } from "../services/actions";

/**
 * Prefijo de TODAS las consultas de `GET /ventas/pedidos/`: las búsquedas de
 * los selectores (`pedidoSearchQueryKey`), las listas paginadas y sus
 * catálogos, incluidos los pedidos programados por parcialidad
 * (`SCHEDULED_PARCIALIDADES_QUERY_KEY`). Las
 * mutaciones que cambian pedidos invalidan ESTE prefijo, nunca una llave
 * concreta, para refrescar todas las variantes a la vez.
 */
export const ORDERS_QUERY_KEY = ["orders"] as const;

/**
 * Prefijo de "Pedidos programados" (`parcialidades/`, EC-1048): la tabla en
 * modo servidor vive en `[...prefijo, "list", params]` y sus catálogos en
 * `scheduledParcialidadesOptionsQueryKey`. Bajo `["orders"]`: programar,
 * cancelar o editar un pedido (que invalidan `ORDERS_QUERY_KEY`) la refrescan.
 */
export const SCHEDULED_PARCIALIDADES_QUERY_KEY = [...ORDERS_QUERY_KEY, "parcialidades"] as const;

/**
 * Catálogos de los filtros de encabezado de "Pedidos programados"
 * (`parcialidades/opciones/`). Bajo el prefijo de la tabla: un pedido recién
 * programado puede traer un cliente, destino o mes que antes no estaba.
 */
export const scheduledParcialidadesOptionsQueryKey = [
  ...SCHEDULED_PARCIALIDADES_QUERY_KEY,
  "opciones",
] as const;

/**
 * Prefijo de la tabla de "Mis pedidos" en modo servidor. Va aparte del de Mesa
 * de Control y Compras (que comparten `ORDERS_QUERY_KEY`) porque su
 * `?mis_pedidos=true` lo añade la acción y no viaja en los parámetros de la
 * tabla: con el mismo prefijo, las dos listas compartirían llave. Sigue bajo
 * `["orders"]`, así que las mutaciones de pedidos la refrescan.
 */
export const MIS_PEDIDOS_TABLE_QUERY_KEY = [...ORDERS_QUERY_KEY, "mis-pedidos"] as const;

/**
 * Llave de los indicadores de Mesa de Control (`kpis-mesa/`) con los filtros de
 * la tabla: bajo el prefijo, así que cancelar, editar o programar un pedido los
 * refresca junto con la lista.
 */
export const pedidoKpisMesaQueryKey = (params: Record<string, string>) =>
  [...ORDERS_QUERY_KEY, "kpis-mesa", params] as const;

/**
 * Llave de los catálogos de los filtros de encabezado (`opciones/`), con o sin
 * `mis_pedidos`. Bajo el prefijo: un pedido nuevo o editado puede traer un
 * cliente, vendedor o mes que antes no estaba.
 */
export const pedidoFilterOptionsQueryKey = (misPedidos: boolean) =>
  [...ORDERS_QUERY_KEY, "opciones", { mis_pedidos: misPedidos }] as const;

/**
 * Llave de `puede_ver_importes` de Compras › Pedidos (`usePedidoAmountsVisibility`).
 * No depende de los filtros de la tabla y va FUERA del prefijo `["orders"]`:
 * es una regla por usuario que no cambia con las mutaciones de pedidos, así
 * que invalidar `["orders"]` no debe volver a pedirla. Lleva el id del usuario
 * de la sesión: si en la misma pestaña entra otro usuario sin recargar la
 * página (la sesión se cerró en otra pestaña y el login navega con
 * `router.push`), la caché sobrevive y no debe reutilizar la bandera del
 * anterior.
 */
export const pedidoAmountsVisibilityQueryKey = (userId: string) =>
  ["pedido-amounts-visibility", userId] as const;

/**
 * Caché de `usePedidoAmountsVisibility`: `staleTime` infinito porque el
 * permiso no cambia durante la sesión (una respuesta no se vuelve a pedir). Un
 * FALLO no se queda: sin datos, la consulta se vuelve a pedir al montar la
 * pantalla otra vez (`retryOnMount`, por defecto `true`), como lo fija
 * `tests/unit/pedido-amounts-visibility-cache.spec.ts`.
 */
export const PEDIDO_AMOUNTS_VISIBILITY_CACHE_OPTIONS = { staleTime: Infinity } as const;

/**
 * Llave de una búsqueda de pedidos de un selector: bajo el prefijo (la
 * refrescan las mutaciones de pedidos) y bajo `"search"`, aparte de las listas,
 * porque trae solo una página.
 */
export const pedidoSearchQueryKey = (params: PedidoSearchParams) =>
  [...ORDERS_QUERY_KEY, "search", params] as const;
