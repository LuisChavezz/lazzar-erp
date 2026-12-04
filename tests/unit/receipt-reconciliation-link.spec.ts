import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import {
  reconciliationCandidate,
  reconciliationEntryProblem,
  reconciliationLinkRejection,
  reconciliationOfferQueryParams,
  reconciliationOfferTarget,
  reconciliationOnboardingParams,
  resolveLinkedReconciliation,
} from "@/src/features/receipts/utils/receiptReconciliationLink";
import { receiptOnboardingQueryParams } from "@/src/features/receipts/utils/receiptOnboardingParams";
import {
  receiptWithReconciliationHref,
  rfidReconciliationActions,
} from "@/src/features/rfid-reconciliations/constants/rfidReconciliations";
import type {
  ReceiptOnboardingProductionOrder,
  ReceiptOnboardingPurchaseOrder,
  ReceiptOnboardingSalidaMaquila,
  ReceiptOnboardingSearch,
} from "@/src/features/receipts/interfaces/receipt-onboarding.interface";

/** EC-985: encuadre RFID aceptado ligado a la recepción en Nueva Recepción. */

const oc = { id: 10 } as ReceiptOnboardingPurchaseOrder;
const op = { id: 82 } as ReceiptOnboardingProductionOrder;
const sm = { id: 26, op_id: 82 } as ReceiptOnboardingSalidaMaquila;

const error400 = (data: unknown) =>
  new AxiosError("400", "ERR_BAD_REQUEST", undefined, undefined, {
    status: 400,
    statusText: "Bad Request",
    headers: {},
    config: { headers: new AxiosHeaders() },
    data,
  });

test.describe("dónde se buscan encuadres", () => {
  test("OC y OP directa con almacén", () => {
    expect(reconciliationOfferTarget({ type: "compra", order: oc }, 3)).toEqual({ tipo: "OC", ordenId: 10, almacen: 3 });
    expect(reconciliationOfferTarget({ type: "produccion", order: op, salidaMaquila: null }, 3)).toEqual({
      tipo: "OP",
      ordenId: 82,
      almacen: 3,
    });
  });

  test("sin almacén o con SM (de OP o de OB/OR), no", () => {
    expect(reconciliationOfferTarget({ type: "compra", order: oc }, 0)).toBeNull();
    expect(reconciliationOfferTarget({ type: "produccion", order: op, salidaMaquila: sm }, 3)).toBeNull();
    expect(reconciliationOfferTarget({ type: "salida-maquila", salidaMaquila: sm }, 3)).toBeNull();
  });

  test("filtros: aceptados, sin recepción, orden y almacén", () => {
    expect(reconciliationOfferQueryParams({ tipo: "OC", ordenId: 10, almacen: 3 })).toMatchObject({
      estatus: "ACEPTADO",
      orden_compra: 10,
      almacen: 3,
      sin_recepcion: "true",
    });
    const deOp = reconciliationOfferQueryParams({ tipo: "OP", ordenId: 82, almacen: 3 });
    expect(deOp).toMatchObject({ op: 82 });
    expect("orden_compra" in deOp).toBe(false);
    expect(typeof deOp.limit).toBe("number");
  });
});

test.describe("encuadre ligado según lo elegido", () => {
  const offers = [{ id: 1 }, { id: 2 }];
  test("sin elegir: solo si hay exactamente uno", () => {
    expect(resolveLinkedReconciliation(undefined, [{ id: 1 }])).toEqual({ id: 1 });
    expect(resolveLinkedReconciliation(undefined, offers)).toBeNull();
    expect(resolveLinkedReconciliation(undefined, [])).toBeNull();
  });
  test("elegido: ese, si sigue ofrecido", () => {
    expect(resolveLinkedReconciliation(2, offers)).toEqual({ id: 2 });
    expect(resolveLinkedReconciliation(9, offers)).toBeNull();
  });
  test("quitado: ninguno aunque haya uno solo", () => {
    expect(resolveLinkedReconciliation(null, [{ id: 1 }])).toBeNull();
  });
});

test.describe("rechazo del encuadre al registrar", () => {
  test("400 en encuadre_rfid: su mensaje", () => {
    expect(reconciliationLinkRejection(error400({ encuadre_rfid: ["El encuadre ya está ligado a otra recepción."] }))).toBe(
      "El encuadre ya está ligado a otra recepción.",
    );
  });
  test("otro error: null", () => {
    expect(reconciliationLinkRejection(error400({ detalle: { "0": { cantidad_recibida: ["Excede la cantidad pendiente por recibir."] } } }))).toBeNull();
    expect(reconciliationLinkRejection(new Error("x"))).toBeNull();
  });
});

test.describe("entrada desde el aviso de aceptado", () => {
  test("la orden del encuadre va al onboarding por id", () => {
    expect(reconciliationOnboardingParams({ tipo_origen: "OC", orden_compra: 10, op: null })).toEqual({
      q: "",
      tipoCompra: null,
      ordenCompraId: 10,
    });
    const params = reconciliationOnboardingParams({ tipo_origen: "OP", orden_compra: null, op: 82 });
    expect(params).toEqual({ q: "", tipoCompra: null, ordenProduccionId: 82 });
    expect(receiptOnboardingQueryParams(params!)).toEqual({ orden_produccion_id: 82 });
  });

  test("candidato: la orden si sigue recibible, como OP directa", () => {
    const busqueda = { ordenes_compra: [oc], ordenes_produccion: [op] } as ReceiptOnboardingSearch;
    expect(reconciliationCandidate({ tipo_origen: "OC", orden_compra: 10, op: null }, busqueda)).toEqual({
      type: "compra",
      order: oc,
    });
    expect(reconciliationCandidate({ tipo_origen: "OP", orden_compra: null, op: 82 }, busqueda)).toEqual({
      type: "produccion",
      order: op,
      salidaMaquila: null,
    });
    expect(reconciliationCandidate({ tipo_origen: "OP", orden_compra: null, op: 99 }, busqueda)).toBeNull();
  });

  test("solo se liga uno aceptado y sin recepción", () => {
    expect(reconciliationEntryProblem({ estatus: "ACEPTADO", recepcion: null, recepcion_folio: null })).toBeNull();
    expect(reconciliationEntryProblem({ estatus: "ACEPTADO", recepcion: 5, recepcion_folio: "RC-1-5" })).toContain("RC-1-5");
    expect(reconciliationEntryProblem({ estatus: "PENDIENTE", recepcion: null, recepcion_folio: null })).not.toBeNull();
    expect(reconciliationEntryProblem({ estatus: "CANCELADO", recepcion: null, recepcion_folio: null })).not.toBeNull();
  });

  test("enlace del aviso", () => {
    expect(receiptWithReconciliationHref(12)).toBe("/wms/receipts?encuadre=12");
  });
});

test("un encuadre ligado a una recepción no se cancela", () => {
  expect(rfidReconciliationActions("ACEPTADO", 5).canCancel).toBe(false);
  expect(rfidReconciliationActions("ACEPTADO", null).canCancel).toBe(true);
});
