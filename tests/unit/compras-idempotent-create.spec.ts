import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from "axios";
import { v1_api } from "@/src/api/v1.api";
import { newIdempotencyKey } from "@/src/utils/idempotencyKey";
import { postPurchaseOrder } from "@/src/features/purchase-orders/services/actions";
import { createOcFromNeeds } from "@/src/features/purchase-needs/services/actions";
import { createReceipt } from "@/src/features/receipts/services/actions";
import { createQualityInspection } from "@/src/features/quality-inspections/services/actions";
import { createSupplierInvoice } from "@/src/features/supplier-invoices/services/actions";
import { parseSupplierInvoiceCreateError } from "@/src/features/supplier-invoices/hooks/useCreateSupplierInvoice";
import { distributePurchaseOrderCreateError } from "@/src/features/purchase-orders/hooks/usePostPurchaseOrder";
import { linesStateFrom } from "@/src/features/purchase-orders/hooks/usePurchaseOrderLines";
import { lineFromProducto } from "@/src/features/purchase-orders/utils/purchaseOrderLines";
import {
  buildPurchaseOrderCreatePayload,
  purchaseOrderLineErrors,
  purchaseOrderLineErrorsToast,
  sentPurchaseOrderLines,
} from "@/src/features/purchase-orders/utils/purchaseOrderCreate";
import { QUALITY_RESULTADO_LABELS } from "@/src/features/quality-inspections/constants/qualityResultado";
import type { SupplierReturnPendingLine } from "@/src/features/supplier-returns/interfaces/supplier-return.interface";
import type { PurchaseOrderEncabezados } from "@/src/features/purchase-orders/interfaces/purchase-order-onboarding.interface";
import {
  classifyPendingRetryError,
  pendingCreateCancelledMessage,
  pendingCreateNoAccessMessage,
  pendingCreateNoticeText,
  wordsFor,
  type PendingCreateDocument,
} from "@/src/utils/pendingCreateOutcome";

/**
 * EC-1098: las altas de Compras adoptan el contrato de `Idempotency-Key` de
 * nucleo-erp#1879 (el de finanzas, EC-1031): orden de compra (onboarding y
 * desde necesidades), recepción y factura de proveedor.
 */

const httpError = (status: number, data: unknown, headers: Record<string, string> = {}) =>
  new AxiosError(String(status), "ERR_BAD_REQUEST", undefined, undefined, {
    status,
    statusText: "",
    headers: new AxiosHeaders(headers),
    config: { headers: new AxiosHeaders() },
    data,
  });

const COMPRAS_DOCUMENTS: PendingCreateDocument[] = ["orden de compra", "recepción", "factura de proveedor"];

test.describe("textos del alta pendiente de Compras", () => {
  test("los tres documentos nuevos van en femenino; los de antes no cambian", () => {
    for (const documento of COMPRAS_DOCUMENTS) expect(wordsFor(documento).el).toBe("la");
    expect(wordsFor("factura").el).toBe("la");
    for (const documento of ["pago", "cobro", "surtido", "embarque", "traspaso"] as const) {
      expect(wordsFor(documento).el).toBe("el");
    }
  });

  test("orden de compra", () => {
    expect(pendingCreateNoticeText("orden de compra")).toBe(
      "No llegó la respuesta del servidor: la orden de compra pudo haberse registrado. Para no duplicarla, no se puede registrar otra hasta reintentar este envío.",
    );
    expect(pendingCreateNoAccessMessage("orden de compra")).toBe(
      "La orden de compra se registró, pero ya no tienes acceso a ella.",
    );
    expect(pendingCreateCancelledMessage("orden de compra")).toBe(
      "La orden de compra se registró, pero después fue cancelada.",
    );
  });

  test("recepción y factura de proveedor", () => {
    expect(pendingCreateNoticeText("recepción")).toBe(
      "No llegó la respuesta del servidor: la recepción pudo haberse registrado. Para no duplicarla, no se puede registrar otra hasta reintentar este envío.",
    );
    expect(pendingCreateNoAccessMessage("factura de proveedor")).toBe(
      "La factura de proveedor se registró, pero ya no tienes acceso a ella.",
    );
  });
});

