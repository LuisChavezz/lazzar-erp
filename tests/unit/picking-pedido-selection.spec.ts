import { expect, test } from "@playwright/test";
import {
  isNewPedidoSelection,
  isWaitingForPedidoDetalle,
} from "@/src/features/picking/utils/pickingPedidoSelection";

/**
 * EC-1095 (revisión): Paso 1 de Surtido con el selector de pedidos.
 *
 * - Volver a confirmar el pedido ya elegido no cambia nada (no deja un
 *   recálculo de destino pendiente que pise lo elegido a mano).
 * - "Cargando lo programado…" nunca convive con el error del detalle.
 */

test.describe("isNewPedidoSelection", () => {
  test("re-confirmar el pedido ya elegido no es una selección nueva", () => {
    expect(isNewPedidoSelection(2190, 2190)).toBe(false);
  });

  test("otro pedido, o el primero, sí lo es", () => {
    expect(isNewPedidoSelection(2190, 2184)).toBe(true);
    expect(isNewPedidoSelection(2190, 0)).toBe(true);
  });
});

test.describe("isWaitingForPedidoDetalle", () => {
  const base = { selectionOk: true, hasDetalle: false, rejected: false, isInitialError: false };

  test("se espera mientras el detalle de un pedido elegible no llega", () => {
    expect(isWaitingForPedidoDetalle(base)).toBe(true);
  });

  test("un fallo inicial del detalle no es espera: se muestra el error", () => {
    expect(isWaitingForPedidoDetalle({ ...base, isInitialError: true })).toBe(false);
  });

  test("ni un rechazo, ni un detalle ya cargado, ni un pedido que no sirve", () => {
    expect(isWaitingForPedidoDetalle({ ...base, rejected: true })).toBe(false);
    expect(isWaitingForPedidoDetalle({ ...base, hasDetalle: true })).toBe(false);
    expect(isWaitingForPedidoDetalle({ ...base, selectionOk: false })).toBe(false);
  });
});
