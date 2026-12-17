import type {
  ResurtidoCatalogItem,
  ResurtidoCatalogVariant,
  ResurtidoSkuLookup,
} from "../interfaces/pre-order.interface";
import type { SkuListLine } from "./parseSkuList";
import { draftKey, isValidResurtidoQty, type ResurtidoDraftLine } from "./resurtidoDraft";

/** Tope de `catalogo-resurtido/?skus=`: lo que pase de aquí se descarta sin aviso. */
export const SKU_BATCH_SIZE = 200;

/** Parte la lista en tandas de `size`, en el mismo orden. */
export const chunkSkus = (skus: readonly string[], size = SKU_BATCH_SIZE): string[][] => {
  const batches: string[][] = [];
  for (let i = 0; i < skus.length; i += size) batches.push(skus.slice(i, i + size));
  return batches;
};

/**
 * Pide todas las tandas en paralelo y junta `results` y `no_encontrados`.
 * Si una falla, falla todo: no se agrega nada a medias.
 */
export const lookupSkusInBatches = async (
  skus: readonly string[],
  fetchBatch: (batch: string[]) => Promise<ResurtidoSkuLookup>,
): Promise<ResurtidoSkuLookup> => {
  const pages = await Promise.all(chunkSkus(skus).map((batch) => fetchBatch(batch)));
  return {
    count: pages.reduce((acc, p) => acc + p.count, 0),
    results: pages.flatMap((p) => p.results),
    no_encontrados: pages.flatMap((p) => p.no_encontrados ?? []),
  };
};

export interface PastedSkuResolution {
  /** Renglones para la pre-orden, en el orden del texto pegado. */
  incoming: ResurtidoDraftLine[];
  /** Lo fabricado (o repetido en el catálogo) con piezas no enteras: se queda en el cuadro. */
  sinEnteras: SkuListLine[];
  /**
   * SKUs que `?skus=` no encontró y con piezas no enteras: sin tipo conocido
   * se tratan como fabricado, así que se quedan en el cuadro.
   */
  noEncontradosSinEnteras: SkuListLine[];
  /** SKUs que no encontró `?skus=` y sí se agregaron (por `sku`). */
  noEncontrados: string[];
  /** SKUs de dos o más variantes, agregados por `sku` para que el backend lo diga. */
  repetidos: string[];
  /** Variantes sin BOM y que no son de compra (`tipo_linea` `null`): se quedan en el cuadro. */
  sinTipo: SkuListLine[];
}

/**
 * Convierte la lista pegada en renglones con lo que respondió `?skus=`:
 *
 * - SKU de una sola variante: va por `variante` con su `tipo_linea`. Lo
 *   fabricado va en piezas enteras; lo de compra admite hasta 4 decimales
 *   (`isValidResurtidoQty`). `tipo_linea` `null` no se puede resurtir.
 * - SKU que no aparece (incluye los de producto inactivo, que el alta también
 *   rechaza desde nucleo-erp#1725 con "Producto dado de baja.") o que
 *   corresponde a dos variantes: va por `sku`, como antes, y el backend lo
 *   valida al enviar (ahí dice si está repetido en el catálogo).
 *   Sin tipo conocido, se trata como fabricado: piezas enteras.
 */
export function resolvePastedSkus(
  lines: readonly SkuListLine[],
  lookup: Pick<ResurtidoSkuLookup, "results">,
): PastedSkuResolution {
  // Se compara el SKU exacto, como `?skus=` y el alta. `parseSkuList` lo pasa a
  // mayúsculas; hoy ninguna variante activa tiene minúsculas en su SKU (EC-1035).
  const bySku = new Map<string, { item: ResurtidoCatalogItem; variante: ResurtidoCatalogVariant }[]>();
  for (const item of lookup.results) {
    for (const variante of item.variantes) {
      bySku.set(variante.sku, [...(bySku.get(variante.sku) ?? []), { item, variante }]);
    }
  }

  const out: PastedSkuResolution = {
    incoming: [],
    sinEnteras: [],
    sinTipo: [],
    noEncontradosSinEnteras: [],
    noEncontrados: [],
    repetidos: [],
  };
  for (const line of lines) {
    const matches = bySku.get(line.sku) ?? [];
    const cantidad = String(line.cantidad);
    if (matches.length === 1) {
      const { item, variante } = matches[0];
      const tipo = variante.tipo_linea;
      if (tipo === null) {
        out.sinTipo.push(line);
        continue;
      }
      if (!isValidResurtidoQty(cantidad, tipo)) {
        out.sinEnteras.push(line);
        continue;
      }
      const ref = { variante: variante.id };
      out.incoming.push({
        key: draftKey(ref),
        ref,
        codigo: variante.sku,
        nombre: item.nombre,
        detalle: [variante.talla, variante.color].filter(Boolean).join(" · "),
        unidad: tipo === "fabricado" ? "pz" : (item.unidad ?? "pz"),
        tipo,
        cantidad,
      });
      continue;
    }
    if (!isValidResurtidoQty(cantidad, "fabricado")) {
      (matches.length === 0 ? out.noEncontradosSinEnteras : out.sinEnteras).push(line);
      continue;
    }
    (matches.length === 0 ? out.noEncontrados : out.repetidos).push(line.sku);
    const ref = { sku: line.sku };
    out.incoming.push({
      key: draftKey(ref),
      ref,
      codigo: line.sku,
      nombre: "",
      detalle: "",
      unidad: "pz",
      tipo: "fabricado",
      cantidad,
    });
  }
  return out;
}
