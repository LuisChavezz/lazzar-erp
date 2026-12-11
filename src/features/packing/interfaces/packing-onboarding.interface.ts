/**
 * Contratos del alta de packing (EC-987):
 *
 *  - `GET /wms/pickings/selector/` → los surtidos candidatos a empacar
 *    (`PackingOnboardingPicking`), con búsqueda en el servidor y paginados. Es
 *    el Paso 1.
 *  - `GET /wms/packings/onboarding/?picking={id}&vista=detalle` → SOLO
 *    `picking` (el elegido, con el shape del candidato MÁS `cliente`) y
 *    `packing_detalle`: una fila POR LÍNEA de picking con lo pendiente real por
 *    empacar. Este pendiente puede cambiar entre que se carga el formulario y
 *    se envía (otro operador puede empacar la misma línea antes), así que no
 *    debe cachearse por mucho (ver `usePackingOnboarding`).
 *
 * A diferencia de picking, aquí NO hay `operadores` ni `almacenes` en la
 * respuesta: ambos —y `empresa`/`sucursal`/`pedido`— se heredan del `picking`
 * elegido en el backend; el cliente nunca los selecciona ni los envía.
 *
 * Todas las cantidades viajan como STRING decimal. Los nombres de campo se
 * conservan en español tal cual el API.
 */

/**
 * Picking candidato a empacar: la fila de `pickings/selector/` (la misma
 * `fila_candidato` que usaba el onboarding).
 */
export interface PackingOnboardingPicking {
  id: number;
  folio: string;
  pedido: number;
  pedido_folio: string | null;
  cliente_nombre: string | null;
  sucursal: number;
  sucursal_nombre: string | null;
  operador: number;
  operador_nombre: string;
  /** Almacén del picking (`picking.almacen`), no necesariamente donde están hoy las prendas. */
  almacen: number;
  almacen_nombre: string | null;
  /**
   * Dónde están hoy las prendas (#1287): el origen o, si su TR lo movió, el
   * destino. En el selector siempre es EMBARQUE: solo se ofrecen pickings que
   * ya están ahí (nucleo-erp#1842).
   */
  almacen_actual?: number | null;
  almacen_actual_nombre?: string | null;
  estado: string;
}

/**
 * El picking elegido (`?picking={id}`) — mismo shape que el catálogo MÁS
 * `cliente` (id), que el catálogo por sí solo no incluye.
 */
export interface PackingOnboardingPickingDetail extends PackingOnboardingPicking {
  cliente: number | null;
}

/**
 * Línea candidata a empacar del picking elegido (una por cada línea de
 * picking no cancelada, tenga o no pendiente). `cantidad_pendiente_empacar =
 * cantidad_asignada - Σ cantidad_empacada` de TODOS los packings previos no
 * cancelados de ese picking — el techo es lo YA ASIGNADO por el picking, NO
 * lo solicitado originalmente ni lo surtido. El backend devuelve TODAS las
 * líneas (incluidas las que ya no tienen pendiente), que la UI muestra
 * deshabilitadas en lugar de ocultarlas — mismo criterio que
 * `PickingOnboardingTalla`.
 *
 * Empacar CONFIRMA el surtido (EC-574): no hay un paso aparte para confirmarlo.
 * El backend valida `cantidad_empacada` contra lo asignado menos lo ya
 * empacado y, en la misma transacción, recalcula `cantidad_surtida` como lo
 * empacado en packings vivos (y con ello el estado de la línea y del picking).
 * Por eso `cantidad_surtida` es lo ya empacado de la línea, no un tope: una
 * línea con surtida 0 se puede empacar hasta lo asignado.
 */
export interface PackingOnboardingLine {
  picking_detalle: number;
  pedido_detalle: number | null;
  pedido_detalle_talla: number | null;
  producto: number | null;
  producto_nombre: string | null;
  producto_variante: number | null;
  producto_variante_nombre: string | null;
  /**
   * Códigos para identificar la prenda al empacar. Opcionales: hoy el
   * onboarding solo manda `sku_muestra`; el SKU de la variante, el código del
   * producto y el código Proscai se pintan en cuanto el backend los mande.
   */
  sku_muestra?: string | null;
  producto_variante_sku?: string | null;
  producto_codigo?: string | null;
  producto_cod_proscai?: string | null;
  talla: number | null;
  talla_nombre: string | null;
  color: number | null;
  color_nombre: string | null;
  ubicacion: number | null;
  ubicacion_nombre: string | null;
  cantidad_solicitada: string;
  cantidad_asignada: string;
  cantidad_surtida: string;
  cantidad_ya_empacada: string;
  cantidad_pendiente_empacar: string;
  estado: string;
}

/** Respuesta del onboarding con `?picking={id}&vista=detalle` (sin `pickings`). */
export interface PackingOnboardingData {
  picking: PackingOnboardingPickingDetail | null;
  packing_detalle: PackingOnboardingLine[];
}
