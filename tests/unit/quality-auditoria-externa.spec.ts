import { expect, test } from "@playwright/test";
import {
  AUDITORIA_EXTERNA_LINE_MESSAGE,
  buildQualityInspectionSchema,
  type QualityInspectionFormValues,
  type QualityInspectionLineValues,
} from "@/src/features/quality-inspections/schemas/quality-inspection.schema";
import { buildQualityInspectionPayload } from "@/src/features/quality-inspections/utils/buildQualityInspectionPayload";
import {
  applyAuditoriaExterna,
  approveLine,
} from "@/src/features/quality-inspections/utils/qualityApproveAll";
import { toQualityDoneRow } from "@/src/features/quality-inspections/components/QualityInspectionColumns";
import { QUALITY_DONE_EXPORT_COLUMNS } from "@/src/features/quality-inspections/utils/qualityExport";
import type { QualityInspection } from "@/src/features/quality-inspections/interfaces/quality-inspection.interface";

/** EC-1122: casilla «Auditoría externa» del onboarding de Calidad (nucleo-erp#1908). */

const line = (id: number, extra: Partial<QualityInspectionLineValues> = {}): QualityInspectionLineValues => ({
  recepcion_detalle: id,
  cantidad_recibida: "3.0000",
  cantidad_aprobada: "",
  cantidad_rechazada: "",
  resultado: "",
  motivo_rechazo: "",
  ...extra,
});

const values = (extra: Partial<QualityInspectionFormValues> = {}): QualityInspectionFormValues => ({
  inspector: 5,
  observaciones: " revisado ",
  auditoria_externa: false,
  lineas: [
    line(1, { cantidad_aprobada: "2", cantidad_rechazada: "1", resultado: "liberado", motivo_rechazo: " ROTO " }),
    line(2, { cantidad_aprobada: "0", cantidad_rechazada: "3", resultado: "rechazo" }),
  ],
  ...extra,
});

test.describe("payload", () => {
  test("sin la casilla es el mismo cuerpo de antes: sin la llave auditoria_externa", () => {
    const payload = buildQualityInspectionPayload(50, values());
    expect(payload).toEqual({
      recepcion: 50,
      inspector: 5,
      observaciones: "revisado",
      detalle: [
        { recepcion_detalle: 1, cantidad_aprobada: "2.00", cantidad_rechazada: "1.00", resultado: "liberado", motivo_rechazo: "ROTO" },
        { recepcion_detalle: 2, cantidad_aprobada: "0.00", cantidad_rechazada: "3.00", resultado: "rechazo", motivo_rechazo: null },
      ],
    });
    expect(Object.keys(payload)).toEqual(["recepcion", "inspector", "observaciones", "detalle"]);
  });

  test("con la casilla agrega auditoria_externa: true y manda detalle completo y liberado", () => {
    const checked = values({ auditoria_externa: true });
    checked.lineas = applyAuditoriaExterna(checked.lineas);
    expect(buildQualityInspectionPayload(50, checked)).toEqual({
      recepcion: 50,
      inspector: 5,
      observaciones: "revisado",
      auditoria_externa: true,
      detalle: [
        { recepcion_detalle: 1, cantidad_aprobada: "3.00", cantidad_rechazada: "0.00", resultado: "liberado", motivo_rechazo: null },
        { recepcion_detalle: 2, cantidad_aprobada: "3.00", cantidad_rechazada: "0.00", resultado: "liberado", motivo_rechazo: null },
      ],
    });
  });
});

test.describe("motivo de rechazo", () => {
  const motivoSent = (l: QualityInspectionLineValues) =>
    buildQualityInspectionPayload(50, values({ lineas: [l] })).detalle[0].motivo_rechazo;

  test("solo viaja si el renglón muestra el campo (algo rechazado o resultado rechazo)", () => {
    expect(motivoSent(line(1, { cantidad_aprobada: "2", cantidad_rechazada: "1", resultado: "liberado", motivo_rechazo: "ROTO" }))).toBe("ROTO");
    expect(motivoSent(line(1, { cantidad_aprobada: "0", cantidad_rechazada: "3", resultado: "rechazo", motivo_rechazo: "MANCHA" }))).toBe("MANCHA");
    expect(motivoSent(line(1, { cantidad_aprobada: "3", cantidad_rechazada: "0", resultado: "concesion_cc", motivo_rechazo: "X" }))).toBeNull();
  });

  test("«Aprobar todo» después de escribir un motivo: el renglón no lo muestra y no lo manda, pero el formulario lo conserva", () => {
    const capturado = line(1, { cantidad_aprobada: "2", cantidad_rechazada: "1", resultado: "liberado", motivo_rechazo: "ROTO" });
    const aprobado = approveLine(capturado)!;
    expect(aprobado.motivo_rechazo).toBe("ROTO");
    expect(motivoSent(aprobado)).toBeNull();
    // Si vuelve a rechazar, el motivo reaparece y viaja.
    expect(motivoSent({ ...aprobado, cantidad_aprobada: "2", cantidad_rechazada: "1" })).toBe("ROTO");
  });
});