test.describe("X-Error-Code en los reenvíos de Compras", () => {
  const code = (value: string) => ({ "X-Error-Code": value });

  for (const documento of COMPRAS_DOCUMENTS) {
    test(`${documento}: los cuatro códigos`, () => {
      expect(
        classifyPendingRetryError(httpError(409, ["Ocupado."], code("operacion_concurrente")), documento),
      ).toEqual({ kind: "pending", message: "Ocupado." });
      expect(
        classifyPendingRetryError(httpError(400, {}, code("idempotency_key_invalid")), documento),
      ).toEqual({ kind: "failed" });
      // Sin texto en el cuerpo: el propio, en femenino.
      expect(classifyPendingRetryError(httpError(409, {}, code("idempotency_conflict")), documento)).toEqual({
        kind: "resolved",
        message: `La ${documento} registrada con este envío ya fue eliminada.`,
      });
      expect(classifyPendingRetryError(httpError(400, {}, code("idempotency_mismatch")), documento)).toEqual({
        kind: "resolved",
        message: `Esta ${documento} ya se registró con otros datos. Revisa el listado antes de registrar otra.`,
      });
    });
  }

  test("con el texto del backend (`compras/api/views.py`, `finanzas/api/idempotencia.py`)", () => {
    const eliminada = "La orden de compra registrada con este envío ya fue eliminada.";
    expect(
      classifyPendingRetryError(httpError(409, { detail: eliminada }, code("idempotency_conflict")), "orden de compra"),
    ).toEqual({ kind: "resolved", message: eliminada });
    const otros = "Esta recepción ya se registró con otros datos. Revisa el listado antes de registrar otra.";
    expect(
      classifyPendingRetryError(httpError(400, { idempotency_key: [otros] }, code("idempotency_mismatch")), "recepción"),
    ).toEqual({ kind: "resolved", message: otros });
    // Sin encabezado (un proxy que lo quite): el texto femenino también se reconoce.
    expect(classifyPendingRetryError(httpError(409, { detail: eliminada }), "orden de compra")).toEqual({
      kind: "resolved",
      message: eliminada,
    });
    // 404: existe, pero el usuario ya no la ve.
    expect(classifyPendingRetryError(httpError(404, { detail: "Not found." }), "factura de proveedor")).toEqual({
      kind: "resolved",
      message: "La factura de proveedor se registró, pero ya no tienes acceso a ella.",
    });
  });
});

// ── Servicios: clave, cuerpo y status del reenvío ────────────────────────────

test.describe("servicios de Compras: clave y cuerpo exactos, 200 y 201", () => {
  const sent: InternalAxiosRequestConfig[] = [];
  let status = 200;
  let previousAdapter: typeof v1_api.defaults.adapter;

  test.beforeAll(() => {
    previousAdapter = v1_api.defaults.adapter;
    v1_api.defaults.adapter = async (config) => {
      sent.push(config);
      const orden = { id: 41, folio: null, estatus: 1 };
      return { data: { orden_compra: orden, ordenes_compra: [orden] }, status, statusText: "", headers: { "content-type": "application/json" }, config };
    };
  });
  test.afterAll(() => {
    v1_api.defaults.adapter = previousAdapter;
  });

  const cases = [
    // El reenvío de los `onboarding/` responde 200, como el alta; los demás, 201.
    { name: "orden de compra", url: "/compras/ordenes/onboarding/", send: postPurchaseOrder, replay: 200 },
    { name: "OC desde necesidades", url: "/compras/ordenes/desde-necesidades/", send: createOcFromNeeds, replay: 201 },
    { name: "recepción", url: "/compras/recepciones/onboarding/", send: createReceipt, replay: 200 },
    // EC-1122 (nucleo-erp#1850): la inspección de Calidad, como la recepción.
    { name: "inspección de calidad", url: "/compras/calidad-inspecciones/onboarding/", send: createQualityInspection, replay: 200 },
    { name: "factura de proveedor", url: "/finanzas/facturas-proveedor/", send: createSupplierInvoice, replay: 201 },
  ];

  for (const { name, url, send, replay } of cases) {
    test(`${name}: el reenvío manda la MISMA clave y los mismos bytes, y acepta ${replay}`, async () => {
      sent.length = 0;
      status = replay;
      // Lo que hace `usePendingCreate.begin`: clave y cuerpo se fijan una vez.
      const submission = { key: newIdempotencyKey(), body: JSON.stringify({ proveedor: 3, necesidades: [9, 4] }) };
      const first = await send(submission);
      const again = await send(submission);
      expect(again).toEqual(first);
      expect(sent).toHaveLength(2);
      for (const config of sent) {
        expect(config.method).toBe("post");
        expect(config.url).toBe(url);
        expect(AxiosHeaders.from(config.headers).get("Idempotency-Key")).toBe(submission.key);
        expect(config.data).toBe(submission.body);
      }
    });
  }
});

