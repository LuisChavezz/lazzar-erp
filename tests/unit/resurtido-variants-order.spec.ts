import { expect, test } from "@playwright/test";
import { sortResurtidoVariants } from "@/src/features/pre-orders/utils/resurtidoVariants";
import type { ResurtidoCatalogVariant } from "@/src/features/pre-orders/interfaces/pre-order.interface";

/** EC-1077: la cuadrícula de resurtido ordena por el catálogo de tallas y luego por color. */
const catalog = ["2XCH", "CH", "M", "G", "XG"].map((nombre, i) => ({ id: i + 1, nombre }));
const variant = (id: number, talla: string | null, color: string | null): ResurtidoCatalogVariant => ({
  id,
  sku: `SKU${id}`,
  nombre: `V${id}`,
  talla,
  color,
  tipo_linea: "fabricado",
});

test("tallas de chica a grande y, en la misma talla, por color", () => {
  const variantes = [
    variant(1, "XG", "NEGRO"),
    variant(2, "CH", "NEGRO"),
    variant(3, null, "BLANCO"),
    variant(4, "CH", "BLANCO"),
    variant(5, "2XCH", "NEGRO"),
  ];
  expect(sortResurtidoVariants(variantes, catalog).map((v) => v.id)).toEqual([5, 4, 2, 1, 3]);
  expect(variantes.map((v) => v.id)).toEqual([1, 2, 3, 4, 5]);
});

test("sin catálogo cargado ordena solo por color", () => {
  const variantes = [variant(1, "XG", "NEGRO"), variant(2, "CH", "BLANCO")];
  expect(sortResurtidoVariants(variantes, []).map((v) => v.id)).toEqual([2, 1]);
});
