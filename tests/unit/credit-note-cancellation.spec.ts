import { expect, test } from "@playwright/test";
import { SAT_CANCEL_MOTIVE_LOCKED_SINCE_OPENED_MESSAGE } from "@/src/constants/satCancelMotives";
import type { NotaCredito } from "@/src/features/credit-notes/interfaces/credit-note.interface";
import {
  CREDIT_NOTE_CANCEL_ALREADY_REQUESTED_MESSAGE,
  CREDIT_NOTE_CANCEL_ERP_ONLY_MESSAGE,
  CREDIT_NOTE_CANCEL_SAT_FIRST_MESSAGE,
  CREDIT_NOTE_CFDI_CANCELLATION_REQUESTED_LABEL,
  CREDIT_NOTE_CFDI_CANCELLED_LABEL,
  CREDIT_NOTE_CFDI_STATE_UPDATED_MESSAGE,
  CREDIT_NOTE_CFDI_VALID_LABEL,
  CREDIT_NOTE_REQUESTED_SINCE_OPENED_MESSAGE,
  CREDIT_NOTE_STAMPED_SINCE_OPENED_MESSAGE,
  cancelledCreditNoteCfdiNotCancellableMessage,
  creditNoteCancelReconfirmNotice,
  creditNoteNotCancellableMessage,
  getCancelledCreditNoteCfdiBlock,
  getCreditNoteCancelCfdiNotice,
  getCreditNoteCfdiCancellationStatus,
  getCreditNoteLockedSatCancelMotive,
  isCancelledCreditNoteCfdiCancellable,
  isCancelledCreditNoteCfdiOffered,
  isCreditNoteCancellable,
  resolveCreditNoteCancelMotivoSat,
  willCreditNoteCancelReachSat,
} from "@/src/features/credit-notes/utils/creditNoteCancellation";
import {
  CREDIT_NOTE_CANCEL_BLOCKED_BY_PENDING_STAMP_MESSAGE,
  getCreditNoteCancelBlockReason,
} from "@/src/features/credit-notes/utils/creditNoteStamping";
import { creditNoteCancelNeedsConfirmation } from "@/src/features/credit-notes/hooks/useCancelNotaCredito";
import { getInvoiceLockedSatCancelMotive } from "@/src/features/invoicing/utils/invoiceCancellation";

/**
 * EC-1105: reglas de la cancelación de una nota de crédito ante el SAT
 * (nucleo-erp#1885). `cancelar/` cancela primero el CFDI de egreso vigente con
 * `motivo_sat` (02/03) y, sobre una nota ya `Cancelada` con el CFDI vigente,
 * solo cancela el CFDI. Corren con `npm run test:unit`.
 */

const UUID = "11111111-2222-3333-4444-555555555555";

const nota = (overrides: Partial<NotaCredito> = {}): NotaCredito => ({
  id: 7,
  factura: 100,
  cliente: 5,
  cliente_nombre: "ACME",
  factura_folio: "F-1",
  fecha_emision: "2026-12-01",
  folio: "NC-7",
  motivo: null,
  subtotal: "100.00",
  impuestos: "16.00",
  total: "116.00",
  estatus: "Emitida",
  observaciones: null,
  created_at: null,
  updated_at: null,
  cfdi_uuid: null,
  facturama_id: null,
  cfdi_fecha_timbrado: null,
  cfdi_pendiente: false,
  cfdi_pendiente_desde: null,
  cfdi_cancelado: false,
  cfdi_cancelacion_solicitada: false,
  cfdi_cancelacion_motivo: null,
  cfdi_cancelacion_en_curso_desde: null,
  nota_credito_detalles: [],
  ...overrides,
});

const canWrite = { canWrite: true, isSessionLoading: false };
const readOnly = { canWrite: false, isSessionLoading: false };
const loading = { canWrite: false, isSessionLoading: true };

