import { expect, test } from "@playwright/test";
import { extractPedidoHeaderErrorMessage } from "@/src/features/orders/utils/pedidoHeaderErrors";

/**
 * EC-1135: el toast de `useUpdatePedidoHeader` (PATCH de clasificación o fecha
 * de confirmación) muestra el texto del backend, también para los 400 en la
 * raíz que trajo el recálculo de nucleo-erp#1915. Corren con `npm run test:unit`.
 */
const DESCUENTO = "El descuento global no puede ser mayor al subtotal";

test.describe("extractPedidoHeaderErrorMessage", () => {
  test("descuento_global en la raíz llega al toast", () => {
    expect(extractPedidoHeaderErrorMessage({ descuento_global: [DESCUENTO] })).toBe(DESCUENTO);
  });

  test("cualquier otra clave de la raíz con una lista de mensajes también (anticipo, un cargo)", () => {
    expect(
      extractPedidoHeaderErrorMessage({ anticipo: ["El anticipo no puede ser mayor al total"] }),
    ).toBe("El anticipo no puede ser mayor al total");
    expect(extractPedidoHeaderErrorMessage({ ieps: ["Debe ser mayor o igual a 0"] })).toBe(
      "Debe ser mayor o igual a 0",
    );
  });

  test("las claves conocidas conservan su prioridad sobre el respaldo", () => {
    expect(
      extractPedidoHeaderErrorMessage({ anticipo: ["Anticipo."], permiso: "Solo mesa de control." }),
    ).toBe("Solo mesa de control.");
    expect(
      extractPedidoHeaderErrorMessage({ anticipo: ["Anticipo."], descuento_global: [DESCUENTO] }),
    ).toBe(DESCUENTO);
    expect(extractPedidoHeaderErrorMessage({ anticipo: ["Anticipo."], error: "Error plano." })).toBe(
      "Error plano.",
    );
  });

  test("el respaldo solo lee listas de mensajes: ni objetos anidados ni listas en blanco", () => {
    expect(extractPedidoHeaderErrorMessage({ detalle: [{ cantidad: ["X"] }] })).toBeUndefined();
    expect(extractPedidoHeaderErrorMessage({ otro: { campo: ["X"] } })).toBeUndefined();
    expect(extractPedidoHeaderErrorMessage({ otro: [""] })).toBeUndefined();
  });

  test("sin cambios para los cuerpos de antes", () => {
    expect(extractPedidoHeaderErrorMessage(["Mensaje suelto."])).toBe("Mensaje suelto.");
    expect(extractPedidoHeaderErrorMessage({ detail: "Sin permiso." })).toBe("Sin permiso.");
    expect(extractPedidoHeaderErrorMessage({ clasificacion: ["Inválida."] })).toBe("Inválida.");
    expect(extractPedidoHeaderErrorMessage(null)).toBeUndefined();
    expect(extractPedidoHeaderErrorMessage("texto")).toBeUndefined();
  });
});
