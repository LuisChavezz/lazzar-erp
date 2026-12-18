/**
 * Campos comunes de una fila de `onboarding/pedidos/` (EC-1096): el selector
 * con búsqueda en servidor de los pedidos que ofrece el onboarding de Surtido
 * (`wms/pickings/`) y de OB, OR y OCM (`produccion/orden-*`). Contrato de los
 * `selector/`: `q`, `limit`/`offset` e `ids`, siempre `{count, next, previous, results}`.
 *
 * `cliente_nombre` es el nombre guardado en el PEDIDO y, solo si está vacío, el
 * del catálogo de clientes (nucleo-erp#1870). `folio` y los nombres pueden ser
 * `null`.
 */
export interface OnboardingPedidoSelectorRow {
  id: number;
  folio: string | null;
  cliente: number | null;
  cliente_nombre: string | null;
  sucursal: number | null;
  sucursal_nombre: string | null;
  /**
   * Si hoy se puede elegir (la regla del onboarding). Sin `ids` siempre es
   * `true`; con `ids` (lo ya elegido) puede ser `false`: cubierto, retenido,
   * sin programar o cancelado. Es lo ÚNICO que decide si se puede elegir: un
   * pedido retenido puede tener saldo y aun así no elegirse.
   */
  elegible: boolean;
}
