import { expect, test } from "@playwright/test";
import { resolveInvoiceBack } from "@/src/features/invoicing/constants/invoiceDetailOrigins";
import {
  cobroRowKey,
  countCancelledDocs,
  filaBlockCancelledCount,
  filaFolio,
  isCancelledDocEstatus,
  preOrdenOmisionLabel,
} from "@/src/features/orders/utils/pedidoDocumentos";
import type {
  PedidoDocumentoCobro,
  PedidoDocumentoFila,
} from "@/src/features/orders/interfaces/pedido-documentos.interface";

/** EC-914: hoja "Documentos" del pedido. */

test("el Volver de una factura abierta desde el pedido regresa a la hoja Documentos", () => {
  const back = resolveInvoiceBack({ from: "order", pedido: "2129" }, () => true);
  expect(back).toEqual({ href: "/orders/2129?sheet=documents", label: "Volver al Pedido" });
  // Sin acceso al pedido, vuelve a Facturación.
  expect(resolveInvoiceBack({ from: "order", pedido: "2129" }, () => false).href).toBe(
    "/finance/invoicing",
  );
});

test("un cobro aplicado a dos facturas da dos llaves distintas", () => {
  const cobro = (factura_folio: string | null): PedidoDocumentoCobro => ({
    cobro_id: 9,
    importe_aplicado: 500,
    folio: "COB-00009",
    estatus: "Aplicado",
    fecha: "2026-11-15",
    factura_folio,
    moneda_codigo: "MXN",
  });
  expect(cobroRowKey(cobro("FAC-1"), 0)).not.toBe(cobroRowKey(cobro("FAC-2"), 1));
  // Sin folio de factura, el índice las distingue.
  expect(cobroRowKey(cobro(null), 0)).not.toBe(cobroRowKey(cobro(null), 1));
});

test("la cotización sin folio muestra su id", () => {
  const fila = (folio: string | null): PedidoDocumentoFila => ({
    id: 89,
    folio,
    estatus: 3,
    estatus_label: "AUTORIZADA",
    fecha: "2026-08-21T21:01:10Z",
  });
  expect(filaFolio(fila(null))).toBe("89");
  expect(filaFolio(fila("2026-OB-00024"))).toBe("2026-OB-00024");
});

test("EC-945: los surtidos, embarques y envíos cancelados se cuentan aparte", () => {
  expect(isCancelledDocEstatus("Cancelado")).toBe(true);
  expect(isCancelledDocEstatus("CANCELADO")).toBe(true);
  expect(isCancelledDocEstatus("ACTIVO")).toBe(false);
  expect(isCancelledDocEstatus("Completado")).toBe(false);
  expect(isCancelledDocEstatus(undefined)).toBe(false);
  const despachos = [{ estado: "ACTIVO" }, { estado: "CANCELADO" }, {}] as { estado?: string }[];
  expect(countCancelledDocs(despachos, (d) => d.estado)).toBe(1);
});

test("EC-945: solo Embarques cuenta aparte sus cancelados; cotización, OC y órdenes cuentan todo", () => {
  const filas = [
    { id: 1, folio: "OC-1", estatus: "CANCELADA", estatus_label: "Cancelada", fecha: null },
    { id: 2, folio: "OC-2", estatus: "AUTORIZADA", estatus_label: "Autorizada", fecha: null },
  ] satisfies PedidoDocumentoFila[];
  expect(filaBlockCancelledCount(filas, false)).toBe(0);
  expect(filaBlockCancelledCount(filas, true)).toBe(1);
});

test("nucleo-erp#1437: la pre-orden que se convirtió sin este pedido dice que quedó fuera de la OP y por qué", () => {
  expect(preOrdenOmisionLabel({ omitido: true, motivo_omision: "cancelado" })).toBe(
    "Quedó fuera de la OP: cancelado",
  );
  // Convertida antes de que se registrara el motivo (EC-980).
  expect(preOrdenOmisionLabel({ omitido: true, motivo_omision: null })).toBe("Quedó fuera de la OP");
  // Sin omisión, o una respuesta anterior sin el campo: nada que avisar.
  expect(preOrdenOmisionLabel({ omitido: false, motivo_omision: null })).toBeNull();
  expect(preOrdenOmisionLabel({})).toBeNull();
});
