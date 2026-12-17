import { expect, test } from "@playwright/test";
import {
  parsePedidoMesaControl400,
  SERVICIOS_EXTRAS_MULTI_TOAST_DURATION_MS,
} from "@/src/features/orders/utils/pedidoMesaControlErrors";
import { extractProcessCompatibilityMessage } from "@/src/features/quotes/utils/quoteValidationErrors";
import { extractJoinedRejectionMessage } from "@/src/utils/firstDrfMessage";

/**
 * EC-762: el cuerpo 400 de `editar-mesa-control/` pasa por
 * `parsePedidoMesaControl400`, la misma función que llama
 * `useUpdatePedidoMesaControl`: `issues` van al formulario y `rejection` al
 * toast.
 */
const FACTURADO = "Bordado: está en la factura F-12; no se cambia su importe ni se oculta.";
const ELIMINADO = "Flete: ya se facturó; no se puede eliminar.";

test.describe("rechazo servicios_extras", () => {
  test("un solo mensaje llega tal cual al toast, sin duración propia ni error de formulario", () => {
    expect(parsePedidoMesaControl400({ servicios_extras: [FACTURADO] })).toEqual({
      issues: [],
      rejection: { message: FACTURADO },
    });
  });

  test("varios mensajes: uno por línea y un toast más largo", () => {
    expect(parsePedidoMesaControl400({ servicios_extras: [FACTURADO, ELIMINADO] })).toEqual({
      issues: [],
      rejection: {
        message: `${FACTURADO}\n${ELIMINADO}`,
        duration: SERVICIOS_EXTRAS_MULTI_TOAST_DURATION_MS,
      },
    });
  });

  test("un string suelto también se acepta", () => {
    expect(parsePedidoMesaControl400({ servicios_extras: ELIMINADO }).rejection).toEqual({
      message: ELIMINADO,
    });
  });

  test("strings de solo espacios no dan un toast en blanco ni un error de formulario", () => {
    expect(parsePedidoMesaControl400({ servicios_extras: ["  ", ""] })).toEqual({
      issues: [],
      rejection: undefined,
    });
  });

  test("los errores por servicio siguen marcando su campo y no van al toast", () => {
    const parsed = parsePedidoMesaControl400({
      servicios_extras: [{}, { monto: ["Asegúrese de que este valor sea mayor o igual a 0."] }],
    });
    expect(parsed).toEqual({
      issues: [
        {
          path: "servicios_extras.1.monto",
          message: "Asegúrese de que este valor sea mayor o igual a 0.",
        },
      ],
      rejection: undefined,
    });
  });
});

test.describe("claves de rechazo: toast sin error de formulario invisible", () => {
  for (const key of ["permiso", "cotizacion", "detail", "non_field_errors", "detalle"]) {
    test(`${key} como lista va al toast con su primer mensaje y no al formulario`, () => {
      expect(parsePedidoMesaControl400({ [key]: ["Motivo.", "Otro."] })).toEqual({
        issues: [],
        rejection: { message: "Motivo." },
      });
    });
  }

  test("pedido como string plano es rechazo", () => {
    const message = "El pedido no tiene cotización relacionada para sincronizar.";
    expect(parsePedidoMesaControl400({ pedido: message })).toEqual({
      issues: [],
      rejection: { message },
    });
  });

  test("pedido como lista también va solo al toast", () => {
    expect(parsePedidoMesaControl400({ pedido: ["Sin cotización."] })).toEqual({
      issues: [],
      rejection: { message: "Sin cotización." },
    });
  });

  test("permiso de solo espacios cae al mensaje genérico (sin toast en blanco)", () => {
    expect(parsePedidoMesaControl400({ permiso: ["   "] }).rejection).toBeUndefined();
  });

  test("detalle en lista salta los mensajes en blanco (EC-795)", () => {
    expect(parsePedidoMesaControl400({ detalle: ["  ", "Este campo es requerido."] })).toEqual({
      issues: [],
      rejection: { message: "Este campo es requerido." },
    });
  });

  test("detalle como lista de objetos sigue yendo a las partidas, no al toast", () => {
    expect(
      parsePedidoMesaControl400({ detalle: [{}, { precio_unitario: ["Debe ser positivo"] }] }),
    ).toEqual({
      issues: [{ path: "items.1.precio", message: "Debe ser positivo" }],
      rejection: undefined,
    });
  });

  test("compatibilidad_proceso gana a non_field_errors y a detalle en lista", () => {
    expect(
      parsePedidoMesaControl400({
        compatibilidad_proceso: ["A no admite bordado."],
        non_field_errors: ["Motivo."],
        detalle: ["Otro."],
      }),
    ).toEqual({ issues: [], rejection: { message: "A no admite bordado." } });
  });
});

