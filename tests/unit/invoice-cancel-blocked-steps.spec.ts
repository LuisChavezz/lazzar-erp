import { expect, test } from "@playwright/test";
import {
  INVOICE_CANCEL_STEPS_TOAST_MS,
  invoiceCancelErrorToastOptions,
  joinNumberedSteps,
  splitNumberedSteps,
} from "@/src/features/invoicing/utils/invoiceCancelBlockedSteps";

/**
 * Pruebas unitarias de EC-1106: los pasos numerados del `400 {"estatus"}` de
 * `POST /finanzas/facturas/{id}/cancelar/` con documentos vigentes que dependen
 * de la factura. Los textos se arman con la plantilla de
 * `exigir_sin_relacionados_vigentes` (nucleo-erp, `factura_timbrado_service.py`,
 * nucleo-erp#1885), copiada tal cual. Corren con `npm run test:unit`.
 */

// ── Plantilla del backend ────────────────────────────────────────────────────
const repSinConfirmar = (folios: string[]) =>
  "confirma el REP con timbrado sin confirmar de " + folios.join(", ") + " (conciliar con Facturama)";
const repVigente = (reps: { folio: string; uuid: string; solicitada?: boolean }[]) =>
  "cancela ante el SAT el REP de " +
  reps
    .map(
      (r) =>
        `${r.folio} (UUID ${r.uuid}` + (r.solicitada ? ", cancelación esperando al receptor)" : ")"),
    )
    .join(", ") +
  " con «Cancelar REP» en el cobro";
const cobros = (folios: string[]) =>
  "cancela los cobros " +
  folios.join(", ") +
  " (su importe regresa a la cuenta por cobrar y se genera su contrapóliza)";
const notas = (folios: string[]) =>
  "cancela las notas de crédito " + folios.join(", ") + " (también su CFDI de egreso ante el SAT)";
const mensaje = (pasos: string[]) => {
  const lista = pasos.map((paso, i) => `${i + 1}) ${paso}.`).join(" ");
  return (
    `La factura tiene documentos vigentes que dependen de ella; antes de cancelarla: ${lista} ` +
    "Después cancela la factura. El ERP no convierte lo cobrado en saldo a favor del cliente."
  );
};

const INTRO = "La factura tiene documentos vigentes que dependen de ella; antes de cancelarla:";
const OUTRO = "Después cancela la factura. El ERP no convierte lo cobrado en saldo a favor del cliente.";
const UUID = "6E1A2B3C-0000-4000-8000-000000000001";

const CASES: Record<string, string[]> = {
  "solo REP sin confirmar": [repSinConfirmar(["COB-00034"])],
  "solo REP vigente con la cancelación solicitada": [
    repVigente([{ folio: "COB-00034", uuid: UUID, solicitada: true }]),
  ],
  "solo cobros": [cobros(["COB-00034", "COB-00035"])],
  "solo notas": [notas(["NC-00012"])],
  "folios de respaldo (#id)": [cobros(["cobro #12"]), notas(["nota #7"])],
  "los cuatro pasos": [
    repSinConfirmar(["COB-00036"]),
    repVigente([
      { folio: "COB-00034", uuid: UUID },
      { folio: "cobro #40", uuid: "AAAAAAAA-1111-2222-3333-444444444442", solicitada: true },
    ]),
    cobros(["COB-00034", "COB-00035"]),
    notas(["NC-00012", "NC-00013"]),
  ],
};

const squash = (text: string) => text.replace(/\s+/g, " ").trim();

test.describe("splitNumberedSteps con los textos reales del backend", () => {
  for (const [name, pasos] of Object.entries(CASES)) {
    test(name, () => {
      const text = mensaje(pasos);
      const parsed = splitNumberedSteps(text);
      expect(parsed).toEqual({ intro: INTRO, steps: pasos.map((paso) => `${paso}.`), outro: OUTRO });
      // Nada se pierde: armar de vuelta da el texto original.
      expect(joinNumberedSteps(parsed!)).toBe(squash(text));
    });
  }

  test("un UUID que termina en dígito no se toma como paso", () => {
    const parsed = splitNumberedSteps(mensaje([repVigente([{ folio: "COB-1", uuid: UUID }])]));
    expect(parsed?.steps).toHaveLength(1);
  });
});

test.describe("splitNumberedSteps sin el patrón", () => {
  for (const text of [
    "La factura está eliminada y no se puede cancelar.",
    "Hay un timbrado sin confirmar: usa conciliar-cfdi/ para traer el timbre de Facturama o liberarlo.",
    "Empieza en 2) y no en uno.",
    "",
  ]) {
    test(JSON.stringify(text), () => {
      expect(splitNumberedSteps(text)).toBeNull();
    });
  }
});

test.describe("splitNumberedSteps no pierde texto con formas no previstas", () => {
  for (const text of [
    "1) solo un paso sin introducción ni cierre",
    "Antes: 1) uno. 2) dos",
    "Antes: 1) uno. 2) dos. Cierre uno. Cierre dos.",
    "Antes:   1)   uno.   2) dos.  3) tres. Fin.",
    "Antes: 1) uno. 3) no consecutivo. 2) dos. Fin.",
  ]) {
    test(text, () => {
      const parsed = splitNumberedSteps(text);
      expect(parsed).not.toBeNull();
      expect(joinNumberedSteps(parsed!)).toBe(squash(text));
    });
  }
});

test("el toast dura más solo con pasos", () => {
  expect(invoiceCancelErrorToastOptions(mensaje([cobros(["COB-1"])]))).toEqual({
    duration: INVOICE_CANCEL_STEPS_TOAST_MS,
  });
  expect(INVOICE_CANCEL_STEPS_TOAST_MS).toBeGreaterThanOrEqual(8000);
  expect(invoiceCancelErrorToastOptions("No se pudo cancelar la factura.")).toBeUndefined();
});