test.describe("Cancelar nota", () => {
  test("una nota timbrada ya NO se bloquea; el timbrado pendiente sí", () => {
    expect(getCreditNoteCancelBlockReason(nota({ cfdi_uuid: UUID }))).toBeNull();
    expect(getCreditNoteCancelBlockReason(nota())).toBeNull();
    expect(getCreditNoteCancelBlockReason(nota({ cfdi_pendiente: true }))).toBe(
      CREDIT_NOTE_CANCEL_BLOCKED_BY_PENDING_STAMP_MESSAGE,
    );
  });

  test("se ofrece sobre Borrador y Emitida, no sobre Cancelada", () => {
    expect(isCreditNoteCancellable(nota({ estatus: "Borrador" }))).toBe(true);
    expect(isCreditNoteCancellable(nota({ estatus: "Emitida" }))).toBe(true);
    expect(isCreditNoteCancellable(nota({ estatus: "Cancelada" }))).toBe(false);
  });

  test("va al SAT solo con un CFDI vigente", () => {
    expect(willCreditNoteCancelReachSat(nota({ cfdi_uuid: UUID }))).toBe(true);
    expect(willCreditNoteCancelReachSat(nota({ cfdi_uuid: UUID, cfdi_cancelado: true }))).toBe(false);
    expect(willCreditNoteCancelReachSat(nota())).toBe(false);
    // Sin flags (abierto solo con id y folio) no promete el SAT.
    expect(willCreditNoteCancelReachSat({})).toBe(false);
  });

  test("un solo aviso del CFDI según su estado", () => {
    expect(getCreditNoteCancelCfdiNotice(nota())).toBeNull();
    expect(getCreditNoteCancelCfdiNotice(nota({ cfdi_uuid: UUID }))).toBe(CREDIT_NOTE_CANCEL_SAT_FIRST_MESSAGE);
    expect(getCreditNoteCancelCfdiNotice(nota({ cfdi_uuid: UUID, cfdi_cancelacion_solicitada: true }))).toBe(
      CREDIT_NOTE_CANCEL_ALREADY_REQUESTED_MESSAGE,
    );
    expect(getCreditNoteCancelCfdiNotice(nota({ cfdi_uuid: UUID, cfdi_cancelado: true }))).toBe(
      CREDIT_NOTE_CANCEL_ERP_ONLY_MESSAGE,
    );
  });

  test("por qué el precheck no manda el POST", () => {
    expect(creditNoteNotCancellableMessage(nota({ estatus: "Cancelada" }))).toBe(
      "La nota NC-7 ya estaba cancelada; no se guardó el motivo.",
    );
    expect(
      creditNoteNotCancellableMessage(nota({ estatus: "Cancelada", cfdi_uuid: UUID, cfdi_cancelado: false })),
    ).toContain("Cancelar CFDI ante el SAT");
    expect(creditNoteNotCancellableMessage(nota({ cfdi_pendiente: true }))).toBe(
      CREDIT_NOTE_CANCEL_BLOCKED_BY_PENDING_STAMP_MESSAGE,
    );
  });
});

test.describe("motivo SAT fijo", () => {
  test("libre sin solicitud ni intento en curso", () => {
    expect(getCreditNoteLockedSatCancelMotive(nota({ cfdi_cancelacion_motivo: "03" }))).toBeNull();
  });

  test("fijo con la cancelación solicitada o un intento sin respuesta", () => {
    expect(
      getCreditNoteLockedSatCancelMotive(nota({ cfdi_cancelacion_solicitada: true, cfdi_cancelacion_motivo: "03" })),
    ).toBe("03");
    expect(
      getCreditNoteLockedSatCancelMotive(
        nota({ cfdi_cancelacion_en_curso_desde: "2026-12-15T10:00:00-06:00", cfdi_cancelacion_motivo: "02" }),
      ),
    ).toBe("02");
    // Sin motivo guardado cuenta como 02, como el backend.
    expect(getCreditNoteLockedSatCancelMotive(nota({ cfdi_cancelacion_solicitada: true }))).toBe("02");
  });

  test("misma regla que la factura", () => {
    for (const flags of [
      {},
      { cfdi_cancelacion_solicitada: true, cfdi_cancelacion_motivo: "03" },
      { cfdi_cancelacion_en_curso_desde: "2026-12-15T10:00:00Z", cfdi_cancelacion_motivo: null },
      { cfdi_cancelacion_solicitada: true, cfdi_cancelacion_motivo: "99" },
    ]) {
      expect(getCreditNoteLockedSatCancelMotive(flags)).toBe(getInvoiceLockedSatCancelMotive(flags));
    }
  });
});

