import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from "axios";
import { v1_api } from "@/src/api/v1.api";
import { createPicking } from "@/src/features/picking/services/actions";
import { createPacking } from "@/src/features/packing/services/actions";
import { createTransferencia } from "@/src/features/stock-transfers/services/actions";
import { createInvoiceFromOnboarding } from "@/src/features/invoicing/services/actions";
import { parsePickingError } from "@/src/features/picking/utils/parsePickingError";
import { parsePackingError } from "@/src/features/packing/hooks/useCreatePacking";
import { parseStockTransferError } from "@/src/features/stock-transfers/hooks/useCreateStockTransfer";
import { parseCreateInvoiceError } from "@/src/features/invoicing/hooks/useCreateInvoiceFromOnboarding";
import { buildCajasPayload } from "@/src/features/packing/utils/packingBoxes";
import { newIdempotencyKey } from "@/src/utils/idempotencyKey";
import {
  classifyPendingRetryError,
  pendingCreateCancelledMessage,
  pendingCreateNoAccessMessage,
  pendingCreateNoticeText,
  pendingCreateUnconfirmedMessage,
} from "@/src/utils/pendingCreateOutcome";
import { REQUEST_TIMEOUT_MESSAGE } from "@/src/utils/requestTimeout";
import {
  NETWORK_ERROR_MESSAGE,
  SERVER_ERROR_MESSAGE,
  readableTextBody,
  requestFailureMessage,
} from "@/src/utils/requestFailureMessage";

/**
 * EC-1082: las altas de surtido, embarque, traspaso y factura (onboarding)
 * adoptan el contrato de `Idempotency-Key` de nucleo-erp#1814 (el de cobros y
 * pagos, EC-1031) y nunca muestran el texto crudo de axios.
 */

const httpError = (status: number, data: unknown, headers: Record<string, string> = {}) =>
  new AxiosError(String(status), "ERR_BAD_REQUEST", undefined, undefined, {
    status,
    statusText: "",
    headers: new AxiosHeaders(headers),
    config: { headers: new AxiosHeaders() },
    data,
  });

const NETWORK = () => new AxiosError("Network Error", "ERR_NETWORK");
const TIMEOUT = () => new AxiosError("timeout of 30000ms exceeded", "ETIMEDOUT");
const HTML_500 = () => httpError(500, "<!DOCTYPE html><html><body>Server Error (500)</body></html>");
const RAW_AXIOS = /Network Error|timeout of|<html|<!DOCTYPE/i;