// ── Alta de OC en un solo POST ───────────────────────────────────────────────

const encabezados: PurchaseOrderEncabezados = {
  orden_compra: {
    sucursal: 2,
    almacen: 5,
    proveedor: 7,
    moneda: 3,
    fecha_vencimiento: null,
    referencia: "",
    observaciones: "",
    tipo_compra: "PT",
    pedidos: [],
    tipo_cambio: "17.25",
  },
};

const lineState = linesStateFrom([
  {
    line: { ...lineFromProducto({ id: 11, nombre: "TELA AZUL" } as never), precioInicial: "10" },
    cantidad: 3,
  },
  {
    line: {
      key: "v:90",
      producto: 12,
      productoVariante: 90,
      sku: "PL-01-M",
      nombre: "PLAYERA",
      atributos: "Azul · M",
      descripcion: "PLAYERA",
      precioInicial: "25.5",
    },
    cantidad: 2,
  },
]);

test.describe("alta de OC en un solo POST", () => {
  test("encabezado y renglones viajan juntos, sin orden_compra_id", () => {
    const payload = buildPurchaseOrderCreatePayload(encabezados, lineState);
    expect(payload).toEqual({
      orden_compra: encabezados.orden_compra,
      detalle: [
        { cantidad: 3, precio: "10.00", descripcion: expect.any(String), producto: 11 },
        { cantidad: 2, precio: "25.50", descripcion: "PLAYERA", producto_variante: 90 },
      ],
    });
    expect("orden_compra_id" in payload).toBe(false);
    // EC-1091: el tipo de cambio sigue en el encabezado.
    expect(payload.orden_compra.tipo_cambio).toBe("17.25");
  });

  test("los renglones enviados se nombran por SKU o por producto, en su orden", () => {
    expect(sentPurchaseOrderLines(lineState)).toEqual([
      { key: "p:11", label: "TELA AZUL" },
      { key: "v:90", label: "PL-01-M" },
    ]);
  });

  const sent = sentPurchaseOrderLines(lineState);

  test("error por posición del serializer (dict de DRF 3.18 y lista de antes)", () => {
    const dict = httpError(400, { detalle: { "1": { cantidad: ["Asegúrese de que este valor es mayor o igual a 1."] } } });
    expect(purchaseOrderLineErrors(dict, sent)).toEqual([
      { index: 1, key: "v:90", label: "PL-01-M", message: "Asegúrese de que este valor es mayor o igual a 1." },
    ]);
    const list = httpError(400, { detalle: [{ precio: ["Número no válido."] }, {}] });
    expect(purchaseOrderLineErrors(list, sent)).toEqual([
      { index: 0, key: "p:11", label: "TELA AZUL", message: "Número no válido." },
    ]);
  });

  test("regla de la vista: string plano que nombra el renglón en base 1", () => {
    const message = "El renglón #2 no trae SKU: en una OC de producto terminado los renglones van por variante.";
    expect(purchaseOrderLineErrors(httpError(400, { detalle: message }), sent)).toEqual([
      { index: 1, key: "v:90", label: "PL-01-M", message },
    ]);
    expect(purchaseOrderLineErrorsToast(purchaseOrderLineErrors(httpError(400, { detalle: message }), sent))).toBe(
      `PL-01-M: ${message}`,
    );
  });

  test("lo que no se puede ubicar no se atribuye a ningún renglón", () => {
    for (const data of [
      { detalle: "Agrega al menos un producto antes de aceptar." },
      { detalle: "El renglón #9 trae SKU." },
      { detalle: { "7": { cantidad: ["x"] } } },
      { tipo_cambio: "La orden está en USD: captura el tipo de cambio (pesos por USD)." },
    ]) {
      expect(purchaseOrderLineErrors(httpError(400, data), sent)).toEqual([]);
    }
    expect(purchaseOrderLineErrors(new AxiosError("Network Error", "ERR_NETWORK"), sent)).toEqual([]);
    expect(purchaseOrderLineErrors(httpError(409, { detalle: { "0": { cantidad: ["x"] } } }), sent)).toEqual([]);
  });

  test("el encabezado sigue yendo a su campo, también anidado bajo orden_compra", () => {
    const handlers = { onHeaderFieldErrors: (errors: unknown) => void headerCalls.push(errors), onLineErrors: (errors: unknown) => void lineCalls.push(errors) };
    const headerCalls: unknown[] = [];
    const lineCalls: unknown[] = [];
    const { toastMessage } = distributePurchaseOrderCreateError(
      httpError(400, { orden_compra: { referencia: ["Máximo 50 caracteres."] } }),
      sent,
      handlers,
    );
    expect(headerCalls).toEqual([{ referencia: "Máximo 50 caracteres." }]);
    expect(lineCalls).toEqual([[]]);
    expect(toastMessage).toBe("Revisa los datos generales de la orden.");
    // Solo renglones: el toast nombra el primero.
    const onlyLines = distributePurchaseOrderCreateError(
      httpError(400, { detalle: { "0": { precio: ["Número no válido."] } } }),
      sent,
      handlers,
    );
    expect(onlyLines.toastMessage).toBe("TELA AZUL: Número no válido.");
  });
});