test.describe("llenado", () => {
  test("approveLine es «Aprobar todo»: lo recibido aprobado, rechazada 0, liberado", () => {
    expect(approveLine(line(1, { cantidad_recibida: "12.5000", motivo_rechazo: "X" }))).toEqual(
      line(1, { cantidad_recibida: "12.5000", cantidad_aprobada: "12.5", cantidad_rechazada: "0", resultado: "liberado", motivo_rechazo: "X" }),
    );
    expect(approveLine(line(1, { cantidad_recibida: "10.1234" }))).toBeNull();
  });

  test("applyAuditoriaExterna libera todo, vacía el motivo y no toca lo que no se puede liberar", () => {
    const raro = line(3, { cantidad_recibida: "10.1234", cantidad_rechazada: "1", resultado: "rechazo" });
    const filled = applyAuditoriaExterna([...values().lineas, raro]);
    expect(filled.slice(0, 2).map((l) => [l.cantidad_aprobada, l.cantidad_rechazada, l.resultado, l.motivo_rechazo])).toEqual([
      ["3", "0", "liberado", ""],
      ["3", "0", "liberado", ""],
    ]);
    expect(filled[2]).toEqual(raro);
  });
});

test.describe("schema", () => {
  const schema = buildQualityInspectionSchema([1, 2]);
  const messages = (v: QualityInspectionFormValues) => {
    const result = schema.safeParse(v);
    return result.success ? {} : Object.fromEntries(result.error.issues.map((i) => [i.path.join("."), i.message]));
  };

  test("sin la casilla, las mismas reglas de siempre (rechazos permitidos)", () => {
    expect(messages(values())).toEqual({});
  });

  test("con la casilla y los renglones llenos pasa", () => {
    const v = values({ auditoria_externa: true });
    expect(messages({ ...v, lineas: applyAuditoriaExterna(v.lineas) })).toEqual({});
  });

  test("con la casilla, un renglón con rechazo o sin liberar no pasa", () => {
    expect(messages(values({ auditoria_externa: true }))).toEqual({
      "lineas.0.suma": AUDITORIA_EXTERNA_LINE_MESSAGE,
      "lineas.1.suma": AUDITORIA_EXTERNA_LINE_MESSAGE,
    });
  });

  test("un renglón con más de 2 decimales sigue mostrando su motivo con la casilla", () => {
    const schema3 = buildQualityInspectionSchema([1, 2, 3]);
    const v = values({ auditoria_externa: true });
    const lineas = applyAuditoriaExterna([...v.lineas, line(3, { cantidad_recibida: "10.1234" })]);
    const result = schema3.safeParse({ ...v, lineas });
    expect(result.success).toBe(false);
    const first = result.success ? undefined : result.error.issues.find((i) => i.path.join(".") === "lineas.2.suma");
    expect(first?.message).toContain("tiene más de 2 decimales");
  });
});

test.describe("historial", () => {
  const inspection = (extra: Partial<QualityInspection> = {}) =>
    ({
      id: 7, recepcion: 47, recepcion_folio: "RC-47", tipo_origen: "OP", origen_folio: null, proveedor_nombre: null,
      almacen_nombre: "PT", recepcion_estatus: 5, orden_compra: null, inspector: 5, inspector_nombre: "Ana",
      fecha: "2026-12-16", estado: "aprobada", estado_label: "Aprobada", observaciones: null, detalles: [],
      ...extra,
    }) as QualityInspection;
  const exportText = (row: ReturnType<typeof toQualityDoneRow>) =>
    QUALITY_DONE_EXPORT_COLUMNS.find((c) => c.header === "Auditoría externa")!.text(row);

  test("la fila y la exportación: Sí, No, y No si el backend no manda el campo", () => {
    expect(toQualityDoneRow(inspection({ auditoria_externa: true })).auditoria_externa).toBe(true);
    expect(exportText(toQualityDoneRow(inspection({ auditoria_externa: true })))).toBe("Sí");
    expect(exportText(toQualityDoneRow(inspection({ auditoria_externa: false })))).toBe("No");
    expect(exportText(toQualityDoneRow(inspection()))).toBe("No");
  });

  test("la columna va justo después de Resultado", () => {
    const headers = QUALITY_DONE_EXPORT_COLUMNS.map((c) => c.header);
    expect(headers.indexOf("Auditoría externa")).toBe(headers.indexOf("Resultado") + 1);
  });
});
