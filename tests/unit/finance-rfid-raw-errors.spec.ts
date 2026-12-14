import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import { parseLineItemsDrfError } from "@/src/utils/parseLineItemsDrfError";
import { parseCobroError } from "@/src/features/collections/hooks/useSaveCobro";
import { parseNotaCreditoError } from "@/src/features/credit-notes/hooks/useCreateNotaCredito";
import { parsePolizaError } from "@/src/features/polizas/utils/parsePolizaError";
import {
  CXP_CREATE_UNCONFIRMED_MESSAGE,
  CXP_DELETE_UNCONFIRMED_MESSAGE,
  parseCuentaPorPagarActionError,
  parseCuentaPorPagarError,
} from "@/src/features/accounts-payable/utils/parseCuentaPorPagarError";
import {
  isUncertainRegisterOutcome,
  parseRfidRegisterError,
} from "@/src/features/rfid-labels/hooks/useRegisterRfidLabel";
import {
  isRetryableRfidReconciliationLoadError,
  rfidReconciliationLoadErrorMessage,
} from "@/src/features/rfid-reconciliations/utils/rfidReconciliationLoadError";
import {
  NETWORK_ERROR_MESSAGE,
  SERVER_ERROR_MESSAGE,
} from "@/src/utils/requestFailureMessage";
import { REQUEST_TIMEOUT_MESSAGE } from "@/src/utils/requestTimeout";

/**
 * EC-1090: Pagos, Cobros, Notas de crédito, Pólizas, Cuentas por pagar y el
 * registro de etiquetas RFID nunca muestran "Network Error", el texto del
 * timeout de axios, "Request failed with status code …" ni la página HTML de
 * un error. Los 400/409 con JSON siguen tal cual.
 */