test.describe("motivo SAT del diálogo", () => {
  test("sin CFDI vigente no va al SAT, aunque se haya elegido", () => {
    expect(resolveCreditNoteCancelMotivoSat(nota(), "02")).toEqual({
      reachesSat: false,
      locked: null,
      toSend: null,
      missing: false,
    });
    expect(resolveCreditNoteCancelMotivoSat(nota({ cfdi_uuid: UUID, cfdi_cancelado: true }), "03").toSend).toBeNull();
  });

  test("con CFDI vigente, obligatorio y sin valor por defecto", () => {
    expect(resolveCreditNoteCancelMotivoSat(nota({ cfdi_uuid: UUID }), null)).toEqual({
      reachesSat: true,
      locked: null,
      toSend: null,
      missing: true,
    });
    expect(resolveCreditNoteCancelMotivoSat(nota({ cfdi_uuid: UUID }), "03").toSend).toBe("03");
  });

  test("el motivo fijo gana sobre lo elegido", () => {
    const requested = nota({ cfdi_uuid: UUID, cfdi_cancelacion_solicitada: true, cfdi_cancelacion_motivo: "02" });
    expect(resolveCreditNoteCancelMotivoSat(requested, "03")).toEqual({
      reachesSat: true,
      locked: "02",
      toSend: "02",
      missing: false,
    });
    expect(resolveCreditNoteCancelMotivoSat(requested, null).missing).toBe(false);
  });
});

test.describe("reconfirmar con la nota fresca", () => {
  const shownPlain = { motivoSat: null, shownStamped: false, shownRequested: false };

  test("se timbró después de abrir: confirmar de nuevo", () => {
    expect(creditNoteCancelNeedsConfirmation(nota({ cfdi_uuid: UUID }), shownPlain)).toBe(true);
    expect(creditNoteCancelNeedsConfirmation(nota(), shownPlain)).toBe(false);
    // Su CFDI ya estaba cancelado: el backend se salta el SAT.
    expect(creditNoteCancelNeedsConfirmation(nota({ cfdi_uuid: UUID, cfdi_cancelado: true }), shownPlain)).toBe(false);
  });

  test("solicitada después de abrir, o motivo fijo en otro: confirmar de nuevo", () => {
    const shown = { motivoSat: "03" as const, shownStamped: true, shownRequested: false };
    expect(
      creditNoteCancelNeedsConfirmation(
        nota({ cfdi_uuid: UUID, cfdi_cancelacion_solicitada: true, cfdi_cancelacion_motivo: "03" }),
        shown,
      ),
    ).toBe(true);
    expect(
      creditNoteCancelNeedsConfirmation(
        nota({ cfdi_uuid: UUID, cfdi_cancelacion_en_curso_desde: "2026-12-15T10:00:00Z", cfdi_cancelacion_motivo: "02" }),
        shown,
      ),
    ).toBe(true);
    expect(creditNoteCancelNeedsConfirmation(nota({ cfdi_uuid: UUID }), shown)).toBe(false);
    expect(
      creditNoteCancelNeedsConfirmation(
        nota({ cfdi_uuid: UUID, cfdi_cancelacion_solicitada: true, cfdi_cancelacion_motivo: "03" }),
        { ...shown, shownRequested: true },
      ),
    ).toBe(false);
  });
});

test.describe("aviso al reconfirmar", () => {
  test("abierto sin conocer el CFDI: aviso neutro, no «se timbró»", () => {
    expect(
      creditNoteCancelReconfirmNotice({}, nota({ cfdi_uuid: UUID, cfdi_cancelacion_solicitada: true })),
    ).toBe(CREDIT_NOTE_CFDI_STATE_UPDATED_MESSAGE);
  });

  test("dice lo que cambió entre la nota mostrada y la fresca", () => {
    expect(creditNoteCancelReconfirmNotice(nota(), nota({ cfdi_uuid: UUID }))).toBe(
      CREDIT_NOTE_STAMPED_SINCE_OPENED_MESSAGE,
    );
    expect(
      creditNoteCancelReconfirmNotice(nota({ cfdi_uuid: UUID }), nota({ cfdi_uuid: UUID, cfdi_cancelacion_solicitada: true })),
    ).toBe(CREDIT_NOTE_REQUESTED_SINCE_OPENED_MESSAGE);
    expect(
      creditNoteCancelReconfirmNotice(
        nota({ cfdi_uuid: UUID }),
        nota({ cfdi_uuid: UUID, cfdi_cancelacion_en_curso_desde: "2026-12-15T10:00:00Z" }),
      ),
    ).toBe(SAT_CANCEL_MOTIVE_LOCKED_SINCE_OPENED_MESSAGE);
  });
});

