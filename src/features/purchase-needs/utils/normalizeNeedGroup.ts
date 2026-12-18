import type { PurchaseNeed } from "@/src/features/pre-orders/interfaces/pre-order.interface";
import { formatCurrency } from "@/src/utils/formatCurrency";

/**
 * Una fila de `/compras/necesidades/agrupadas/` (material + sucursal, solo
 * pendientes, de la fecha más urgente a la menos urgente), con nombres de
 * campo del lado del front. `proveedor_habitual` y `ultimo_costo` llegan en
 * `null` si el material nunca se ha comprado.
 */
export interface PurchaseNeedGroup {
  /**
   * Llave estable de la fila: material + variante + sucursal. El backend agrupa
   * también por variante (SKU de resurtido o color del material), así que dos variantes del mismo
   * material en la misma sucursal son filas distintas.
   */
  key: string;
  materialId: number;
  /**
   * SKU de la variante de la fila; `null` sin variante o si es el mismo `codigo`
   * (materia prima con color: se vería dos veces).
   */
  sku: string | null;
  sucursal: number | null;
  codigo: string | null;
  nombre: string;
  unidad: string | null;
  total: number;
  pedidos: number;
  fechaMasUrgente: string | null;
  existencia: number | null;
  enTransito: number | null;
  proveedorHabitualId: number | null;
  proveedorHabitualNombre: string | null;
  /**
   * `null`: el material nunca se ha comprado. `undefined`: la respuesta no trae
   * la llave (el backend la quitará a quien no ve importes de compras, EC-1087).
   */
  ultimoCosto: number | null | undefined;
  /**
   * Código ISO de la moneda de la OC de la que sale `ultimoCosto` (EC-1093): el
   * costo llega en esa moneda, sin convertir. `null` sin costo o si no se conoce.
   */
  ultimoCostoMoneda: string | null;
  necesidades: PurchaseNeed[];
}

export interface RawNeedGroup {
  material: number;
  /** SKU de resurtido o color de la materia prima del BOM; `null` sin variante. */
  variante?: number | null;
  sku?: string | null;
  material_nombre: string | null;
  material_codigo: string | null;
  unidad: string | null;
  sucursal: number | null;
  total_requerido: number;
  pedidos: number;
  fecha_mas_urgente: string | null;
  existencia: number | null;
  en_transito: number | null;
  proveedor_habitual: { id: number; nombre: string } | null;
  ultimo_costo?: number | null;
  ultimo_costo_moneda?: string | null;
  necesidades: PurchaseNeed[];
}

/**
 * ¿Se muestra "Último costo"? Solo con permiso de importes de compras
 * (`usePurchaseAmountsVisibility`) y si la respuesta trae la llave; un `null`
 * (nunca comprado) sí se muestra, como "—" (EC-1087).
 */
export const showsUltimoCosto = (canSeeAmounts: boolean, group: Pick<PurchaseNeedGroup, "ultimoCosto">): boolean =>
  canSeeAmounts && group.ultimoCosto !== undefined;

/**
 * "Último costo" en la moneda de la OC de la que sale (`ultimoCostoMoneda`),
 * nunca en pesos por defecto: con una OC en USD el monto es en dólares
 * (EC-1088). Sin costo, "—" como el resto de los importes que faltan; un costo
 * sin moneda conocida se pinta sin símbolo (`formatCurrency` con `null`).
 */
export const formatUltimoCosto = (
  group: Pick<PurchaseNeedGroup, "ultimoCosto" | "ultimoCostoMoneda">,
): string =>
  group.ultimoCosto == null ? "—" : formatCurrency(group.ultimoCosto, group.ultimoCostoMoneda);

export function normalizeNeedGroup(raw: RawNeedGroup): PurchaseNeedGroup {
  const sku = raw.variante ? raw.sku?.trim() || null : null;
  return {
    key: `${raw.material}-${raw.variante ?? 0}-${raw.sucursal ?? 0}`,
    materialId: raw.material,
    sku: sku === raw.material_codigo?.trim() ? null : sku,
    sucursal: raw.sucursal,
    codigo: raw.material_codigo,
    nombre: raw.material_nombre || "Material sin nombre",
    unidad: raw.unidad,
    total: raw.total_requerido,
    pedidos: raw.pedidos,
    fechaMasUrgente: raw.fecha_mas_urgente,
    existencia: raw.existencia,
    enTransito: raw.en_transito,
    proveedorHabitualId: raw.proveedor_habitual?.id ?? null,
    proveedorHabitualNombre: raw.proveedor_habitual?.nombre ?? null,
    ultimoCosto: raw.ultimo_costo,
    ultimoCostoMoneda: raw.ultimo_costo_moneda?.trim() || null,
    // En `agrupadas/` todas son pendientes y llegan sin `estatus`.
    necesidades: raw.necesidades.map((n) => ({ ...n, estatus: n.estatus ?? "pendiente" })),
  };
}
