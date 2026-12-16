import { expect, test } from "@playwright/test";
import {
  canCancelCobroRep,
  getCobroRepNotCancellableMessage,
  isCobroRepCancellable,
} from "@/src/features/collections/utils/cobroRepCancellation";
import {
  COBRO_CANCEL_BLOCKED_BY_CANCELLED_INVOICE_MESSAGE,
  COBRO_CANCEL_BLOCKED_BY_PENDING_CANCELLABLE_REP_MESSAGE,
  COBRO_CANCEL_BLOCKED_BY_PENDING_REP_MESSAGE,
  COBRO_CANCEL_BLOCKED_BY_REP_MESSAGE,
  COBRO_CANCEL_BLOCKED_BY_REQUESTED_REP_CANCELLATION_MESSAGE,
  COBRO_CANCEL_BLOCKED_BY_STATUS_MESSAGE,
  COBRO_CANCEL_BLOCKED_BY_UNAVAILABLE_CXC_MESSAGE,
  COBRO_CANCEL_BLOCKED_BY_UNCANCELLABLE_REP_MESSAGE,
  getCobroCancelBlockReason,
} from "@/src/features/collections/utils/cobroCancellation";
import {
  COBRO_REP_PENDING_CANCELLABLE_MESSAGE,
  COBRO_REP_PENDING_MESSAGE,
  getCobroRepPendingMessage,
} from "@/src/features/collections/utils/cobroRepStamping";
import type { Cobro } from "@/src/features/collections/interfaces/collection.interface";
import type { PermissionContext } from "@/src/interfaces/permission-context.interface";
import { cobroRow } from "./support/cobroFixture";

/**
 * EC-1126: `cancelar-rep/` solo exige `rep_facturama_id` (nucleo-erp#622), así
 * que un timbrado sin confirmar con id de Facturama y sin UUID se cancela desde
 * la pantalla.
 */

const UUID = "BC05D346-0000-4000-8000-000000000004";
const cancelador = {
  role: "user",
  permissions: ["E-FIN-FACTURAS", "CANCELAR-FIN-COBROS"],
} as unknown as PermissionContext;

test.describe("cuándo se puede cancelar el REP", () => {
  test("basta el id de Facturama, haya o no UUID; sin él no", () => {
    expect(isCobroRepCancellable(cobroRow({ rep_uuid: UUID, rep_facturama_id: "fm-1" }))).toBe(true);
    expect(isCobroRepCancellable(cobroRow({ rep_uuid: null, rep_facturama_id: "fm-1" }))).toBe(true);
    expect(isCobroRepCancellable(cobroRow({ rep_uuid: UUID, rep_facturama_id: null }))).toBe(false);
    expect(isCobroRepCancellable(cobroRow({ rep_uuid: null, rep_facturama_id: null }))).toBe(false);
  });

  test("se ofrece con los mismos permisos aunque falte el UUID", () => {
    const pendiente = cobroRow({ rep_pendiente: true, rep_facturama_id: "fm-1" });
    expect(canCancelCobroRep(pendiente, cancelador)).toBe(true);
    expect(canCancelCobroRep(pendiente, { role: "user", permissions: ["E-FIN-FACTURAS"] } as unknown as PermissionContext)).toBe(
      false,
    );
  });
});

test.describe("por qué no se puede cancelar el REP", () => {
  test("con UUID sin id de Facturama, a soporte", () => {
    expect(getCobroRepNotCancellableMessage(cobroRow({ rep_uuid: UUID }))).toContain("no tiene el id de Facturama");
  });

  test("timbrado sin confirmar y sin id: a soporte, no «ya no hay REP»", () => {
    const message = getCobroRepNotCancellableMessage(cobroRow({ rep_pendiente: true }));
    expect(message).toContain("contacta a soporte");
    expect(message).not.toContain("ya no tiene");
  });

  test("sin nada, ya no hay REP que cancelar", () => {
    expect(getCobroRepNotCancellableMessage(cobroRow())).toBe("El cobro COB-00001 ya no tiene un REP que cancelar.");
  });
});

