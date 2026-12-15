import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders, type AxiosResponse } from "axios";
import { sumMoneyCents } from "@/src/utils/moneyCents";
import {
  NotaCreditoFormSchema,
  TOTAL_CERO_MESSAGE,
  createNotaCreditoForm,
  notaCreditoTotal,
  notaCreditoTotalCents,
  type NotaCreditoFormValues,
} from "@/src/features/credit-notes/schemas/credit-note.schema";
import { buildNotaCreditoPayload } from "@/src/features/credit-notes/utils/buildNotaCreditoPayload";
import { parseNotaCreditoError } from "@/src/features/credit-notes/hooks/useCreateNotaCredito";
import {
  CREDIT_NOTE_STAMP_BREAKDOWN_FIX,
  stampNotaCreditoErrorMessage,
} from "@/src/features/credit-notes/utils/creditNoteErrors";
import {
  CREDIT_NOTE_UNBALANCED_DRAFT_REASON,
  CREDIT_NOTE_UNBALANCED_EMITTED_REASON,
  getCreditNoteBreakdownBlockReason,
  isCreditNoteBreakdownBalanced,
} from "@/src/features/credit-notes/utils/creditNoteBreakdown";
import { canContinueFromInvoiceStep, isEmitConfirmationValid } from "@/src/features/credit-notes/utils/creditNoteWizard";
import { resolveSelectedCuenta } from "@/src/utils/documentSelection";

/**
 * EC-1012: alta de nota de crédito con subtotal e impuestos capturados y el
 * total como su suma (nucleo-erp#1549), y las notas anteriores que no cuadran.
 */

const httpError = (status: number, data: unknown): AxiosError => {
  const config = { headers: new AxiosHeaders() };
  const response = { status, statusText: "", headers: {}, config, data } as AxiosResponse;
  return new AxiosError("Request failed", "ERR_BAD_REQUEST", config, undefined, response);
};

const CUENTA = {
  factura_id: 102,
  cliente: 7,
  factura_folio: "F-00094",
  moneda_codigo: "MXN",
  saldo: "1000.00",
};

const values = (overrides: Partial<NotaCreditoFormValues> = {}): NotaCreditoFormValues => ({
  ...createNotaCreditoForm(CUENTA),
  subtotal: "100.00",
  impuestos: "16.00",
  ...overrides,
});

const issuesOf = (data: NotaCreditoFormValues) => {
  const parsed = NotaCreditoFormSchema.safeParse(data);
  // El primer mensaje de cada ruta, como `useCreditNoteForm`.
  const issues: Record<string, string> = {};
  if (!parsed.success) {
    for (const issue of parsed.error.issues) issues[issue.path.join(".")] ??= issue.message;
  }
  return issues;
};

test.describe("suma en centavos", () => {
  test("0.10 + 0.20 = 0.30, sin error de flotantes", () => {
    expect(sumMoneyCents(["0.10", "0.20"])).toBe(30);
    expect(sumMoneyCents(["100.1", "16.02"])).toBe(11612);
    expect(sumMoneyCents([])).toBe(0);
  });

  test("un sumando inválido o vacío no da total", () => {
    expect(sumMoneyCents(["10", ""])).toBeNull();
    expect(sumMoneyCents(["10", "1.234"])).toBeNull();
    expect(sumMoneyCents(["10", null])).toBeNull();
  });

  test("el total de la nota es subtotal + impuestos", () => {
    expect(notaCreditoTotalCents({ subtotal: "0.10", impuestos: "0.20" })).toBe(30);
    expect(notaCreditoTotal({ subtotal: "100", impuestos: "16" })).toBe("116.00");
    expect(notaCreditoTotal({ subtotal: "100", impuestos: "" })).toBeNull();
  });

  test("la captura a medias no borra el total que se ve", () => {
    expect(notaCreditoTotal({ subtotal: "100.", impuestos: ".5" })).toBe("100.50");
    expect(notaCreditoTotal({ subtotal: "100.", impuestos: "16" })).toBe("116.00");
    // El esquema la sigue rechazando al enviar; el payload solo ve valores completos.
    const issues = issuesOf(values({ subtotal: "100.", impuestos: ".5" }));
    expect(issues.subtotal).toMatch(/2 decimales/);
    expect(issues.impuestos).toMatch(/2 decimales/);
  });
});

