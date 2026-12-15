import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from "axios";
import { QueryClient } from "@tanstack/react-query";
import { v1_api } from "@/src/api/v1.api";
import { createNotaCredito } from "@/src/features/credit-notes/services/actions";
import { registerPendingInvoice } from "@/src/features/accounts-receivable/services/actions";
import {
  describeRegisterPendingInvoiceSubmission,
  registerPendingInvoiceErrorText,
} from "@/src/features/accounts-receivable/hooks/useRegisterPendingInvoice";
import {
  classifyNotaCreditoRetryError,
  notaCreditoRetryFailureMessage,
  parseNotaCreditoError,
  sendNotaCredito,
  type NotaCreditoSentMeta,
} from "@/src/features/credit-notes/hooks/useCreateNotaCredito";
import {
  CREDIT_NOTE_REJECTED_REPLAY_MESSAGE,
  CreditNoteCreateRejectedError,
  STAMP_FAILED_TOAST_DURATION_MS,
} from "@/src/features/credit-notes/utils/creditNoteErrors";
import type { NotaCredito } from "@/src/features/credit-notes/interfaces/credit-note.interface";
import { newIdempotencyKey } from "@/src/utils/idempotencyKey";
import {
  classifyPendingRetryError,
  pendingCreateCancelledMessage,
  pendingCreateNoticeText,
  pendingCreateUnconfirmedMessage,
} from "@/src/utils/pendingCreateOutcome";

/**
 * EC-1110: alta de nota de crédito y de factura pendiente por cobrar con
 * `Idempotency-Key` (nucleo-erp#1885). El backend guarda la clave con `201`
 * ANTES de timbrar, así que el reenvío de un alta que respondió `400` responde
 * `201` con la nota actual: lo que quedó se decide por `estatus`, `cfdi_uuid` y
 * `cfdi_pendiente`, nunca por el código HTTP.
 */

const httpError = (status: number, data: unknown, headers: Record<string, string> = {}) =>
  new AxiosError(String(status), "ERR_BAD_REQUEST", undefined, undefined, {
    status,
    statusText: "",
    headers: new AxiosHeaders(headers),
    config: { headers: new AxiosHeaders() },
    data,
  });

const RECHAZO = "Facturama rechazó el CFDI: Base por Rate debe ser igual al Total.";
const SIN_CONFIRMAR = "Facturama no confirmó el CFDI (timeout). Pudo generarse: usa conciliar-cfdi/.";
const EMITIDA = { estatus: "Emitida" as const, folio: "NC-9" };
const BORRADOR = { estatus: "Borrador" as const, folio: null };

const nota = (overrides: Partial<NotaCredito> = {}) =>
  ({
    id: 16,
    folio: "NC-9",
    estatus: "Emitida",
    cfdi_uuid: null,
    cfdi_pendiente: false,
    ...overrides,
  }) as NotaCredito;

/** Backend simulado de `v1_api`: cada llamada responde lo que diga `reply`. */
const sent: InternalAxiosRequestConfig[] = [];
let reply: (config: InternalAxiosRequestConfig) => { status: number; data: unknown } = () => ({
  status: 201,
  data: nota(),
});
let previousAdapter: typeof v1_api.defaults.adapter;

test.beforeAll(() => {
  previousAdapter = v1_api.defaults.adapter;
  v1_api.defaults.adapter = async (config) => {
    sent.push(config);
    const { status, data } = reply(config);
    const response = { data, status, statusText: "", headers: { "content-type": "application/json" }, config };
    if (status >= 400) throw new AxiosError(String(status), "ERR_BAD_REQUEST", config, undefined, response);
    return response;
  };
});
test.afterAll(() => {
  v1_api.defaults.adapter = previousAdapter;
});
test.beforeEach(() => {
  sent.length = 0;
});

test.describe("servicios: clave y cuerpo exactos", () => {
  const cases = [
    { name: "nota de crédito", url: "/finanzas/notas-credito/", send: createNotaCredito },
    {
      name: "factura pendiente por cobrar",
      url: "/finanzas/facturas/registrar-pendiente-cobro/",
      send: registerPendingInvoice,
    },
  ];
  for (const { name, url, send } of cases) {
    test(`${name}: el reenvío manda la MISMA clave UUID y los mismos bytes`, async () => {
      reply = () => ({ status: 201, data: { factura: { estatus: "Pendiente" }, cuenta_por_cobrar: null, poliza: null } });
      const submission = { key: newIdempotencyKey(), body: JSON.stringify({ total: "116.00", factura: 7 }) };
      await send(submission);
      await send(submission);
      expect(sent).toHaveLength(2);
      for (const config of sent) {
        expect(config.method).toBe("post");
        expect(config.url).toBe(url);
        expect(AxiosHeaders.from(config.headers).get("Idempotency-Key")).toBe(submission.key);
        expect(config.data).toBe(submission.body);
      }
    });
  }

  test("registrar-pendiente-cobro tolera `poliza: null` y su ausencia", async () => {
    reply = () => ({ status: 201, data: { factura: { id: 1 }, cuenta_por_cobrar: { id: 2 }, poliza: null } });
    expect((await registerPendingInvoice({ key: newIdempotencyKey(), body: "{}" })).poliza).toBeNull();
    reply = () => ({ status: 201, data: { factura: { id: 1 }, cuenta_por_cobrar: { id: 2 } } });
    expect((await registerPendingInvoice({ key: newIdempotencyKey(), body: "{}" })).poliza).toBeUndefined();
  });
});