test.describe("claves que no cambian", () => {
  test("un error de campo de la cabecera va al formulario, no al toast", () => {
    expect(
      parsePedidoMesaControl400({
        pedido: { persona_pagos: ["Este campo no puede estar en blanco."] },
      }),
    ).toEqual({
      issues: [{ path: "persona_pagos", message: "Este campo no puede estar en blanco." }],
      rejection: undefined,
    });
  });

  test("solo se descarta la clave PLANA pedido: sus errores anidados siguen en el formulario", () => {
    // Anidado: errores de campo de la cabecera, con el alias del formulario.
    expect(
      parsePedidoMesaControl400({
        pedido: {
          cliente_rfc: ["RFC inválido."],
          codigo_postal: ["Código postal inexistente."],
        },
      }),
    ).toEqual({
      issues: [
        { path: "rfc", message: "RFC inválido." },
        { path: "codigoPostalEnvio", message: "Código postal inexistente." },
      ],
      rejection: undefined,
    });
    // Plano: rechazo, solo toast.
    expect(parsePedidoMesaControl400({ pedido: ["Sin cotización."] }).issues).toEqual([]);
  });

  test("un string suelto anidado bajo pedido llega a su campo (EC-795)", () => {
    expect(
      parsePedidoMesaControl400({ pedido: { telefono_pagos: "Teléfono inválido." } }),
    ).toEqual({
      issues: [{ path: "telefono_pagos", message: "Teléfono inválido." }],
      rejection: undefined,
    });
  });

  test("un cuerpo lista de primer nivel no marca el formulario (code review EC-795)", () => {
    expect(parsePedidoMesaControl400(["Mensaje."])).toEqual({ issues: [], rejection: undefined });
  });

  test("non_field_errors anidado en pedido va al toast y no se pierde (code review EC-795)", () => {
    expect(
      parsePedidoMesaControl400({
        pedido: { non_field_errors: ["Motivo."], persona_pagos: ["Requerido"] },
      }),
    ).toEqual({
      issues: [{ path: "persona_pagos", message: "Requerido" }],
      rejection: { message: "Motivo." },
    });
  });

  test("permiso es rechazo de Mesa de Control aunque Cotizaciones no lo lea (code review EC-795)", () => {
    expect(parsePedidoMesaControl400({ permiso: "Solo mesa de control." })).toEqual({
      issues: [],
      rejection: { message: "Solo mesa de control." },
    });
  });

  test("servicios_extras mixto: el mensaje al toast y el renglón a su campo (code review EC-795)", () => {
    expect(
      parsePedidoMesaControl400({
        servicios_extras: [ELIMINADO, { monto: ["Debe ser mayor o igual a 0."] }],
      }),
    ).toEqual({
      issues: [
        { path: "servicios_extras", message: ELIMINADO },
        { path: "servicios_extras.1.monto", message: "Debe ser mayor o igual a 0." },
      ],
      rejection: { message: ELIMINADO },
    });
  });

  test("color va al toast Y al formulario, que lo traduce a las partidas", () => {
    expect(parsePedidoMesaControl400({ color: ["Elige el color de: Playera."] })).toEqual({
      issues: [{ path: "color", message: "Elige el color de: Playera." }],
      rejection: { message: "Elige el color de: Playera." },
    });
  });

  test("compatibilidad_proceso se muestra completa, en una línea, y gana a servicios_extras", () => {
    expect(
      parsePedidoMesaControl400({
        compatibilidad_proceso: ["A no admite bordado.", "B no admite reflejante."],
        servicios_extras: [FACTURADO, ELIMINADO],
      }),
    ).toEqual({
      issues: [],
      rejection: { message: "A no admite bordado. B no admite reflejante." },
    });
  });
});