test.describe("esquema del Paso 2", () => {
  test("se siembra con la factura y sin importes", () => {
    const empty = createNotaCreditoForm(CUENTA);
    expect(empty).toMatchObject({
      factura: 102,
      cliente: 7,
      factura_folio: "F-00094",
      cxc_saldo: "1000.00",
      subtotal: "",
      impuestos: "",
      estatus: "Borrador",
      nota_credito_detalles: [],
    });
    expect("total" in empty).toBe(false);
  });

  test("subtotal e impuestos son requeridos, también en borrador", () => {
    const issues = issuesOf(createNotaCreditoForm(CUENTA));
    expect(issues.subtotal).toBe("Captura el subtotal");
    expect(issues.impuestos).toBe("Captura los impuestos (0 si no lleva)");
    expect(issuesOf(values({ subtotal: "1.234" })).subtotal).toMatch(/2 decimales/);
  });

  test("un borrador en cero se guarda; emitirlo no", () => {
    const zero = values({ subtotal: "0", impuestos: "0" });
    expect(issuesOf(zero)).toEqual({});
    expect(issuesOf({ ...zero, estatus: "Emitida" }).total).toBe(TOTAL_CERO_MESSAGE);
  });

  test("al emitir, el techo es el saldo y se juzga con la suma", () => {
    expect(issuesOf(values({ estatus: "Emitida", subtotal: "900", impuestos: "100" }))).toEqual({});
    expect(
      issuesOf(values({ estatus: "Emitida", subtotal: "900", impuestos: "100.01" })).total,
    ).toMatch(/no puede superar el saldo/);
    // Un borrador no se mide contra el saldo.
    expect(issuesOf(values({ subtotal: "900", impuestos: "100.01" }))).toEqual({});
  });
});

test.describe("payload del alta", () => {
  test("el total enviado es exactamente subtotal + impuestos", () => {
    const payload = buildNotaCreditoPayload(values({ subtotal: "100.1", impuestos: "16.02" }));
    expect(payload).toMatchObject({ subtotal: "100.10", impuestos: "16.02", total: "116.12" });
    const sum = sumMoneyCents([payload.subtotal, payload.impuestos]);
    expect(sumMoneyCents([payload.total])).toBe(sum);
  });

  test("sin pasar por flotantes y con los campos del contrato", () => {
    const payload = buildNotaCreditoPayload(
      values({ subtotal: "0.10", impuestos: "0.20", estatus: "Emitida", folio: " nc-1 " }),
    );
    expect(payload).toEqual({
      factura: 102,
      cliente: 7,
      folio: "NC-1",
      motivo: null,
      subtotal: "0.10",
      impuestos: "0.20",
      total: "0.30",
      estatus: "Emitida",
      observaciones: null,
      nota_credito_detalles: [],
    });
  });

  test("los conceptos no cambian los importes de la nota", () => {
    const payload = buildNotaCreditoPayload(
      values({
        nota_credito_detalles: [
          {
            factura_detalle: 5,
            producto_nombre: "PLAYERA",
            cantidad_facturada: "10",
            total_facturado: "1160.00",
            cantidad: "10",
            precio_unitario: "100",
            impuesto: "160",
            subtotal: "1000",
            total: "1160",
          },
        ],
      }),
    );
    expect(payload).toMatchObject({ subtotal: "100.00", impuestos: "16.00", total: "116.00" });
    expect(payload.nota_credito_detalles[0]).toMatchObject({ subtotal: "1000.00", total: "1160.00" });
  });
});

test.describe("error del desglose (nucleo-erp#1549)", () => {
  const MESSAGE = "subtotal (0.00) + impuestos (0.00) debe ser igual a total (116.00).";

  test("en el alta, como lista o como texto, se pinta bajo el total", () => {
    for (const total of [[MESSAGE], MESSAGE]) {
      const parsed = parseNotaCreditoError(httpError(400, { total }));
      expect(parsed.fieldErrors.total).toBe(MESSAGE);
      expect(parsed.messages).toEqual([MESSAGE]);
      expect(parsed.stampFailed).toBeUndefined();
    }
  });

  test("en timbrar/, como lista o como texto, con la salida", () => {
    for (const total of [[MESSAGE], MESSAGE]) {
      expect(stampNotaCreditoErrorMessage(httpError(400, { total }))).toBe(
        `${MESSAGE} ${CREDIT_NOTE_STAMP_BREAKDOWN_FIX}`,
      );
    }
    // Un rechazo de Facturama sigue mostrándose tal cual.
    expect(stampNotaCreditoErrorMessage(httpError(400, { cfdi: ["RFC inválido"] }))).toBe(
      "RFC inválido",
    );
  });
});

