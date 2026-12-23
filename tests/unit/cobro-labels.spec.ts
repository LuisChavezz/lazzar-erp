import { expect, test } from "@playwright/test";
import type { Cobro, CreateCobroPayload } from "@/src/features/collections/interfaces/collection.interface";
import { buildCobroPayloadFromCobro } from "@/src/features/collections/services/actions";
import { cobroToFormValues, isSentCobro, sameCobroApplyTerms } from "@/src/features/collections/utils/cobroDraft";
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

test("el cobro leído es el que se envió solo si coincide todo lo que lleva el cuerpo", () => {
  const sent: CreateCobroPayload = {
    cliente: 16, cuenta_bancaria: 3, fecha_cobro: "2026-12-23", metodo_pago: "Transferencia",
    referencia: "SPEI", referencia_operacion: "ABC", total_cobrado: "30.50", tipo_cambio: "17.5",
    estatus: "Borrador", observaciones: null,
    cobro_detalles: [
      { cxc: 2, importe_aplicado: "10.00", observaciones: null },
      { cxc: 1, importe_aplicado: "20.50", observaciones: "abono" },
    ],
  };
  // Como lo regresa el backend: otros ids de línea, sin orden fijo y el tipo de cambio con 6 decimales.
  const saved = {
    ...cobroRow({}), ...sent, tipo_cambio: "17.500000", sucursal: 9, folio: null,
    cobro_detalles: [
      linea({ id: 91, cxc: 1, importe_aplicado: "20.50", observaciones: "abono" }),
      linea({ id: 90, cxc: 2, importe_aplicado: "10.00", observaciones: null }),
    ],
  } as Cobro;
  expect(isSentCobro(sent, saved)).toBe(true);

  // En MXN no viaja, y el backend lo fija en 1.
  const mxn = { ...sent, tipo_cambio: undefined };
  expect(isSentCobro(mxn, { ...saved, tipo_cambio: "1.000000" })).toBe(true);
  expect(isSentCobro(mxn, saved)).toBe(false);
  // Sin fecha en el envío no se sabe cuál quedó.
  expect(isSentCobro({ ...sent, fecha_cobro: undefined }, saved)).toBe(false);

  const [segunda, primera] = saved.cobro_detalles;
  const cambios: Partial<Cobro>[] = [
    { cliente: 17 },
    { cuenta_bancaria: 4 },
    { fecha_cobro: "2026-12-22" },
    { metodo_pago: "Efectivo" },
    { referencia: "Cheque" },
    { referencia_operacion: null },
    { total_cobrado: "30.51" },
    { tipo_cambio: "17.500001" },
    { estatus: "Aplicado" },
    { observaciones: "otra" },
    { cobro_detalles: [primera] },
    { cobro_detalles: [primera, { ...segunda, cxc: 7 }] },
    { cobro_detalles: [primera, { ...segunda, importe_aplicado: "20.49" }] },
    { cobro_detalles: [primera, { ...segunda, observaciones: null }] },
    { cobro_detalles: [{ ...primera, id: 99 }, segunda] },
  ];
  for (const cambio of cambios) {
    expect(isSentCobro(sent, { ...saved, ...cambio }), JSON.stringify(cambio)).toBe(false);
  }
});

test("el cliente sin nombre se rotula con su id", () => {
  expect(getClienteLabel({ cliente: 43, cliente_nombre: "ANA" })).toBe("ANA");
  expect(getClienteLabel({ cliente: 43, cliente_nombre: "" })).toBe("Cliente #43");
});