// ── Factura de proveedor: respuesta perdida ──────────────────────────────────

test.describe("factura de proveedor sin respuesta", () => {
  test("el aviso remite a «Reintentar envío», no a revisar el listado", () => {
    const parsed = parseSupplierInvoiceCreateError(new AxiosError("Network Error", "ERR_NETWORK"));
    expect(parsed.unconfirmed).toBe(true);
    expect(parsed.formError).toContain(
      "La factura de proveedor pudo haberse registrado: usa «Reintentar envío», no la registra dos veces.",
    );
    expect(parsed.formError).not.toMatch(/Network Error|revisa el listado/i);
  });

  test("los 400 del alta se siguen repartiendo igual (por renglón, folio, proveedor, moneda)", () => {
    const parsed = parseSupplierInvoiceCreateError(
      httpError(400, {
        folio: ["La recepción ya tiene una factura vigente con el folio F-1."],
        factura_proveedor_detalles: { "1": { cantidad: ["Solo quedan 4 por facturar (recibido 10, ya facturado 6)."] } },
      }),
    );
    expect(parsed.unconfirmed).toBe(false);
    expect(parsed.fieldErrors.folio).toBe("La recepción ya tiene una factura vigente con el folio F-1.");
    expect(parsed.lineErrors[1]).toEqual({ cantidad: "Solo quedan 4 por facturar (recibido 10, ya facturado 6)." });
  });
});

// ── Devolución a proveedor: los cinco resultados ─────────────────────────────

test("pendientes de devolver: los cinco `resultado` del backend tienen etiqueta (con «concesion lazzar» con espacio)", () => {
  const resultados: SupplierReturnPendingLine["resultado"][] = [
    "cuarentena",
    "liberado",
    "concesion_cc",
    "concesion lazzar",
    "rechazo",
  ];
  expect(resultados.map((resultado) => QUALITY_RESULTADO_LABELS[resultado])).toEqual([
    "Cuarentena",
    "Liberado",
    "Concesión Control de Calidad",
    "Concesión Lazzar",
    "Rechazo",
  ]);
  expect(Object.keys(QUALITY_RESULTADO_LABELS).sort()).toEqual([...resultados].sort());
});
