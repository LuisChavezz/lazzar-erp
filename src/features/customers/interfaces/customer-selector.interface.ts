import type { SelectorActivoParam } from "@/src/utils/catalogSelectorQuery";

/**
 * Fila de `GET /terceros/clientes/selector/` (EC-1141): lo que muestra un
 * selector de cliente, sin contacto, domicilio ni crédito. `razon_social` y
 * `rfc` son `""` cuando no hay; `clave` puede ser `null`. `activo` en `false`
 * es un cliente dado de baja (sale con `?ids=` o `?activo=false|todos`).
 */
export interface CustomerSelectorItem {
  id: number;
  nombre: string;
  razon_social: string;
  rfc: string;
  clave: string | null;
  activo: boolean;
}

/**
 * Parámetros del selector de clientes. Alcance: el del listado
 * (`clientes_visibles`), también con `ids`.
 */
export interface CustomerSelectorParams {
  /** Cada una de sus primeras 10 palabras, en nombre, razón social, RFC o clave. */
  q?: string;
  /** Sin él, solo activos. */
  activo?: SelectorActivoParam;
  /**
   * Resuelve estos ids (máx. 500), también dados de baja; el backend ignora
   * entonces `q` y `activo`, y sin `limit` los devuelve todos en una página.
   */
  ids?: readonly number[];
  limit?: number;
  offset?: number;
}