test.describe("notas anteriores que no cuadran", () => {
  const nota = (overrides: Record<string, unknown> = {}) => ({
    estatus: "Borrador" as const,
    subtotal: "0.00",
    impuestos: "0.00",
    total: "116.00",
    cfdi_uuid: null,
    cfdi_pendiente: false,
    ...overrides,
  });

  test("misma tolerancia que el backend (±0.01)", () => {
    expect(isCreditNoteBreakdownBalanced({ subtotal: "100.00", impuestos: "16.00", total: "116.00" })).toBe(true);
    expect(isCreditNoteBreakdownBalanced({ subtotal: "100.00", impuestos: "16.00", total: "116.01" })).toBe(true);
    expect(isCreditNoteBreakdownBalanced({ subtotal: "100.00", impuestos: "16.00", total: "115.99" })).toBe(true);
    expect(isCreditNoteBreakdownBalanced({ subtotal: "100.00", impuestos: "16.00", total: "116.02" })).toBe(false);
    expect(isCreditNoteBreakdownBalanced({ subtotal: "0.00", impuestos: "0.00", total: "0.00" })).toBe(true);
  });

  test("un borrador descuadrado no se emite: eliminar y recrear", () => {
    expect(getCreditNoteBreakdownBlockReason(nota())).toBe(CREDIT_NOTE_UNBALANCED_DRAFT_REASON);
    expect(CREDIT_NOTE_UNBALANCED_DRAFT_REASON).toMatch(/Elimina el borrador/);
    expect(getCreditNoteBreakdownBlockReason(nota({ subtotal: "100.00", impuestos: "16.00" }))).toBeNull();
  });

  test("una emitida sin timbrar descuadrada no se timbra: cancelar y emitir otra", () => {
    expect(getCreditNoteBreakdownBlockReason(nota({ estatus: "Emitida" }))).toBe(
      CREDIT_NOTE_UNBALANCED_EMITTED_REASON,
    );
    expect(CREDIT_NOTE_UNBALANCED_EMITTED_REASON).toMatch(/Cancélala y emite una nueva/);
  });

  test("timbrada, pendiente o cancelada: no hay acción que bloquear", () => {
    expect(getCreditNoteBreakdownBlockReason(nota({ estatus: "Emitida", cfdi_uuid: "UUID" }))).toBeNull();
    expect(getCreditNoteBreakdownBlockReason(nota({ estatus: "Emitida", cfdi_pendiente: true }))).toBeNull();
    expect(getCreditNoteBreakdownBlockReason(nota({ estatus: "Cancelada" }))).toBeNull();
  });
});

test.describe("asistente: Paso 1 → Paso 2", () => {
  const fila = { factura_id: 102, saldo: "1000.00" };
  const base = { cuenta: fila, listError: false, selectionBlockReason: null, draftBlockReason: null };

  test("avanza con la fila vigente, elegible y que admite el borrador", () => {
    expect(canContinueFromInvoiceStep(base)).toBe(true);
    expect(canContinueFromInvoiceStep({ ...base, selectionBlockReason: "CFDI cancelado" })).toBe(false);
    expect(canContinueFromInvoiceStep({ ...base, draftBlockReason: "Factura eliminada" })).toBe(false);
  });

  test("no avanza si la lista falló o la elegida ya no está en ella", () => {
    expect(canContinueFromInvoiceStep({ ...base, listError: true })).toBe(false);
    expect(canContinueFromInvoiceStep({ ...base, cuenta: null })).toBe(false);
  });

  test("la elegida se resuelve contra la lista vigente por factura", () => {
    const vigente = { factura_id: 102, saldo: "900.00" };
    expect(resolveSelectedCuenta([{ factura_id: 7, saldo: "1.00" }, vigente], 102)).toBe(vigente);
    expect(resolveSelectedCuenta([{ factura_id: 7, saldo: "1.00" }], 102)).toBeNull();
    expect(resolveSelectedCuenta([vigente], null)).toBeNull();
  });
});

test.describe("confirmación de Emitir nota (EC-1110)", () => {
  test("si emitir se bloquea con ella abierta, ni sigue abierta ni envía", () => {
    expect(isEmitConfirmationValid({ requested: true, emitDisabled: false })).toBe(true);
    expect(isEmitConfirmationValid({ requested: true, emitDisabled: true })).toBe(false);
    expect(isEmitConfirmationValid({ requested: false, emitDisabled: false })).toBe(false);
  });
});