const httpError = (status: number, data?: unknown) =>
  new AxiosError(`Request failed with status code ${status}`, "ERR_BAD_REQUEST", undefined, undefined, {
    status,
    statusText: "",
    data,
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

const NETWORK = () => new AxiosError("Network Error", "ERR_NETWORK");
const TIMEOUT = () => new AxiosError("timeout of 30000ms exceeded", "ETIMEDOUT");
const HTML = "<!DOCTYPE html><html><body>Server Error (500)</body></html>";
const RAW = /Network Error|timeout of|Request failed with status code|<html|<!DOCTYPE/i;

/** Los seis casos del ticket que no traen un mensaje legible. */
const UNREADABLE = [
  ["timeout", TIMEOUT, REQUEST_TIMEOUT_MESSAGE],
  ["sin respuesta", NETWORK, NETWORK_ERROR_MESSAGE],
  ["500 con HTML", () => httpError(500, HTML), SERVER_ERROR_MESSAGE],
  ["500 vacío", () => httpError(500, ""), SERVER_ERROR_MESSAGE],
] as const;

const expectNoRaw = (parsed: { formError?: string; messages: string[] }) => {
  expect(parsed.formError ?? "").not.toMatch(RAW);
  expect(parsed.messages.join(" ")).not.toMatch(RAW);
};

test.describe("parseLineItemsDrfError (Pagos y Cobros)", () => {
  const parse = (error: unknown) =>
    parseLineItemsDrfError(error, {
      linesKey: "pago_detalles",
      headerFields: ["proveedor"] as const,
      genericMessage: "Error al registrar el pago.",
      validationMessage: "Error de validación al registrar el pago.",
    });

  for (const [name, make, message] of UNREADABLE) {
    test(`${name}: texto en español`, () => {
      const parsed = parse(make());
      expect(parsed.formError).toBe(message);
      expect(parsed.messages).toEqual([message]);
    });
  }

  test("4xx con HTML o vacío: el genérico, sin texto crudo", () => {
    for (const data of [HTML, "", undefined]) {
      const parsed = parse(httpError(403, data));
      expect(parsed.formError).toBe("Error al registrar el pago.");
      expectNoRaw(parsed);
    }
  });

  test("400 con JSON: sin cambios", () => {
    const parsed = parse(httpError(400, { proveedor: ["Proveedor inactivo."] }));
    expect(parsed.fieldErrors.proveedor).toBe("Proveedor inactivo.");
    expect(parsed.messages).toEqual(["Proveedor inactivo."]);
  });

  test("400 en texto plano legible: tal cual", () => {
    expect(parse(httpError(400, "Sin saldo.")).formError).toBe("Sin saldo.");
  });

  test("edición de Cobro con un 500 HTML o vacío: no es desconocido y no muestra crudo", () => {
    for (const data of [HTML, ""]) {
      const parsed = parseCobroError(httpError(500, data), [], { isUpdate: true });
      expect(parsed.unconfirmed).toBeUndefined();
      expect(parsed.formError).toBe(SERVER_ERROR_MESSAGE);
      expectNoRaw(parsed);
    }
  });
});

test.describe("parseNotaCreditoError", () => {
  test("4xx con HTML o vacío: el genérico", () => {
    for (const data of [HTML, "", undefined]) {
      const parsed = parseNotaCreditoError(httpError(404, data));
      expect(parsed.formError).toBe("Error al registrar la nota de crédito.");
      expect(parsed.messages).toEqual([]);
      expectNoRaw(parsed);
    }
  });

  test("el genérico es el de cada acción (emitir, eliminar)", () => {
    const emit = parseNotaCreditoError(httpError(403, HTML), "Error al emitir la nota de crédito.");
    expect(emit.formError).toBe("Error al emitir la nota de crédito.");
    const del = parseNotaCreditoError(httpError(413, ""), "Error al eliminar la nota de crédito.");
    expect(del.formError).toBe("Error al eliminar la nota de crédito.");
  });

  test("sin respuesta o 5xx: sigue siendo sin confirmar (isUnconfirmedFailure)", () => {
    for (const [, make] of UNREADABLE) {
      const parsed = parseNotaCreditoError(make());
      expect(parsed.unconfirmed).toBe(true);
      expectNoRaw(parsed);
    }
  });

  test("400 con JSON y 409 con detail: sin cambios", () => {
    expect(parseNotaCreditoError(httpError(400, { motivo: ["Requerido."] })).messages).toEqual([
      "Requerido.",
    ]);
    const conflict = parseNotaCreditoError(httpError(409, { detail: "Bloqueada." }));
    expect(conflict.conflict).toBe(true);
    expect(conflict.formError).toBe("Bloqueada.");
  });
});

test.describe("parsePolizaError", () => {
  for (const [name, make, message] of UNREADABLE) {
    test(`${name}: texto en español`, () => {
      const parsed = parsePolizaError(make(), "Error al registrar la póliza.");
      expect(parsed.formError).toBe(message);
      expect(parsed.messages).toEqual([message]);
    });
  }

  test("501/505 sin cuerpo legible y 4xx con HTML o vacío: sin texto crudo", () => {
    for (const error of [httpError(501, HTML), httpError(505, ""), httpError(403, HTML), httpError(404, "")]) {
      expectNoRaw(parsePolizaError(error, "Error al registrar la póliza."));
    }
    expect(parsePolizaError(httpError(403, HTML), "Error al registrar la póliza.").formError).toBe(
      "Error al registrar la póliza.",
    );
  });

  test("500 con JSON legible: el mensaje del backend", () => {
    expect(parsePolizaError(httpError(500, { detail: "Falta la configuración." })).formError).toBe(
      "Falta la configuración.",
    );
  });

  test("400 con JSON: sin cambios", () => {
    const parsed = parsePolizaError(httpError(400, { concepto: ["Requerido."] }));
    expect(parsed.fieldErrors.concepto).toBe("Requerido.");
  });
});

test.describe("parseCuentaPorPagarError", () => {
  for (const [name, make, message] of UNREADABLE) {
    test(`${name}: texto en español`, () => {
      const parsed = parseCuentaPorPagarError(make());
      expect(parsed.kind).toBe("unexpected");
      expect(parsed.formError).toBe(message);
    });
  }

  test("4xx con HTML o vacío: el respaldo", () => {
    for (const data of [HTML, "", undefined]) {
      const parsed = parseCuentaPorPagarError(httpError(403, data), "Error al eliminar la cuenta por pagar.");
      expect(parsed.formError).toBe("Error al eliminar la cuenta por pagar.");
      expectNoRaw(parsed);
    }
  });

  test("400 con JSON: campo; 409: conflict con su motivo", () => {
    const parsed = parseCuentaPorPagarError(httpError(400, { total: ["No coincide."] }));
    expect(parsed.kind).toBe("validation");
    expect(parsed.fieldErrors.total).toBe("No coincide.");
    const conflict = parseCuentaPorPagarActionError(httpError(409, ["Bloqueada."]), "delete");
    expect(conflict.kind).toBe("conflict");
    expect(conflict.unconfirmed).toBeUndefined();
    expect(conflict.formError).toBe("Bloqueada.");
  });

  test("409 sin cuerpo legible: sigue siendo conflict con el respaldo de reintento", () => {
    const conflict = parseCuentaPorPagarActionError(httpError(409, HTML), "delete");
    expect(conflict.kind).toBe("conflict");
    expect(conflict.formError).toMatch(/Intenta de nuevo/);
  });

  test("alta y borrado sin respuesta: resultado desconocido", () => {
    for (const error of [TIMEOUT(), NETWORK(), httpError(504, HTML)]) {
      const create = parseCuentaPorPagarActionError(error, "create");
      expect(create.unconfirmed).toBe(true);
      expect(create.formError).toBe(CXP_CREATE_UNCONFIRMED_MESSAGE);
      const del = parseCuentaPorPagarActionError(error, "delete");
      expect(del.unconfirmed).toBe(true);
      expect(del.messages).toEqual([CXP_DELETE_UNCONFIRMED_MESSAGE]);
    }
  });

  test("500 HTML: definitivo, en español", () => {
    const parsed = parseCuentaPorPagarActionError(httpError(500, HTML), "create");
    expect(parsed.unconfirmed).toBeUndefined();
    expect(parsed.formError).toBe(SERVER_ERROR_MESSAGE);
  });
});

test.describe("rfidReconciliationLoadErrorMessage", () => {
  for (const [name, make, message] of UNREADABLE) {
    test(`${name}: texto en español`, () => {
      expect(rfidReconciliationLoadErrorMessage(make())).toBe(message);
    });
  }

  test("403: el motivo del backend tal cual; sin motivo, un respaldo sin reintento", () => {
    expect(rfidReconciliationLoadErrorMessage(httpError(403, { detail: "No tiene permiso para ver encuadres." }))).toBe(
      "No tiene permiso para ver encuadres.",
    );
    const noReason = rfidReconciliationLoadErrorMessage(httpError(403, HTML));
    expect(noReason).toBe("No tienes permiso para ver este encuadre.");
    expect(noReason).not.toMatch(/Intenta de nuevo/);
  });

  test("otro 4xx: sin texto crudo ni invitación a reintentar", () => {
    const message = rfidReconciliationLoadErrorMessage(httpError(400, HTML));
    expect(message).toBe("No se pudo cargar el encuadre.");
    expect(message).not.toMatch(RAW);
  });

  // EC-1099: el 400 y el 409 muestran el mensaje del backend tal cual.
  test("400 con mensaje: tal cual", () => {
    expect(rfidReconciliationLoadErrorMessage(httpError(400, { detail: "Parámetro inválido." }))).toBe(
      "Parámetro inválido.",
    );
    expect(rfidReconciliationLoadErrorMessage(httpError(400, { sin_lecturas: ["Debe ser 0 o 1."] }))).toBe(
      "Debe ser 0 o 1.",
    );
  });

  test("409 con mensaje: tal cual, también en non_field_errors o en un campo", () => {
    expect(rfidReconciliationLoadErrorMessage(httpError(409, { detail: "El encuadre cambió." }))).toBe(
      "El encuadre cambió.",
    );
    expect(rfidReconciliationLoadErrorMessage(httpError(409, { non_field_errors: ["El encuadre cambió."] }))).toBe(
      "El encuadre cambió.",
    );
    expect(rfidReconciliationLoadErrorMessage(httpError(409, { estatus: ["Ya está cancelado."] }))).toBe(
      "Ya está cancelado.",
    );
  });

  test("400 y 409 con un mensaje que parece HTML: el respaldo", () => {
    for (const status of [400, 409]) {
      for (const body of [{ detail: "<html><body>Bad</body></html>" }, { campo: ["<p>x</p>"] }]) {
        expect(rfidReconciliationLoadErrorMessage(httpError(status, body))).toBe("No se pudo cargar el encuadre.");
      }
    }
  });

  test("un error que no es de axios: sin reintento ni invitación a reintentar", () => {
    for (const error of [new TypeError("x is undefined"), new Error("forma inesperada"), "texto"]) {
      expect(isRetryableRfidReconciliationLoadError(error)).toBe(false);
      expect(rfidReconciliationLoadErrorMessage(error)).toBe("No se pudo cargar el encuadre.");
    }
  });

  for (const status of [400, 409, 401, 405]) {
    test(`${status} sin mensaje: el respaldo, sin invitación a reintentar`, () => {
      for (const body of [undefined, {}, { detail: "  " }, { campo: [" "] }, HTML]) {
        const message = rfidReconciliationLoadErrorMessage(httpError(status, body));
        expect(message).toBe("No se pudo cargar el encuadre.");
        expect(message).not.toMatch(/Intenta de nuevo/);
      }
      expect(isRetryableRfidReconciliationLoadError(httpError(status))).toBe(false);
    });
  }

  test("403 y 404: no son reintentables", () => {
    expect(isRetryableRfidReconciliationLoadError(httpError(403))).toBe(false);
    expect(isRetryableRfidReconciliationLoadError(httpError(404))).toBe(false);
  });

  for (const status of [408, 429]) {
    test(`${status}: reintentable, invita a intentar de nuevo aunque traiga mensaje`, () => {
      for (const body of [undefined, { detail: "Request was throttled." }]) {
        const error = httpError(status, body);
        expect(rfidReconciliationLoadErrorMessage(error)).toBe("No se pudo cargar el encuadre. Intenta de nuevo.");
        expect(isRetryableRfidReconciliationLoadError(error)).toBe(true);
      }
    });
  }

  test("con el número del encuadre: el respaldo lo lleva y un motivo va detrás", () => {
    expect(rfidReconciliationLoadErrorMessage(httpError(500, { detail: "x" }), 39)).toBe(
      "No se pudo cargar el encuadre #39. Intenta de nuevo.",
    );
    expect(rfidReconciliationLoadErrorMessage(httpError(400, HTML), 39)).toBe("No se pudo cargar el encuadre #39.");
    expect(rfidReconciliationLoadErrorMessage(new TypeError("x"), 39)).toBe("No se pudo cargar el encuadre #39.");
    expect(rfidReconciliationLoadErrorMessage(TIMEOUT(), 39)).toBe(
      `No se pudo cargar el encuadre #39. ${REQUEST_TIMEOUT_MESSAGE}`,
    );
    expect(
      rfidReconciliationLoadErrorMessage(httpError(409, { non_field_errors: ["El encuadre cambió."] }), 39),
    ).toBe("No se pudo cargar el encuadre #39. El encuadre cambió.");
    expect(rfidReconciliationLoadErrorMessage(httpError(403, { detail: "Sin permiso." }), 39)).toBe(
      "No se pudo cargar el encuadre #39. Sin permiso.",
    );
  });

  test("red, timeout y 5xx: reintentables y su mensaje invita a reintentar", () => {
    for (const [, make] of UNREADABLE) {
      const error = make();
      expect(isRetryableRfidReconciliationLoadError(error)).toBe(true);
      expect(rfidReconciliationLoadErrorMessage(error)).toMatch(/intenta de nuevo/i);
    }
    const withBody = httpError(500, { detail: "Traceback interno" });
    expect(isRetryableRfidReconciliationLoadError(withBody)).toBe(true);
    expect(rfidReconciliationLoadErrorMessage(withBody)).toBe("No se pudo cargar el encuadre. Intenta de nuevo.");
  });
});

test.describe("parseRfidRegisterError", () => {
  for (const [name, make, message] of UNREADABLE) {
    test(`${name}: texto en español e incierto`, () => {
      const error = make();
      expect(parseRfidRegisterError(error)).toEqual({ kind: "generic", message });
      expect(isUncertainRegisterOutcome(error)).toBe(true);
    });
  }

  test("4xx con HTML: el genérico", () => {
    expect(parseRfidRegisterError(httpError(403, HTML))).toEqual({
      kind: "generic",
      message: "No se pudo registrar la impresión.",
    });
  });

  test("400 y 409 con JSON: sin cambios", () => {
    expect(parseRfidRegisterError(httpError(400, ["El usuario no tiene una sucursal asignada."]))).toEqual({
      kind: "sucursal",
      message: "El usuario no tiene una sucursal asignada.",
    });
    expect(parseRfidRegisterError(httpError(409, { detail: "Choque." }))).toEqual({
      kind: "epc",
      message: "Choque.",
    });
  });
});
