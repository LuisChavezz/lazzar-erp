import { safeParseAmount } from "@/src/utils/formatCurrency";
import type {
  InventoryPipelineOrdenApi,
  InventoryPipelineOrder,
  InventoryPipelineResultadoApi,
  InventoryPipelineRow,
  InventoryPipelineSize,
} from "../interfaces/inventory-pipeline.interface";

/** Decimales con que el backend serializa las cantidades de inventario. */
const QTY_SCALE = 10_000;

/**
 * Lo pendiente de compra que no tiene talla (renglones de OC sin variante): el
 * total menos lo desglosado. Se redondea a los 4 decimales del contrato para
 * que el error de coma flotante de la resta no deje un residuo fantasma, y
 * nunca es negativo.
 */
const comprasSinTalla = (total: number, porTalla: number): number =>
  Math.max(0, Math.round((total - porTalla) * QTY_SCALE) / QTY_SCALE);

const mapOrder = (orden: InventoryPipelineOrdenApi): InventoryPipelineOrder => ({
  folio: orden.folio?.trim() ? orden.folio : null,
  estatus: orden.estatus_display,
  fechaEntregaEstimada: orden.fecha_entrega_estimada || null,
  comentarios: orden.comentarios?.trim() ? orden.comentarios : null,
});

/**
 * API → modelo de vista. Los totales se parsean a número para que las columnas
 * numéricas ordenen por valor (no como texto); el formato se aplica al pintar
 * con `formatExactQuantityValue`.
 */
export const mapInventoryPipelineRow = (
  item: InventoryPipelineResultadoApi,
): InventoryPipelineRow => {
  // Unión de las llaves de los cuatro mapas: los tres de existencia y OP
  // coinciden, pero `compras_por_talla` trae las suyas (una talla que solo se
  // está comprando). La ausente en un mapa cuenta como 0 en él. Queda en el
  // orden de llegada: el de talla lo pone la vista con el catálogo de tallas
  // (`InventoryPipelineDetailDialog`), sin escala propia en el front.
  const tallaNames = Array.from(
    new Set([
      ...Object.keys(item.disponible_por_talla ?? {}),
      ...Object.keys(item.produccion_por_talla ?? {}),
      ...Object.keys(item.total_por_talla ?? {}),
      ...Object.keys(item.compras_por_talla ?? {}),
    ]),
  );

  // Sin el campo (un backend anterior a su desglose) no hay compras por talla
  // que mostrar, y tampoco residuo: sería afirmar que nada tiene talla.
  const comprasPorTallaDisponible = item.compras_por_talla != null;

  const tallas: InventoryPipelineSize[] = tallaNames.map((talla) => ({
    talla,
    disponible: safeParseAmount(item.disponible_por_talla?.[talla]),
    enOp: safeParseAmount(item.produccion_por_talla?.[talla]),
    // El del backend tal cual: disponible + OP, sin compras.
    total: safeParseAmount(item.total_por_talla?.[talla]),
    compras: comprasPorTallaDisponible ? safeParseAmount(item.compras_por_talla?.[talla]) : null,
  }));

  const comprasPendientes = safeParseAmount(item.compras_pendiente_cantidad);
  const comprasPorTalla = tallas.reduce((sum, t) => sum + (t.compras ?? 0), 0);

  const disponible = safeParseAmount(item.disponible_total);
  const enOp = safeParseAmount(item.produccion_total);
  const ordenesProduccion = (item.ordenes_produccion ?? []).map(mapOrder);
  const ordenesCompra = (item.ordenes_compra ?? []).map(mapOrder);

  return {
    productoId: item.producto_id,
    codigo: item.codigo ?? "",
    codProscai: item.cod_proscai ?? "",
    descripcion: item.descripcion ?? "",
    disponible,
    enOp,
    total: disponible + enOp,
    comprasPendientes,
    comprasPorTallaDisponible,
    comprasSinTalla: comprasPorTallaDisponible
      ? comprasSinTalla(comprasPendientes, comprasPorTalla)
      : 0,
    tallas,
    ordenesProduccion,
    ordenesCompra,
    opCount: ordenesProduccion.length,
    ocCount: ordenesCompra.length,
  };
};

export const mapInventoryPipelineRows = (
  items: InventoryPipelineResultadoApi[],
): InventoryPipelineRow[] => items.map(mapInventoryPipelineRow);
