import { expect, test } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PackingDetailContent } from "@/src/features/packing/components/PackingDetailDialog";
import type { Packing } from "@/src/features/packing/interfaces/packing.interface";
import { toReactElement } from "./support/pwJsx";

/**
 * EC-1146: el detalle del embarque muestra el almacén donde se empacó en sus
 * datos, siempre visible, y conserva el almacén del surtido en "Surtido de origen".
 */

const packing = (almacen: Pick<Packing, "almacen_empaque" | "almacen_empaque_nombre">): Packing =>
  ({
    id: 25,
    folio: "PACK-000017",
    estado: "PENDIENTE",
    numero_cajas: 1,
    peso_total: "2.000",
    volumen_total: "0.000000",
    observaciones: null,
    fecha_inicio: null,
    fecha_fin: null,
    pedido_folio: "P-00104-2026",
    picking_folio: "PICK-000033",
    picking_estado: "Parcial",
    picking_almacen: 1,
    picking_almacen_nombre: "PRODUCTO TERMINADO",
    operador_nombre: "Operador de prueba",
    packing_detalle: [],
    ...almacen,
  }) as unknown as Packing;

/** Textos visibles del detalle, en orden. */
const textsOf = (value: Packing): string[] =>
  renderToStaticMarkup(toReactElement(createElement(PackingDetailContent, { packing: value })))
    .split(/<[^>]+>/)
    .map((text) => text.trim())
    .filter(Boolean);

for (const { caso, almacen, esperado } of [
  { caso: "con valor", almacen: { almacen_empaque: 28, almacen_empaque_nombre: "EMBARQUE" }, esperado: "EMBARQUE" },
  { caso: "nulo", almacen: { almacen_empaque: null, almacen_empaque_nombre: null }, esperado: "—" },
]) {
  test(`almacén de empaque ${caso}: va tras el peso total y no cambia el surtido de origen`, () => {
    const texts = textsOf(packing(almacen));
    const start = texts.indexOf("Peso Total");
    expect(texts.slice(start, start + 5)).toEqual([
      "Peso Total", "2 kg", "Almacén de empaque", esperado, "Surtido de origen",
    ]);
    expect(texts).toContain("Parcial · PRODUCTO TERMINADO");
  });
}
