import { expect, test } from "@playwright/test";
import type { Cobro } from "@/src/features/collections/interfaces/collection.interface";
import { buildCobroPayloadFromCobro } from "@/src/features/collections/services/actions";
import { cobroToFormValues, sameCobroApplyTerms } from "@/src/features/collections/utils/cobroDraft";
import {
  getClienteLabel,
  getCobroFacturas,
  getCobroFacturasText,
} from "@/src/features/collections/utils/cobroLabels";
import { toCobroRow } from "@/src/features/collections/utils/collection.utils";
import { cobroLinea as linea, cobroRow } from "./support/cobroFixture";

/** EC-1005: el rótulo y el orden de las facturas de un cobro. */

const text = (cobro_detalles: Cobro["cobro_detalles"]) => getCobroFacturasText({ cobro_detalles });

const desordenadas = () => [
  linea({ id: 30, cxc: 3, factura_id: 103, factura_folio: "C" }),
  linea({ id: 10, cxc: 1, factura_id: 101, factura_folio: "A" }),
  linea({ id: 20, cxc: 2, factura_id: 102, factura_folio: "B" }),
];

test("la primera es la de la línea con menor id, llegue en el orden que llegue", () => {
  const lineas = desordenadas();
  expect(text(lineas)).toBe("A, B, C");
  expect(getCobroFacturas({ cobro_detalles: lineas })[0]).toEqual({ cxc: 1, label: "A", facturaId: 101 });
  // No reordena el arreglo de la caché.
  expect(lineas.map((item) => item.id)).toEqual([30, 10, 20]);
});

test("cuenta CxC distintas: una repetida no suma, y dos folios iguales no se juntan", () => {
  expect(
    text([linea({ id: 1, cxc: 1 }), linea({ id: 2, cxc: 1 }), linea({ id: 3, cxc: 2 })]),
  ).toBe("F-00072, F-00072");
});

test("sin folio (null, vacío, espacios o ausente) va `CxC #N`, sin enlace", () => {
  for (const factura_folio of [null, "", "  ", undefined]) {
    expect(getCobroFacturas({ cobro_detalles: [linea({ cxc: 44, factura_folio })] })).toEqual([
      { cxc: 44, label: "CxC #44", facturaId: null },
    ]);
  }
});

test("con folio pero sin el id de la factura, queda el folio sin enlace", () => {
  expect(getCobroFacturas({ cobro_detalles: [linea({ factura_id: undefined })] })).toEqual([
    { cxc: 28, label: "F-00072", facturaId: null },
  ]);
});

test("un cobro sin líneas no tiene facturas", () => {
  expect(getCobroFacturas({ cobro_detalles: [] })).toEqual([]);
  expect(text([])).toBe("");
});

test("editar y aplicar un borrador reenvían las líneas en ese orden: el backend las vuelve a crear", () => {
  const cobro = cobroRow({ estatus: "Borrador", cobro_detalles: desordenadas() });
  expect(buildCobroPayloadFromCobro(cobro, "Aplicado").cobro_detalles.map((line) => line.cxc)).toEqual([1, 2, 3]);
  const values = cobroToFormValues(toCobroRow(cobro), new Map());
  expect(values.cobro_detalles.map((line) => line.factura_folio)).toEqual(["A", "B", "C"]);
});

test("«Aplicar» vuelve a confirmar solo si cambió el total, la cuenta o las líneas", () => {
  const confirmed = cobroRow({ cobro_detalles: desordenadas() });
  // Guardar vuelve a crear las líneas, quizá en otro orden: es lo mismo.
  const recreadas = [...desordenadas()].reverse().map((item) => ({ ...item, id: item.id + 100 }));
  expect(sameCobroApplyTerms(confirmed, { ...confirmed, cobro_detalles: recreadas })).toBe(true);
  expect(sameCobroApplyTerms(confirmed, { ...confirmed, observaciones: "otra" } as Cobro)).toBe(true);

  const [first, ...rest] = desordenadas();
  const cambios: Partial<Cobro>[] = [
    { total_cobrado: "51.00" },
    { cuenta_bancaria: 4 },
    { cuenta_bancaria_moneda_codigo: "MXN" },
    { cobro_detalles: rest },
    { cobro_detalles: [{ ...first, importe_aplicado: "49.00" }, ...rest] },
    { cobro_detalles: [{ ...first, cxc: 99 }, ...rest] },
  ];
  for (const cambio of cambios) {
    expect(sameCobroApplyTerms(confirmed, { ...confirmed, ...cambio }), JSON.stringify(cambio)).toBe(false);
  }
});

test("el cliente sin nombre se rotula con su id", () => {
  expect(getClienteLabel({ cliente: 43, cliente_nombre: "ANA" })).toBe("ANA");
  expect(getClienteLabel({ cliente: 43, cliente_nombre: "" })).toBe("Cliente #43");
});