test.describe("Cancelar CFDI ante el SAT de una nota ya cancelada", () => {
  const cancelled = (overrides: Partial<NotaCredito> = {}) =>
    nota({ estatus: "Cancelada", cfdi_uuid: UUID, ...overrides });

  test("se ofrece solo cancelada, timbrada y con el CFDI sin cancelar", () => {
    expect(isCancelledCreditNoteCfdiOffered(cancelled())).toBe(true);
    expect(isCancelledCreditNoteCfdiOffered(cancelled({ cfdi_cancelacion_solicitada: true }))).toBe(true);
    expect(isCancelledCreditNoteCfdiOffered(cancelled({ cfdi_cancelado: true }))).toBe(false);
    expect(isCancelledCreditNoteCfdiOffered(cancelled({ cfdi_uuid: null }))).toBe(false);
    expect(isCancelledCreditNoteCfdiOffered(nota({ cfdi_uuid: UUID }))).toBe(false);
    // Un flag desconocido no ofrece una acción irreversible.
    expect(isCancelledCreditNoteCfdiOffered(cancelled({ cfdi_cancelado: undefined }))).toBe(false);
  });

  test("nunca a la vez que «Cancelar nota»", () => {
    const row = cancelled();
    expect(isCreditNoteCancellable(row) && isCancelledCreditNoteCfdiOffered(row)).toBe(false);
  });

  test("con el timbrado pendiente se muestra pero no se ejecuta", () => {
    const pending = cancelled({ cfdi_pendiente: true });
    expect(isCancelledCreditNoteCfdiOffered(pending)).toBe(true);
    expect(isCancelledCreditNoteCfdiCancellable(pending)).toBe(false);
    expect(getCancelledCreditNoteCfdiBlock(pending, canWrite, "sin permiso")).toEqual({
      blocked: true,
      reason: CREDIT_NOTE_CANCEL_BLOCKED_BY_PENDING_STAMP_MESSAGE,
    });
  });

  test("sin E-FIN-FACTURAS: bloqueada con el motivo del permiso", () => {
    expect(getCancelledCreditNoteCfdiBlock(cancelled(), readOnly, "sin permiso")).toEqual({
      blocked: true,
      reason: "sin permiso",
    });
    expect(getCancelledCreditNoteCfdiBlock(cancelled(), canWrite, "sin permiso")).toEqual({
      blocked: false,
      reason: null,
    });
  });

  test("con la sesión cargando: bloqueada SIN el motivo del permiso", () => {
    expect(getCancelledCreditNoteCfdiBlock(cancelled(), loading, "sin permiso")).toEqual({
      blocked: true,
      reason: null,
    });
  });

  test("por qué el precheck no manda el POST", () => {
    expect(cancelledCreditNoteCfdiNotCancellableMessage(cancelled({ cfdi_cancelado: true }))).toBe(
      "El CFDI de la nota NC-7 ya estaba cancelado ante el SAT.",
    );
    expect(cancelledCreditNoteCfdiNotCancellableMessage(cancelled({ cfdi_pendiente: true }))).toBe(
      CREDIT_NOTE_CANCEL_BLOCKED_BY_PENDING_STAMP_MESSAGE,
    );
    expect(cancelledCreditNoteCfdiNotCancellableMessage(cancelled({ estatus: "Emitida" }))).toContain(
      "ya no está cancelada",
    );
  });
});

test.describe("estado de la cancelación en el detalle", () => {
  test("sin CFDI o vigente en una nota activa: nada", () => {
    expect(getCreditNoteCfdiCancellationStatus(nota())).toBeNull();
    expect(getCreditNoteCfdiCancellationStatus(nota({ cfdi_uuid: UUID }))).toBeNull();
  });

  test("cancelado, solicitado o vigente tras cancelar en el ERP", () => {
    expect(getCreditNoteCfdiCancellationStatus(nota({ cfdi_uuid: UUID, cfdi_cancelado: true }))?.label).toBe(
      CREDIT_NOTE_CFDI_CANCELLED_LABEL,
    );
    expect(
      getCreditNoteCfdiCancellationStatus(nota({ estatus: "Cancelada", cfdi_uuid: UUID, cfdi_cancelado: true }))?.hint,
    ).toBeNull();
    expect(
      getCreditNoteCfdiCancellationStatus(nota({ cfdi_uuid: UUID, cfdi_cancelacion_solicitada: true }))?.label,
    ).toBe(CREDIT_NOTE_CFDI_CANCELLATION_REQUESTED_LABEL);
    expect(getCreditNoteCfdiCancellationStatus(nota({ estatus: "Cancelada", cfdi_uuid: UUID }))?.label).toBe(
      CREDIT_NOTE_CFDI_VALID_LABEL,
    );
  });
});