test.describe("sendNotaCredito: se decide por el estatus, no por el 201", () => {
  test("un 201 con la nota Cancelada (reenvío tras el rechazo) se lanza como rechazo", async () => {
    reply = () => ({ status: 201, data: nota({ estatus: "Cancelada" }) });
    const error = await sendNotaCredito({ key: newIdempotencyKey(), body: "{}" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CreditNoteCreateRejectedError);
    expect((error as CreditNoteCreateRejectedError).nota.id).toBe(16);
  });

  test("Borrador, timbrada y pendiente son altas registradas", async () => {
    for (const data of [
      nota({ estatus: "Borrador" }),
      nota({ cfdi_uuid: "AAAA-1111" }),
      nota({ cfdi_pendiente: true }),
    ]) {
      reply = () => ({ status: 201, data });
      await expect(sendNotaCredito({ key: newIdempotencyKey(), body: "{}" })).resolves.toEqual(data);
    }
  });
});

test.describe("«Reintentar envío» de una nota: clasificación propia", () => {
  const classify = (error: unknown, meta: NotaCreditoSentMeta = EMITIDA) =>
    classifyNotaCreditoRetryError(new QueryClient(), error, meta);

  test("201 Cancelada: failed, con el texto del rechazo sin motivo", async () => {
    const error = new CreditNoteCreateRejectedError(nota({ estatus: "Cancelada" }));
    expect(await classify(error)).toEqual({ kind: "failed" });
    expect(notaCreditoRetryFailureMessage(error, EMITIDA)).toBe(CREDIT_NOTE_REJECTED_REPLAY_MESSAGE);
    expect(CREDIT_NOTE_REJECTED_REPLAY_MESSAGE).toBe(
      "Facturama rechazó el timbrado; el saldo no cambió. Corrige y vuelve a emitir.",
    );
  });

  test("400 con nota_credito Cancelada: failed, con el motivo del cfdi", async () => {
    const error = httpError(400, { cfdi: [RECHAZO], nota_credito: { id: 16, estatus: "Cancelada" } });
    expect(await classify(error)).toEqual({ kind: "failed" });
    const message = notaCreditoRetryFailureMessage(error, EMITIDA);
    expect(message).toContain("NC-9 quedó cancelada");
    expect(message).toContain(RECHAZO);
  });

  test("400 con nota_credito Emitida y el timbre pendiente en la nota fresca: resolved", async () => {
    reply = (config) => {
      expect(config.method).toBe("get");
      expect(config.url).toBe("/finanzas/notas-credito/16/");
      return { status: 200, data: nota({ cfdi_pendiente: true }) };
    };
    const error = httpError(400, { cfdi: [SIN_CONFIRMAR], nota_credito: { id: 16, estatus: "Emitida" } });
    const outcome = await classify(error);
    expect(outcome).toMatchObject({ kind: "resolved", duration: STAMP_FAILED_TOAST_DURATION_MS });
    expect(outcome?.kind === "resolved" && outcome.message).toContain("Conciliar con Facturama");
  });

  test("400 con nota_credito Emitida y ya timbrada (falló la póliza): resolved con su UUID", async () => {
    reply = () => ({ status: 200, data: nota({ cfdi_uuid: "AAAA-1111" }) });
    const error = httpError(400, { poliza: "No cuadra.", nota_credito: { id: 16, estatus: "Emitida" } });
    const outcome = await classify(error);
    expect(outcome?.kind).toBe("resolved");
    expect(outcome?.kind === "resolved" && outcome.message).toContain("UUID AAAA-1111");
  });

  test("400 con nota_credito Emitida que no se pudo releer: sigue pendiente", async () => {
    reply = () => ({ status: 500, data: "" });
    const error = httpError(400, { cfdi: [SIN_CONFIRMAR], nota_credito: { id: 16, estatus: "Emitida" } });
    expect((await classify(error))?.kind).toBe("pending");
  });

  test("409 registro_duplicado de una emisión: sigue pendiente (pudo salir tras guardar la nota)", async () => {
    const error = httpError(409, ["Otra operación registró este mismo dato."], { "x-error-code": "registro_duplicado" });
    expect((await classify(error))?.kind).toBe("pending");
    // En un borrador no hay timbre ni póliza después: la regla común, `failed`.
    expect(await classify(error, BORRADOR)).toBeUndefined();
    expect(classifyPendingRetryError(error, "nota de crédito")).toEqual({ kind: "failed" });
  });

  test("lo demás sigue la regla común: validación, 409 por X-Error-Code, red", async () => {
    const validation = httpError(400, { total: ["El total supera el saldo."] });
    expect(await classify(validation)).toBeUndefined();
    expect(classifyPendingRetryError(validation, "nota de crédito")).toEqual({ kind: "failed" });

    const deleted = httpError(409, { detail: "La nota de crédito registrada con este envío ya fue eliminada." }, {
      "x-error-code": "idempotency_conflict",
    });
    expect(await classify(deleted)).toBeUndefined();
    expect(classifyPendingRetryError(deleted, "nota de crédito")).toEqual({
      kind: "resolved",
      message: "La nota de crédito registrada con este envío ya fue eliminada.",
    });

    const busy = httpError(409, ["Otra operación está modificando estos registros en este momento. Intente de nuevo."], {
      "x-error-code": "operacion_concurrente",
    });
    expect(await classify(busy)).toBeUndefined();
    expect(classifyPendingRetryError(busy, "nota de crédito").kind).toBe("pending");

    expect(await classify(new AxiosError("Network Error", "ERR_NETWORK"))).toBeUndefined();
  });
});

test.describe("textos y códigos del alta pendiente", () => {
  test("registro_duplicado por X-Error-Code es failed para todos los documentos", () => {
    const error = httpError(409, ["Otra operación registró este mismo dato al mismo tiempo."], {
      "x-error-code": "registro_duplicado",
    });
    for (const documento of ["pago", "cobro", "factura", "surtido"] as const) {
      expect(classifyPendingRetryError(error, documento)).toEqual({ kind: "failed" });
    }
  });

  test("nota de crédito en femenino", () => {
    expect(pendingCreateNoticeText("nota de crédito")).toBe(
      "No llegó la respuesta del servidor: la nota de crédito pudo haberse registrado. Para no duplicarla, no se puede registrar otra hasta reintentar este envío.",
    );
    expect(pendingCreateCancelledMessage("nota de crédito")).toBe(
      "La nota de crédito se registró, pero después fue cancelada.",
    );
  });

  test("registrar-pendiente-cobro: el 409 en lista se muestra tal cual; sin respuesta, que reintente", () => {
    const duplicado = "Otra operación registró este mismo dato al mismo tiempo. Recarga y revisa antes de volver a intentar.";
    expect(registerPendingInvoiceErrorText(httpError(409, [duplicado], { "x-error-code": "registro_duplicado" }))).toBe(
      duplicado,
    );
    expect(registerPendingInvoiceErrorText(httpError(409, { detail: "Ya fue eliminada." }))).toBe("Ya fue eliminada.");
    const network = new AxiosError("Network Error", "ERR_NETWORK");
    expect(registerPendingInvoiceErrorText(network)).toBe(pendingCreateUnconfirmedMessage(network, "factura"));
    const fields: Record<string, string> = {};
    registerPendingInvoiceErrorText(httpError(400, { folio: ["Ya existe una factura activa con ese folio."] }), (field, message) => {
      fields[field] = message;
    });
    expect(fields).toEqual({ folio: "Ya existe una factura activa con ese folio." });
  });
});

test.describe("texto sin respuesta: neutro en el parser", () => {
  test("el borrado (y todo lo que usa el parser) no habla de «Reintentar envío»", () => {
    for (const error of [new AxiosError("Network Error", "ERR_NETWORK"), httpError(504, "")]) {
      const parsed = parseNotaCreditoError(error, "Error al eliminar la nota de crédito.");
      expect(parsed.unconfirmed).toBe(true);
      expect(parsed.messages).toEqual([
        "No se pudo confirmar el resultado: el servidor no respondió a tiempo. Revisa el listado antes de reintentar; si la nota iba a emitirse, pudo emitirse y timbrarse.",
      ]);
      expect(parsed.messages.join(" ")).not.toContain("Reintentar envío");
    }
  });
});

test("registrar-pendiente-cobro: el aviso del envío pendiente nombra cliente, total y referencia", () => {
  const text = describeRegisterPendingInvoiceSubmission({
    cliente: "QA-249 Cliente B SA",
    total: "116.00",
    moneda: "MXN",
    referencia: "PENDIENTE-JULIO",
  });
  expect(text).toContain("QA-249 Cliente B SA");
  expect(text).toContain("116.00");
  expect(text).toContain("ref. PENDIENTE-JULIO");
  expect(describeRegisterPendingInvoiceSubmission({ cliente: "C", total: "1.00", moneda: null, referencia: null })).not.toContain("ref.");
});
