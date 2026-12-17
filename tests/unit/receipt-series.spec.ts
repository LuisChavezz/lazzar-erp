import { expect, test } from "@playwright/test";
import {
  receiptSerieCodigo,
  receiptSeriesOfrecidas,
} from "../../src/features/receipts/utils/receiptSeries";
import {
  buildReceiptFormSchema,
  SERIES_SUCURSAL_EMPTY_MESSAGE,
} from "../../src/features/receipts/schemas/receipt.schema";
import { buildRfidReconciliationFormSchema } from "../../src/features/rfid-reconciliations/schemas/rfidReconciliation.schema";

let nextId = 1;
const serie = (tipo_documento: string, serie: string, sucursal_id: number) => ({
  id_serie_folio: nextId++,
  tipo_documento,
  serie,
  sucursal_id,
});

test.describe("series de recepción (EC-922)", () => {
  test("el código sale de la serie con tipo RECEPCION, o del tipo RC/RT/RZ", () => {
    expect(receiptSerieCodigo(serie("RECEPCION", "RT", 1))).toBe("RT");
    expect(receiptSerieCodigo(serie("recepcion", "rz", 1))).toBe("RZ");
    expect(receiptSerieCodigo(serie("RC", "A", 1))).toBe("RC");
    expect(receiptSerieCodigo(serie("RECEPCION", "X", 1))).toBeNull();
    expect(receiptSerieCodigo(serie("FACTURA", "RC", 1))).toBeNull();
  });

  test("solo RT y RZ de la sucursal de la orden, sin repetir y en ese orden (EC-1124)", () => {
    const series = [
      serie("RECEPCION", "RZ", 1),
      serie("RT", "RT", 1),
      serie("RECEPCION", "RT", 1),
      serie("RECEPCION", "RC", 1),
      serie("RECEPCION", "RC", 2),
    ];
    expect(receiptSeriesOfrecidas(series, 1)).toEqual(["RT", "RZ"]);
    // RC ya no se ofrece aunque sea la única de la sucursal.
    expect(receiptSeriesOfrecidas(series, 2)).toEqual([]);
    expect(receiptSeriesOfrecidas(series, 3)).toEqual([]);
    expect(receiptSeriesOfrecidas(series, null)).toEqual([]);
  });

  test("sin tope de filas: con 50 o más filas se sigue filtrando por sucursal", () => {
    const filas = Array.from({ length: 60 }, (_, i) =>
      serie("RECEPCION", ["RC", "RT", "RZ"][i % 3], 100 + Math.floor(i / 3)),
    );
    expect(receiptSeriesOfrecidas(filas, 7)).toEqual([]);
    expect(receiptSeriesOfrecidas(filas, 100)).toEqual(["RT", "RZ"]);
    expect(receiptSeriesOfrecidas([serie("RZ", "RZ", 7), ...filas], 7)).toEqual(["RZ"]);
  });

  test.describe("el esquema bloquea guardar sin una serie de la sucursal", () => {
    const base = {
      almacen: 1,
      remision: "",
      factura_referencia: "",
      observaciones: "",
      cantidades: {},
    };
    const serieError = (seriesDisponibles: string[] | undefined, serie_codigo: string) => {
      const parsed = buildReceiptFormSchema({ conRenglones: false, seriesDisponibles }).safeParse({
        ...base,
        serie_codigo,
      });
      return parsed.success ? null : parsed.error.issues.find((i) => i.path[0] === "serie_codigo")?.message;
    };

    test("una serie de la sucursal pasa", () => {
      expect(serieError(["RT", "RZ"], "RT")).toBeNull();
    });

    test("sin elegir, o una que la sucursal no tiene, no pasa", () => {
      expect(serieError(["RT", "RZ"], "")).toBe("La serie de recepción es requerida");
      expect(serieError(["RT"], "RC")).toBe("La serie no está configurada en la sucursal de la orden");
    });

    test("una sucursal sin series no se puede guardar, y lo dice", () => {
      expect(serieError([], "")).toBe(SERIES_SUCURSAL_EMPTY_MESSAGE);
      expect(serieError([], "RC")).toBe(SERIES_SUCURSAL_EMPTY_MESSAGE);
    });

    test("sin catálogo de series se conserva la regla anterior (solo requerida)", () => {
      expect(serieError(undefined, "RT")).toBeNull();
      expect(serieError(undefined, "")).toBe("La serie de recepción es requerida");
    });
  });

  test("el encuadre RFID exige lo mismo: RT o RZ elegida, y sin ninguna lo dice", () => {
    const serieError = (series: string[], serie_codigo: string) => {
      const parsed = buildRfidReconciliationFormSchema(series).safeParse({
        almacen: 1,
        serie_codigo,
        remision: "",
        factura_referencia: "",
        observaciones: "",
      });
      return parsed.success ? null : parsed.error.issues.find((i) => i.path[0] === "serie_codigo")?.message;
    };
    expect(serieError(["RT", "RZ"], "RZ")).toBeNull();
    expect(serieError(["RT", "RZ"], "")).toBe("La serie es requerida");
    expect(serieError(["RT"], "RC")).toBe("La serie no está en la sucursal de la orden");
    expect(serieError([], "")).toBe(SERIES_SUCURSAL_EMPTY_MESSAGE);
  });
});
