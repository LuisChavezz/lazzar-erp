import { expect, test } from "@playwright/test";
import {
  getPurchaseOrderProgress,
  progressBarClass,
  progressBarWidth,
  progressSuffix,
  progressValueText,
} from "@/src/features/purchase-orders/utils/purchaseOrderProgress";

test.describe("getPurchaseOrderProgress", () => {
  test("lee piezas recibidas y porcentaje del backend", () => {
    expect(
      getPurchaseOrderProgress({ total_piezas: 5, piezas_recibidas: "5.0000", progreso_pct: 100 }),
    ).toEqual({ recibidas: 5, solicitadas: 5, pct: 100, saldoCerrado: false });
  });

  test("sin los campos devuelve null (no inventa un 0 %)", () => {
    expect(getPurchaseOrderProgress({ total_piezas: 5 })).toBeNull();
    expect(
      getPurchaseOrderProgress({ total_piezas: 5, piezas_recibidas: null, progreso_pct: 0 }),
    ).toBeNull();
    expect(
      getPurchaseOrderProgress({ total_piezas: 5, piezas_recibidas: "abc", progreso_pct: 10 }),
    ).toBeNull();
  });

  test("acota el porcentaje a 0–100 y lo redondea", () => {
    expect(
      getPurchaseOrderProgress({ total_piezas: 3, piezas_recibidas: "4", progreso_pct: 133.3 })?.pct,
    ).toBe(100);
    expect(
      getPurchaseOrderProgress({ total_piezas: 3, piezas_recibidas: "1", progreso_pct: 33.4 })?.pct,
    ).toBe(33);
  });

  test("verde al completar, azul en curso", () => {
    expect(progressBarClass(100)).toBe("bg-emerald-500");
    expect(progressBarClass(40)).toBe("bg-sky-500");
  });

  test("con saldo cerrado: 'Saldo cerrado' en lugar del %, barra llena y gris (EC-1088)", () => {
    const progress = getPurchaseOrderProgress({
      total_piezas: 20,
      piezas_recibidas: "10.0000",
      progreso_pct: 50,
      saldo_cerrado: true,
    });
    expect(progress).toEqual({ recibidas: 10, solicitadas: 20, pct: 50, saldoCerrado: true });
    expect(progressSuffix(progress!)).toBe("Saldo cerrado");
    expect(progressBarWidth(progress!)).toBe("100%");
    expect(progressBarClass(progress!.pct, progress!.saldoCerrado)).toBe("bg-slate-400 dark:bg-slate-500");
    // La barra llena se anuncia como dice el texto, no como un 50 %.
    expect(progressValueText(progress!, String)).toBe("Saldo cerrado, 10 de 20");
    expect(progressValueText({ ...progress!, saldoCerrado: false }, String)).toBeUndefined();
  });

  test("sin saldo cerrado (false o sin la llave) sigue el porcentaje", () => {
    for (const saldo_cerrado of [false, undefined]) {
      const progress = getPurchaseOrderProgress({
        total_piezas: 20,
        piezas_recibidas: "10",
        progreso_pct: 50,
        saldo_cerrado,
      })!;
      expect(progress.saldoCerrado).toBe(false);
      expect(progressSuffix(progress)).toBe("50%");
      expect(progressBarWidth(progress)).toBe("50%");
      expect(progressBarClass(progress.pct, progress.saldoCerrado)).toBe("bg-sky-500");
    }
  });
});
