import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import { drfLineMessages, readDrfLineErrors } from "@/src/utils/drfLineErrors";
import { firstNestedDrfMessage } from "@/src/utils/firstDrfMessage";
import { receiptLineErrors } from "@/src/features/receipts/utils/receiptErrors";
import {
  parsePayrollLineErrors,
  payrollWriteToastMessage,
} from "@/src/features/payroll/utils/parsePayrollLineErrors";
import { parseQualityInspectionError } from "@/src/features/quality-inspections/utils/parseQualityInspectionError";
import type { CreateQualityInspectionPayload } from "@/src/features/quality-inspections/interfaces/quality-inspection.interface";
import { parsePickingError } from "@/src/features/picking/utils/parsePickingError";
import { cajasMessages, parsePackingError } from "@/src/features/packing/hooks/useCreatePacking";
import { parseShipmentError } from "@/src/features/shipping/hooks/useCreateShipping";

/**
 * EC-1020: DRF 3.18 (`LIST_SERIALIZER_ERRORS_AS_DICT`) manda los errores de un
 * serializer anidado `many=True` como dict con SOLO las líneas que fallaron,
 * por posición en texto. Antes eran una lista alineada. Cada parser lee ambas.
 */

const http400 = (data: unknown) =>
  new AxiosError("Bad Request", "ERR_BAD_REQUEST", undefined, undefined, {
    status: 400,
    statusText: "Bad Request",
    data,
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

const MIN = "Asegúrese de que este valor sea mayor o igual a 0.0001.";
const REQUIRED = "Este campo es requerido.";
const EMPTY = "Esta lista no puede estar vacía.";

test.describe("readDrfLineErrors", () => {
  test("dict: solo las líneas que fallaron, en orden de posición", () => {
    expect(readDrfLineErrors({ "3": { cantidad: [MIN] }, "1": { talla: [REQUIRED] } })).toEqual({
      lines: [
        { index: 1, error: { talla: [REQUIRED] } },
        { index: 3, error: { cantidad: [MIN] } },
      ],
      listMessages: [],
    });
  });

  test("lista alineada: salta las líneas válidas", () => {
    expect(readDrfLineErrors([{}, { cantidad: [MIN] }, {}])).toEqual({
      lines: [{ index: 1, error: { cantidad: [MIN] } }],
      listMessages: [],
    });
  });

  test("errores del arreglo entero", () => {
    expect(readDrfLineErrors({ non_field_errors: [EMPTY] })).toEqual({ lines: [], listMessages: [EMPTY] });
    expect(readDrfLineErrors([EMPTY])).toEqual({ lines: [], listMessages: [EMPTY] });
    expect(readDrfLineErrors(EMPTY)).toEqual({ lines: [], listMessages: [EMPTY] });
    expect(readDrfLineErrors(undefined)).toEqual({ lines: [], listMessages: [] });
  });

  test("drfLineMessages: una lista que mezcla strings y objetos no pierde las líneas", () => {
    expect(drfLineMessages([{ cantidad_empacada: [MIN] }, "Debe enviar al menos una línea."])).toEqual([
      MIN,
      "Debe enviar al menos una línea.",
    ]);
  });

  test("drfLineMessages: un campo anidado dentro de la línea da su mensaje", () => {
    expect(drfLineMessages({ "1": { tallas: { "0": { cantidad: ["x"] } } } })).toEqual(["x"]);
  });

  test("drfLineMessages: un mensaje repetido en varias líneas sale una vez", () => {
    expect(
      drfLineMessages({ "1": { packing_detalle: [REQUIRED] }, "2": { packing_detalle: [REQUIRED] } }),
    ).toEqual([REQUIRED]);
  });

  test("drfLineMessages: plano tal cual, por posición el primero de cada línea", () => {
    expect(drfLineMessages(["Debe enviar al menos una línea.", "otro"])).toEqual([
      "Debe enviar al menos una línea.",
    ]);
    expect(drfLineMessages({ "1": { cantidad: [MIN] }, "4": { talla: [REQUIRED] } })).toEqual([MIN, REQUIRED]);
    expect(drfLineMessages({ non_field_errors: [EMPTY] })).toEqual([EMPTY]);
  });
});

test.describe("recepciones: receiptLineErrors", () => {
  const ids = [40, 41, 42];

  test("dict con un renglón en posición no cero va a ESE renglón", () => {
    expect(receiptLineErrors(http400({ detalle: { "1": { cantidad_recibida: [MIN] } } }), ids)).toEqual({
      porRenglon: { 41: MIN },
      completo: true,
    });
  });

  test("dict con varios renglones los marca todos", () => {
    expect(
      receiptLineErrors(
        http400({ detalle: { "0": { cantidad_recibida: [REQUIRED] }, "2": { cantidad_recibida: [MIN] } } }),
        ids,
      ),
    ).toEqual({ porRenglon: { 40: REQUIRED, 42: MIN }, completo: true });
  });

  test("la lista alineada de antes sigue funcionando", () => {
    expect(receiptLineErrors(http400({ detalle: [{}, { cantidad_recibida: [MIN] }, {}] }), ids)).toEqual({
      porRenglon: { 41: MIN },
      completo: true,
    });
  });

  test("strings sueltos de `_error_detalle`: nunca van a un renglón, ni por texto ni por posición", () => {
    // Forma real: `_error_detalle({"detalle": "..."})` → `{"detalle": ["..."]}`.
    expect(
      receiptLineErrors(
        http400({ detalle: ["La recepción debe tener al menos un renglón con cantidad recibida."] }),
        ids,
      ),
    ).toEqual({ porRenglon: {}, completo: false });
    // Desde nucleo-erp#1628 ningún suelto del alta nombra un renglón; si uno lo
    // hiciera, tampoco se ubica por su texto.
    expect(
      receiptLineErrors(
        http400({ detalle: ["El renglón #3 (orden_compra_detalle 42) debe tener cantidad_recibida > 0."] }),
        ids,
      ),
    ).toEqual({ porRenglon: {}, completo: false });
    // En la posición 1, pero sin "#N": no es del renglón 41.
    expect(receiptLineErrors(http400({ detalle: [{}, "Mensaje sin renglón."] }), ids)).toEqual({
      porRenglon: {},
      completo: false,
    });
    expect(receiptLineErrors(http400({ detalle: [{}, ["Mensaje sin renglón."]] }), ids)).toEqual({
      porRenglon: {},
      completo: false,
    });
    // En la posición 1 y el texto nombra el #1: ni el 41 ni el 40.
    expect(
      receiptLineErrors(http400({ detalle: [{}, ["El renglón #1 excede lo pendiente."]] }), ids),
    ).toEqual({ porRenglon: {}, completo: false });
  });

  test("ubicacion, lote y serie sin índice van al toast, nunca al renglón 1", () => {
    for (const campo of ["ubicacion", "lote", "serie"]) {
      const body = { [campo]: [`El ${campo} no existe o no pertenece al producto del renglón.`] };
      expect(receiptLineErrors(http400(body), ids)).toEqual({ porRenglon: {}, completo: false });
      expect(firstNestedDrfMessage(body)).toBe(body[campo][0]);
    }
    // Junto con un error por posición: el renglón se marca y el toast dice la ubicación.
    const mixto = {
      detalle: { "1": { cantidad_recibida: [MIN] } },
      ubicacion: ["La ubicación es requerida para este almacén."],
    };
    expect(receiptLineErrors(http400(mixto), ids)).toEqual({ porRenglon: { 41: MIN }, completo: false });
    expect(firstNestedDrfMessage(mixto)).toBe("La ubicación es requerida para este almacén.");
  });

  test("non_field_errors de la lista no se pega a ningún renglón: va al toast", () => {
    expect(receiptLineErrors(http400({ detalle: { non_field_errors: [EMPTY] } }), ids)).toEqual({
      porRenglon: {},
      completo: false,
    });
  });
});

test.describe("nómina: parsePayrollLineErrors", () => {
  test("dict con un renglón en posición no cero", () => {
    expect(parsePayrollLineErrors(http400({ detalles: { "2": { monto: [MIN] } } }))).toEqual({
      "detalles.2.monto": MIN,
    });
  });

  test("dict con varios renglones y campos ocultos al aviso del renglón", () => {
    expect(
      parsePayrollLineErrors(
        http400({
          detalles: {
            "1": { concepto: [REQUIRED], cantidad: [MIN] },
            "3": { non_field_errors: ["Renglón duplicado."] },
          },
        }),
      ),
    ).toEqual({
      "detalles.1.concepto": REQUIRED,
      "detalles.1._form": `Cantidad: ${MIN}`,
      "detalles.3._form": "Renglón duplicado.",
    });
  });

  test("la lista alineada de antes sigue funcionando", () => {
    expect(parsePayrollLineErrors(http400({ detalles: [{}, { monto: [MIN] }] }))).toEqual({
      "detalles.1.monto": MIN,
    });
  });

  test("toast: 'revisa los renglones' solo si hay alguno marcado; si no, el de la lista", () => {
    const FB = "No se pudo crear la nómina.";
    expect(payrollWriteToastMessage(FB, FB, { detalles: EMPTY })).toBe(EMPTY);
    expect(payrollWriteToastMessage(FB, FB, { "detalles.1.monto": MIN })).toBe("Revisa los renglones marcados.");
    expect(payrollWriteToastMessage(FB, FB, { detalles: EMPTY, "detalles.0._form": "x" })).toBe(
      "Revisa los renglones marcados.",
    );
    expect(payrollWriteToastMessage(FB, FB, {})).toBe(FB);
    expect(payrollWriteToastMessage("Duplicada.", FB, { detalles: EMPTY })).toBe("Duplicada.");
    const lista = parsePayrollLineErrors(http400({ detalles: { non_field_errors: [EMPTY] } }));
    expect(payrollWriteToastMessage(FB, FB, lista)).toBe(EMPTY);
  });

  test("un campo anidado del renglón llega al aviso del renglón", () => {
    expect(parsePayrollLineErrors(http400({ detalles: { "1": { extra: { "0": { x: [MIN] } } } } }))).toEqual({
      "detalles.1._form": `extra: ${MIN}`,
    });
  });

  test("error de la lista entera, en las dos formas", () => {
    expect(parsePayrollLineErrors(http400({ detalles: { non_field_errors: [EMPTY] } }))).toEqual({
      detalles: EMPTY,
    });
    expect(parsePayrollLineErrors(http400({ detalles: [EMPTY] }))).toEqual({ detalles: EMPTY });
  });
});

test.describe("calidad: parseQualityInspectionError", () => {
  const FALLBACK = "No se pudo registrar la inspección.";
  const line = (recepcion_detalle: number) => ({
    recepcion_detalle,
    cantidad_aprobada: "1.00",
    cantidad_rechazada: "0.00",
    resultado: "liberado" as const,
    motivo_rechazo: null,
  });
  const payload = {
    recepcion: 1,
    inspector: 2,
    detalle: [line(120), line(121), line(122)],
  } as CreateQualityInspectionPayload;

  test("dict con un renglón en posición no cero va a su recepcion_detalle", () => {
    const parsed = parseQualityInspectionError(
      http400({ detalle: { "1": { resultado: ["Elija una opción válida."] } } }),
      payload,
      FALLBACK,
    );
    expect(parsed.lineErrors).toEqual({ 121: { resultado: "Elija una opción válida." } });
  });

  test("dict con varios renglones", () => {
    const parsed = parseQualityInspectionError(
      http400({
        detalle: {
          "0": { cantidad_aprobada: [MIN] },
          "2": { motivo_rechazo: [REQUIRED], non_field_errors: ["Renglón inválido."] },
        },
      }),
      payload,
      FALLBACK,
    );
    expect(parsed.lineErrors).toEqual({
      120: { cantidad_aprobada: MIN },
      122: { motivo_rechazo: REQUIRED, suma: "Renglón inválido." },
    });
  });

  test("la lista alineada de antes sigue funcionando", () => {
    const parsed = parseQualityInspectionError(
      http400({ detalle: [{}, { cantidad_rechazada: [MIN] }, {}] }),
      payload,
      FALLBACK,
    );
    expect(parsed.lineErrors).toEqual({ 121: { cantidad_rechazada: MIN } });
  });

  test("non_field_errors de la lista llega al toast", () => {
    const parsed = parseQualityInspectionError(
      http400({ detalle: { non_field_errors: [EMPTY] } }),
      payload,
      FALLBACK,
    );
    expect(parsed.lineErrors).toEqual({});
    expect(parsed.message).toBe(EMPTY);
  });

  // EC-1122 (nucleo-erp#1908): el 400 de «Auditoría externa» es un string plano en `detalle`.
  const AUDITORIA =
    "Con auditoría externa se acepta toda la mercancía: el renglón 121 debe ir liberado y sin cantidad rechazada. Quita la casilla para rechazar.";

  test("auditoría externa: el 400 va al toast tal cual y bajo el renglón de su pk", () => {
    const parsed = parseQualityInspectionError(
      http400({ detalle: AUDITORIA }),
      { ...payload, auditoria_externa: true },
      FALLBACK,
    );
    expect(parsed.message).toBe(AUDITORIA);
    expect(parsed.lineErrors).toEqual({ 121: { suma: AUDITORIA } });
    expect(parsed.stale).toBe(false);
  });

  test("sin `detalle` en el envío (o no es lista) no lanza ni atribuye a renglones", () => {
    for (const detalle of [undefined, null, "x", {}]) {
      const sent = { recepcion: 1, inspector: 2, auditoria_externa: true, detalle } as unknown as CreateQualityInspectionPayload;
      const plain = parseQualityInspectionError(http400({ detalle: AUDITORIA }), sent, FALLBACK);
      expect(plain.message).toBe(AUDITORIA);
      expect(plain.lineErrors).toEqual({});
      const indexed = parseQualityInspectionError(
        http400({ detalle: { "0": { resultado: [REQUIRED] } } }),
        sent,
        FALLBACK,
      );
      expect(indexed.lineErrors).toEqual({});
    }
  });
});

test.describe("WMS: picking, packing y despacho", () => {
  const cases = [
    { name: "picking", field: "picking_detalle", parse: parsePickingError },
    { name: "packing", field: "packing_detalle", parse: parsePackingError },
    { name: "despacho", field: "despacho_detalle", parse: parseShipmentError },
  ] as const;

  for (const { name, field, parse } of cases) {
    test(`${name}: dict con una línea en posición no cero da su motivo`, () => {
      const parsed = parse(http400({ [field]: { "2": { cantidad: [MIN] } } }));
      expect(parsed.formError).toBe(MIN);
      expect(parsed.messages).toEqual([MIN]);
    });

    test(`${name}: dict con varias líneas las reporta todas`, () => {
      const parsed = parse(http400({ [field]: { "0": { cantidad: [MIN] }, "3": { talla: [REQUIRED] } } }));
      expect(parsed.formError).toBe(MIN);
      expect(parsed.messages).toEqual([MIN, REQUIRED]);
    });

    test(`${name}: el mismo motivo en varias líneas se dice una vez`, () => {
      const parsed = parse(http400({ [field]: { "1": { cantidad: [MIN] }, "2": { cantidad: [MIN] } } }));
      expect(parsed.messages).toEqual([MIN]);
    });

    test(`${name}: la lista alineada de antes sigue funcionando`, () => {
      const parsed = parse(http400({ [field]: [{}, { cantidad: [MIN] }] }));
      expect(parsed.formError).toBe(MIN);
    });

    test(`${name}: non_field_errors de la lista`, () => {
      const parsed = parse(http400({ [field]: { non_field_errors: [EMPTY] } }));
      expect(parsed.formError).toBe(EMPTY);
    });
  }
});

test.describe("packing: cajas", () => {
  test("dict anidado cajas[i].contenido con la caja correcta", () => {
    expect(cajasMessages({ "1": { contenido: { "0": { cantidad: ["Excede lo pendiente."] } } } })).toEqual([
      "Caja 2: Excede lo pendiente.",
    ]);
  });

  test("varias cajas con error salen todas", () => {
    expect(
      cajasMessages({
        "0": { numero: [REQUIRED] },
        "2": { contenido: { "3": { cantidad: [MIN] } } },
      }),
    ).toEqual([`Caja 1: ${REQUIRED}`, `Caja 3: ${MIN}`]);
  });

  test("la lista alineada de antes y el error de la lista entera", () => {
    expect(cajasMessages([{}, { contenido: [{}, { cantidad: [MIN] }] }])).toEqual([`Caja 2: ${MIN}`]);
    expect(cajasMessages({ non_field_errors: [EMPTY] })).toEqual([EMPTY]);
  });

  test("parsePackingError lleva todas las cajas al toast", () => {
    const parsed = parsePackingError(
      http400({ cajas: { "0": { numero: [REQUIRED] }, "1": { contenido: { "0": { cantidad: [MIN] } } } } }),
    );
    expect(parsed.formError).toBe(`Caja 1: ${REQUIRED}`);
    expect(parsed.messages).toEqual([`Caja 1: ${REQUIRED}`, `Caja 2: ${MIN}`]);
  });
});
