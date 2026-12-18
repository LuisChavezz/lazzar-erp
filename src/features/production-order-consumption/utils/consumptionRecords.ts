import type {
  ProductionOrderConsumo,
  ProductionOrderConsumoResumen,
} from "@/src/features/production-orders/interfaces/production-order.interface";
import { materialVariantKey } from "@/src/utils/materialVariant";
import type { ConsumptionChange } from "../interfaces/production-order-consumption.interface";
import { parseQuantity } from "./consumptionQuantity";

/** Rótulo de un producto cuyo nombre el backend mandó en `null`. */
export const productFallbackName = (producto: number): string => `Producto #${producto}`;

/** Nombre de un material del resumen de consumos, con el rótulo de respaldo. */
export const consumptionProductName = (
  row: Pick<ProductionOrderConsumoResumen, "producto" | "producto_nombre">,
): string => row.producto_nombre?.trim() || productFallbackName(row.producto);

/** Nombre de un cambio del recálculo, buscado por producto Y color en lo que se envió. */
export const consumptionChangeName = (
  rows: readonly ProductionOrderConsumoResumen[],
  cambio: Pick<ConsumptionChange, "producto_id" | "producto_variante_id">,
): string => {
  const key = materialVariantKey(cambio.producto_id, cambio.producto_variante_id);
  const row = rows.find(
    (candidate) => materialVariantKey(candidate.producto, candidate.producto_variante) === key,
  );
  return row ? consumptionProductName(row) : productFallbackName(cambio.producto_id);
};

/** Registro de consumo para el historial, rotulado como original o ajuste. */
export interface LabeledConsumptionRecord {
  record: ProductionOrderConsumo;
  /** Es el consumo inicial de la OP; los demás registros son ajustes. */
  isOriginal: boolean;
}

/**
 * Registros en bruto del más antiguo al más reciente, rotulados para el
 * historial. El "Original" es el consumo inicial con la MISMA regla con que el
 * backend arma `consumos_resumen` (EC-880): el primer registro de la OP que
 * tiene renglones. Un registro vacío anterior (un alta de encabezado sin
 * renglones) no lo es: si lo fuera, el historial contradiría al resumen.
 */
export const labelConsumptionRecords = (
  consumos: readonly ProductionOrderConsumo[],
): LabeledConsumptionRecord[] => {
  const sorted = [...consumos].sort((a, b) => a.consumo_produccion_id - b.consumo_produccion_id);
  const original = sorted.find((record) => record.detalles.length > 0);
  return sorted.map((record) => ({ record, isOriginal: record === original }));
};

/** ¿El renglón tiene consumo planeado? Uno que no se puede interpretar cuenta como que no. */
export const hasPlannedConsumption = (row: Pick<ProductionOrderConsumoResumen, "planeado">): boolean => {
  const planeado = parseQuantity(row.planeado);
  return planeado !== null && planeado !== BigInt(0);
};

/** Un material de "Recalcular consumos": el producto, con un renglón por color. */
export interface RecalculationMaterial {
  producto: number;
  /** Sus colores (y su renglón sin color), en el orden del backend. */
  rows: ProductionOrderConsumoResumen[];
  /** Los de planeado 0: con uno solo, el backend rechaza el producto completo. */
  unplanned: ProductionOrderConsumoResumen[];
}

/**
 * Materiales que "Recalcular consumos" ofrece, uno por producto: el cuerpo del
 * `POST` solo lleva ids de producto y el backend recalcula todos sus colores.
 *
 * Solo se puede recalcular lo que tiene consumo PLANEADO. Es la regla del backend (`RecalculoConsumoTelaService.recalcular`,
 * EC-880): un material con planeado 0 —uno que no estaba en el consumo inicial
 * y solo entró por un ajuste— se rechaza con 400 `productos`, porque su
 * objetivo sería 0 y devolvería al inventario todo lo consumido. El planeado
 * sale del mismo `consumos_resumen` que usa el backend; uno que no se puede
 * interpretar cuenta como 0.
 *
 * Un producto sin colores y sin planeado no se ofrece. Uno CON colores sí, pero
 * bloqueado (`unplanned`): su otro color sí tiene planeado y el usuario lo
 * buscaría, así que ve por qué no puede (EC-1151).
 */
export const recalculationMaterials = (
  resumen: readonly ProductionOrderConsumoResumen[],
): RecalculationMaterial[] => {
  const byProduct = new Map<number, ProductionOrderConsumoResumen[]>();
  for (const row of resumen) {
    byProduct.set(row.producto, [...(byProduct.get(row.producto) ?? []), row]);
  }
  return [...byProduct].flatMap(([producto, rows]) => {
    const unplanned = rows.filter((row) => !hasPlannedConsumption(row));
    const hasColors = rows.some((row) => row.producto_variante != null);
    return unplanned.length > 0 && !hasColors ? [] : [{ producto, rows, unplanned }];
  });
};

/** Por qué un material no se puede marcar; `undefined` si se puede. */
export const recalculationBlockedReason = ({ unplanned }: RecalculationMaterial): string | undefined =>
  unplanned.length === 0
    ? undefined
    : `No se puede recalcular: sin consumo planeado en ${unplanned.map(consumptionProductName).join(", ")}.`;