test.describe("extractJoinedRejectionMessage", () => {
  test("une con espacio por defecto y con el separador pedido", () => {
    const data = { k: ["a", " ", "b"] };
    expect(extractJoinedRejectionMessage(data, "k")).toBe("a b");
    expect(extractJoinedRejectionMessage(data, "k", "\n")).toBe("a\nb");
  });

  test("sin la clave, sin mensajes o con un cuerpo que no es objeto da undefined", () => {
    expect(extractJoinedRejectionMessage({}, "k")).toBeUndefined();
    expect(extractJoinedRejectionMessage({ k: [] }, "k")).toBeUndefined();
    expect(extractJoinedRejectionMessage(["k"], "k")).toBeUndefined();
    expect(extractJoinedRejectionMessage("k", "k")).toBeUndefined();
  });

  test("compatibilidad_proceso conserva su comportamiento", () => {
    expect(
      extractProcessCompatibilityMessage({ compatibilidad_proceso: ["A.", "", "B."] }),
    ).toBe("A. B.");
    expect(extractProcessCompatibilityMessage({ compatibilidad_proceso: "Solo." })).toBe("Solo.");
    expect(extractProcessCompatibilityMessage({})).toBeUndefined();
  });
});

test.describe("montos de la cabecera revisados por el recálculo (EC-1135, nucleo-erp#1915)", () => {
  const DESCUENTO = "El descuento global no puede ser mayor al subtotal";
  const ANTICIPO = "El anticipo no puede ser mayor al total";

  test("pedido.descuento_global (sin input) llega al toast con el texto del backend", () => {
    expect(parsePedidoMesaControl400({ pedido: { descuento_global: [DESCUENTO] } })).toEqual({
      issues: [{ path: "descuento_global", message: DESCUENTO }],
      rejection: { message: DESCUENTO },
    });
  });

  test("pedido.anticipo va al toast y sigue marcando su input", () => {
    expect(parsePedidoMesaControl400({ pedido: { anticipo: [ANTICIPO] } })).toEqual({
      issues: [{ path: "anticipo", message: ANTICIPO }],
      rejection: { message: ANTICIPO },
    });
  });

  test("pedido.ieps negativo (sin input) llega al toast", () => {
    expect(
      parsePedidoMesaControl400({ pedido: { ieps: ["Debe ser mayor o igual a 0"] } }).rejection,
    ).toEqual({ message: "Debe ser mayor o igual a 0" });
  });

  test("con varios, el descuento va primero; un non_field_errors anidado sigue ganando", () => {
    expect(
      parsePedidoMesaControl400({ pedido: { anticipo: [ANTICIPO], descuento_global: [DESCUENTO] } })
        .rejection,
    ).toEqual({ message: DESCUENTO });
    expect(
      parsePedidoMesaControl400({
        pedido: { non_field_errors: ["Motivo."], descuento_global: [DESCUENTO] },
      }).rejection,
    ).toEqual({ message: "Motivo." });
  });

  test("un mensaje en blanco no produce un toast vacío", () => {
    expect(parsePedidoMesaControl400({ pedido: { descuento_global: [""] } }).rejection).toBeUndefined();
  });
});