test.describe("nota del timbrado pendiente", () => {
  test("con id de Facturama remite a «Cancelar REP»; sin él, a soporte", () => {
    expect(getCobroRepPendingMessage({ rep_facturama_id: "fm-1" })).toBe(COBRO_REP_PENDING_CANCELLABLE_MESSAGE);
    expect(COBRO_REP_PENDING_CANCELLABLE_MESSAGE).toContain("Cancelar REP");
    expect(getCobroRepPendingMessage({ rep_facturama_id: null })).toBe(COBRO_REP_PENDING_MESSAGE);
  });
});

test.describe("motivo que bloquea «Cancelar cobro»", () => {
  const cxcIndex = new Map([[28, { estatus: "Pendiente" as const }]]);
  const reason = (values: Partial<Cobro>, index: typeof cxcIndex | null = cxcIndex) =>
    getCobroCancelBlockReason(cobroRow(values), index as never);

  test("estatus no cancelable", () => {
    expect(reason({ estatus: "Cancelado" })).toBe(COBRO_CANCEL_BLOCKED_BY_STATUS_MESSAGE);
  });

  test("REP con UUID: «Cancelar REP» con id de Facturama, soporte sin él", () => {
    expect(reason({ rep_uuid: UUID, rep_facturama_id: "fm-1" })).toBe(COBRO_CANCEL_BLOCKED_BY_REP_MESSAGE);
    expect(reason({ rep_uuid: UUID, rep_facturama_id: null })).toBe(COBRO_CANCEL_BLOCKED_BY_UNCANCELLABLE_REP_MESSAGE);
  });

  test("REP con UUID y la cancelación ya solicitada: esperar al receptor, no pedirla de nuevo", () => {
    expect(reason({ rep_uuid: UUID, rep_facturama_id: "fm-1", rep_cancelacion_solicitada: true })).toBe(
      COBRO_CANCEL_BLOCKED_BY_REQUESTED_REP_CANCELLATION_MESSAGE,
    );
    // Sin id de Facturama no se puede volver a cancelar desde aquí: sigue a soporte.
    expect(reason({ rep_uuid: UUID, rep_facturama_id: null, rep_cancelacion_solicitada: true })).toBe(
      COBRO_CANCEL_BLOCKED_BY_UNCANCELLABLE_REP_MESSAGE,
    );
  });

  test("timbrado pendiente: «Cancelar REP» con id de Facturama, soporte sin él", () => {
    expect(reason({ rep_pendiente: true, rep_facturama_id: "fm-1" })).toBe(
      COBRO_CANCEL_BLOCKED_BY_PENDING_CANCELLABLE_REP_MESSAGE,
    );
    expect(COBRO_CANCEL_BLOCKED_BY_PENDING_CANCELLABLE_REP_MESSAGE).toContain("Cancelar REP");
    expect(reason({ rep_pendiente: true, rep_facturama_id: null })).toBe(COBRO_CANCEL_BLOCKED_BY_PENDING_REP_MESSAGE);
  });

  test("timbrado pendiente con la cancelación ya solicitada: esperar al receptor, no pedirla de nuevo", () => {
    expect(reason({ rep_pendiente: true, rep_facturama_id: "fm-1", rep_cancelacion_solicitada: true })).toBe(
      COBRO_CANCEL_BLOCKED_BY_REQUESTED_REP_CANCELLATION_MESSAGE,
    );
    // Sin id de Facturama la solicitud no apunta a ningún REP: sigue a soporte.
    expect(reason({ rep_pendiente: true, rep_facturama_id: null, rep_cancelacion_solicitada: true })).toBe(
      COBRO_CANCEL_BLOCKED_BY_PENDING_REP_MESSAGE,
    );
  });

  test("sin REP, deciden las CxC", () => {
    expect(reason({}, null)).toBe(COBRO_CANCEL_BLOCKED_BY_UNAVAILABLE_CXC_MESSAGE);
    expect(reason({}, new Map([[28, { estatus: "Cancelada" as const }]]) as never)).toBe(
      COBRO_CANCEL_BLOCKED_BY_CANCELLED_INVOICE_MESSAGE,
    );
    expect(reason({})).toBeNull();
  });
});
