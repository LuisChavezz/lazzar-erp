import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import {
  closesPedidoActionDialog,
  closesPedidoCancelDialog,
} from "@/src/features/orders/utils/pedidoActionDialogClose";

/**
 * EC-1087: el diálogo de Retener pedido se cierra solo ante un 404 o un 400
 * cuyo rechazo viene en `permiso` o `pedido`; cualquier otro error lo deja
 * abierto con el motivo capturado.
 */

const httpError = (status: number, data?: unknown) =>
  new AxiosError(`Request failed with status code ${status}`, "ERR_BAD_REQUEST", undefined, undefined, {
    status,
    statusText: "",
    data,
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

test("cierran: 404 y los 400 terminales de retener/", () => {
  expect(closesPedidoActionDialog(httpError(404, { detail: "No encontrado." }))).toBe(true);
  expect(closesPedidoActionDialog(httpError(400, { pedido: "El pedido ya está retenido." }))).toBe(true);
  expect(closesPedidoActionDialog(httpError(400, { pedido: ["El pedido está cancelado."] }))).toBe(true);
  expect(
    closesPedidoActionDialog(httpError(400, { permiso: "Acción disponible solo para mesa de control." })),
  ).toBe(true);
});

test("no cierran: otro 400, 403, 409, red y 5xx", () => {
  expect(closesPedidoActionDialog(httpError(400, { motivo: "Indica el motivo de la retención." }))).toBe(false);
  expect(closesPedidoActionDialog(httpError(400, { estatus: "x" }))).toBe(false);
  expect(closesPedidoActionDialog(httpError(400, ["Mensaje plano."]))).toBe(false);
  expect(closesPedidoActionDialog(httpError(400, { pedido: "   " }))).toBe(false);
  expect(closesPedidoActionDialog(httpError(403, { detail: "Sin permiso." }))).toBe(false);
  expect(closesPedidoActionDialog(httpError(409, { pedido: "Otra operación en curso." }))).toBe(false);
  expect(closesPedidoActionDialog(httpError(500, "<html></html>"))).toBe(false);
  expect(closesPedidoActionDialog(new AxiosError("Network Error", "ERR_NETWORK"))).toBe(false);
  expect(closesPedidoActionDialog(new Error("x"))).toBe(false);
});

test.describe("Cancelar pedido (EC-1087)", () => {
  test("solo un 404 cierra", () => {
    expect(closesPedidoCancelDialog(httpError(404, { detail: "No encontrado." }))).toBe(true);
  });

  test("documentos vivos (`pedido`), permiso, 403, 409, red y 5xx lo dejan abierto", () => {
    expect(
      closesPedidoCancelDialog(
        httpError(400, { pedido: "Tiene documentos vivos: picking, packing. Cancélalos primero." }),
      ),
    ).toBe(false);
    expect(closesPedidoCancelDialog(httpError(400, { pedido: "El pedido ya está cancelado." }))).toBe(false);
    expect(closesPedidoCancelDialog(httpError(400, { permiso: "Acción disponible solo para mesa de control." }))).toBe(false);
    expect(closesPedidoCancelDialog(httpError(403, { detail: "Sin permiso." }))).toBe(false);
    expect(closesPedidoCancelDialog(httpError(409, { detail: "x" }))).toBe(false);
    expect(closesPedidoCancelDialog(httpError(500, "<html></html>"))).toBe(false);
    expect(closesPedidoCancelDialog(new AxiosError("Network Error", "ERR_NETWORK"))).toBe(false);
  });
});
