import type { PurchaseOrderDetalle } from "@/src/features/purchase-orders/interfaces/purchase-order.interface";
import { materialVariantKey } from "@/src/utils/materialVariant";
import type { PreOrderMaterial } from "../interfaces/pre-order.interface";

/** Cantidad en OC en borrador por material + color (`materialVariantKey`). */
export type DraftOcQty = Record<string, number>;

type DraftOcLine = Pick<PurchaseOrderDetalle, "producto_id" | "producto_variante_id" | "cantidad">;

/** Suma los renglones de las OC en borrador, cada uno en UN solo material + color. */
export const sumDraftOcQty = (
  ordenes: readonly { detalles?: readonly DraftOcLine[] | null }[],
): DraftOcQty => {
  const porMaterial: DraftOcQty = {};
  for (const linea of ordenes.flatMap((oc) => oc.detalles ?? [])) {
    if (!linea.producto_id) continue;
    const key = materialVariantKey(linea.producto_id, linea.producto_variante_id);
    porMaterial[key] = (porMaterial[key] ?? 0) + Number(linea.cantidad ?? 0);
  }
  return porMaterial;
};

/**
 * Lo ya capturado en borrador para un material de la pre-orden. Un material con
 * color solo cuenta los borradores de ESA variante, y uno sin color solo los que
 * no llevan variante: un borrador nunca se resta de dos filas.
 */
export const draftOcQtyOf = (
  porMaterial: DraftOcQty,
  material: Pick<PreOrderMaterial, "producto_id" | "producto_variante_id">,
): number => porMaterial[materialVariantKey(material.producto_id, material.producto_variante_id)] ?? 0;
