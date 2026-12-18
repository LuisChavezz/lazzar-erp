import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";

/**
 * Una fila de "Pedidos programados" (`GET /ventas/pedidos/parcialidades/`,
 * nucleo-erp#1751, EC-1048): UNA parcialidad, es decir un elemento de
 * `programacion_conf.programaciones` de un pedido AUTORIZADA o EN PROCESO. Los
 * campos del pedido se repiten en cada parcialidad del mismo folio. Nombres
 * tal cual los manda el backend.
 */
export interface ScheduledParcialidad {
  /** `"<pedido_id>-<indice>"`: identidad estable de la fila. */
  id: string;
  pedido_id: number;
  /** Posición desde 0 entre las parcialidades del pedido. */
  indice: number;
  total_parcialidades: number;
  destino: string | null;
  /** Piezas; `null` si el dato guardado no es numérico. */
  cantidad: number | null;
  /** `""` si la parcialidad no trae comentario. */
  comentarios: string;
  fecha: string | null;
  usuario_nombre: string | null;
  /**
   * Último guardado de la programación del PEDIDO (la `fecha` más reciente de
   * sus parcialidades) y quién lo hizo: dato del pedido, se repite en sus filas.
   */
  ultima_programacion: string | null;
  ultima_programacion_usuario: string | null;
  folio: string | null;
  oc: string | null;
  estatus: number;
  estatus_display: string;
  cliente_id: number | null;
  /** Snapshot del pedido (como el listado de pedidos), no el cliente vivo. */
  cliente_razon_social: string | null;
  /** Nombre congelado en el pedido: lo que se pinta si no hay razón social. */
  cliente_nombre: string | null;
  clasificacion: string | null;
  clasificacion_display: string | null;
  fecha_entrega_min: string | null;
  fecha_entrega_max: string | null;
  created_at: string | null;
  fecha_confirmacion: string | null;
  /**
   * Subtotal sin IVA del pedido COMPLETO (Decimal como string). El backend lo
   * quita de la fila a quien no ve importes (EC-784).
   */
  subtotal?: string;
  moneda: number;
  /** Código ISO de `moneda` (EC-1149); viene aunque no se vean importes. */
  moneda_codigo: string | null;
}

/** Sobre paginado del endpoint: `count` (parcialidades) y `total_pedidos` del conjunto filtrado. */
export interface ScheduledParcialidadesPage extends PaginatedListResponse<ScheduledParcialidad> {
  total_pedidos: number;
}

export interface ScheduledFilterOption<T extends string | number = string> {
  value: T;
  label: string;
}

/**
 * Catálogos de los filtros de encabezado (`parcialidades/opciones/`): todo el
 * conjunto visible, sin reaccionar a los filtros. `mes_entrega` y
 * `mes_programacion` pueden traer `"sin_fecha"`.
 */
export interface ScheduledParcialidadesFilterOptions {
  cliente: ScheduledFilterOption<number>[];
  clasificacion: ScheduledFilterOption[];
  mes: ScheduledFilterOption[];
  mes_entrega: ScheduledFilterOption[];
  mes_programacion: ScheduledFilterOption[];
  destino: ScheduledFilterOption[];
  /** `value` = id de la moneda (`?moneda=`); `label` = código, o «COD (Nombre)» si se repite. */
  moneda: ScheduledFilterOption<number>[];
  puede_ver_importes: boolean;
}