test.describe("servicios: clave y cuerpo exactos", () => {
  const sent: InternalAxiosRequestConfig[] = [];
  let previousAdapter: typeof v1_api.defaults.adapter;

  test.beforeAll(() => {
    previousAdapter = v1_api.defaults.adapter;
    v1_api.defaults.adapter = async (config) => {
      sent.push(config);
      return { data: { id: 1 }, status: 201, statusText: "Created", headers: { "content-type": "application/json" }, config };
    };
  });
  test.afterAll(() => {
    v1_api.defaults.adapter = previousAdapter;
  });

  const cases = [
    { name: "surtido", url: "/wms/pickings/", send: createPicking },
    { name: "embarque", url: "/wms/packings/", send: createPacking },
    { name: "traspaso", url: "/wms/transferencias/", send: createTransferencia },
    { name: "factura", url: "/finanzas/facturas/onboarding/", send: createInvoiceFromOnboarding },
  ];

  for (const { name, url, send } of cases) {
    test(`${name}: el reenvío manda la MISMA clave UUID y los mismos bytes`, async () => {
      sent.length = 0;
      // Lo que hace `usePendingCreate.begin`: clave y cuerpo se fijan una vez.
      const submission = { key: newIdempotencyKey(), body: JSON.stringify({ cantidad: "40", pedido: 7 }) };
      await send(submission);
      await send(submission);
      expect(sent).toHaveLength(2);
      for (const config of sent) {
        expect(config.method).toBe("post");
        expect(config.url).toBe(url);
        expect(AxiosHeaders.from(config.headers).get("Idempotency-Key")).toBe(submission.key);
        expect(config.data).toBe(submission.body);
      }
      expect(submission.key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    });
  }

  test("la factura nunca va a POST /finanzas/facturas/ (405)", async () => {
    sent.length = 0;
    await createInvoiceFromOnboarding({ key: newIdempotencyKey(), body: "{}" });
    expect(sent[0]?.url).not.toBe("/finanzas/facturas/");
  });
});

test.describe("mensajes de red y servidor", () => {
  test("requestFailureMessage traduce el corte y deja pasar las respuestas legibles", () => {
    expect(requestFailureMessage(TIMEOUT())).toBe(REQUEST_TIMEOUT_MESSAGE);
    expect(requestFailureMessage(NETWORK())).toBe(NETWORK_ERROR_MESSAGE);
    expect(requestFailureMessage(HTML_500())).toBe(SERVER_ERROR_MESSAGE);
    expect(requestFailureMessage(httpError(502, ""))).toBe(SERVER_ERROR_MESSAGE);
    expect(requestFailureMessage(httpError(500, { detail: "x" }))).toBeUndefined();
    expect(requestFailureMessage(httpError(400, { cantidad: ["x"] }))).toBeUndefined();
    expect(requestFailureMessage(new Error("x"))).toBeUndefined();
  });

  test("readableTextBody descarta HTML y vacíos", () => {
    expect(readableTextBody("  Sin stock.  ")).toBe("Sin stock.");
    expect(readableTextBody("<html>Bad Gateway</html>")).toBeUndefined();
    expect(readableTextBody("   ")).toBeUndefined();
    expect(readableTextBody({ detail: "x" })).toBeUndefined();
  });

  const parsers = [
    { name: "surtido", texts: (e: unknown) => [parsePickingError(e).formError, ...parsePickingError(e).messages] },
    { name: "embarque", texts: (e: unknown) => [parsePackingError(e).formError, ...parsePackingError(e).messages] },
    {
      name: "traspaso",
      texts: (e: unknown) => [parseStockTransferError(e).formError, ...parseStockTransferError(e).messages],
    },
    { name: "factura", texts: (e: unknown) => parseCreateInvoiceError(e).messages },
  ];

  for (const { name, texts } of parsers) {
    test(`${name}: ni "Network Error", ni el timeout de axios, ni HTML llegan al banner o al toast`, () => {
      for (const error of [NETWORK(), TIMEOUT(), HTML_500(), httpError(404, "<html>Not Found</html>")]) {
        const shown = texts(error).filter(Boolean);
        expect(shown.length).toBeGreaterThan(0);
        for (const text of shown) expect(text).not.toMatch(RAW_AXIOS);
      }
    });
  }

  test("sin respuesta, el alta queda sin confirmar y lo dice en español", () => {
    expect(parsePickingError(TIMEOUT())).toMatchObject({
      unconfirmed: true,
      formError: pendingCreateUnconfirmedMessage(TIMEOUT(), "surtido"),
    });
    expect(parsePackingError(NETWORK()).unconfirmed).toBe(true);
    expect(parseStockTransferError(HTML_500()).unconfirmed).toBe(true);
    expect(parseCreateInvoiceError(NETWORK()).unconfirmed).toBe(true);
    expect(pendingCreateUnconfirmedMessage(TIMEOUT(), "surtido")).toBe(
      `${REQUEST_TIMEOUT_MESSAGE} El surtido pudo haberse registrado: usa «Reintentar envío», no lo registra dos veces.`,
    );
    expect(pendingCreateUnconfirmedMessage(NETWORK(), "factura")).toBe(
      `${NETWORK_ERROR_MESSAGE} La factura pudo haberse registrado: usa «Reintentar envío», no la registra dos veces.`,
    );
  });

  test("los 400 del backend se muestran tal cual", () => {
    const sobreProgramado =
      "No se puede surtir más de lo programado: APARTADO tiene 6 piezas programadas, ya se surtieron 6 y este picking trae 1 (quedan 0).";
    expect(parsePickingError(httpError(400, { picking_detalle: [sobreProgramado] })).formError).toBe(sobreProgramado);
    expect(
      parsePickingError(httpError(400, { picking_detalle: [{}, { cantidad_asignada: ["Solo se aceptan piezas enteras."] }] }))
        .messages,
    ).toContain("Solo se aceptan piezas enteras.");
    expect(
      parsePackingError(
        httpError(400, { cajas: [{ contenido: [{ cantidad: ["Solo se aceptan piezas enteras."] }] }] }),
      ).formError,
    ).toContain("Solo se aceptan piezas enteras.");
    expect(
      parseStockTransferError(httpError(400, ["La cantidad de cada renglón debe ser mayor a cero."])).formError,
    ).toBe("La cantidad de cada renglón debe ser mayor a cero.");
  });
});

test.describe("textos del alta pendiente", () => {
  test("cobro y pago no cambian", () => {
    expect(pendingCreateNoticeText("pago")).toBe(
      "No llegó la respuesta del servidor: el pago pudo haberse registrado. Para no duplicarlo, no se puede registrar otro hasta reintentar este envío.",
    );
    expect(pendingCreateNoAccessMessage("cobro")).toBe("El cobro se registró, pero ya no tienes acceso a él.");
    expect(pendingCreateCancelledMessage("pago")).toBe("El pago se registró, pero después fue cancelado.");
  });

  test("factura en femenino", () => {
    expect(pendingCreateNoticeText("factura")).toBe(
      "No llegó la respuesta del servidor: la factura pudo haberse registrado. Para no duplicarla, no se puede registrar otra hasta reintentar este envío.",
    );
    expect(pendingCreateNoAccessMessage("factura")).toBe("La factura se registró, pero ya no tienes acceso a ella.");
    expect(pendingCreateCancelledMessage("factura")).toBe("La factura se registró, pero después fue cancelada.");
  });

  test("el 409 de una factura eliminada se reconoce también sin X-Error-Code", () => {
    const texto = "La factura registrada con este envío ya fue eliminada.";
    expect(classifyPendingRetryError(httpError(409, [texto]), "factura")).toEqual({ kind: "resolved", message: texto });
  });

  test("con X-Error-Code: mismatch y conflicto resueltos, concurrente pendiente", () => {
    const mismatch = "Esta factura ya se registró con otros datos. Revisa el listado antes de registrar otra.";
    expect(
      classifyPendingRetryError(
        httpError(400, { idempotency_key: [mismatch] }, { "x-error-code": "idempotency_mismatch" }),
        "factura",
      ),
    ).toEqual({ kind: "resolved", message: mismatch });
    expect(
      classifyPendingRetryError(httpError(409, ["x"], { "x-error-code": "operacion_concurrente" }), "surtido").kind,
    ).toBe("pending");
    expect(
      classifyPendingRetryError(httpError(409, {}, { "x-error-code": "idempotency_conflict" }), "traspaso"),
    ).toEqual({ kind: "resolved", message: "El traspaso registrado con este envío ya fue eliminado." });
    expect(classifyPendingRetryError(httpError(403, { detail: "x" }), "embarque").kind).toBe("pending");
  });
});

test("las cajas del embarque viajan en piezas enteras; el peso conserva decimales", () => {
  const cajas = buildCajasPayload(
    [{ id: "a", peso: "12.345", contenido: { "5": "3", "6": "2.0000" } }],
    [
      { key: "5", pendiente: 3 },
      { key: "6", pendiente: 2 },
    ],
  );
  expect(cajas).toEqual([
    {
      numero: 1,
      peso: "12.345",
      contenido: [
        { picking_detalle: 5, cantidad: "3" },
        { picking_detalle: 6, cantidad: "2" },
      ],
    },
  ]);
});
