import { expect, test, type Page } from "@playwright/test";
import {
  isLineWithoutAssignedMaterial,
  isNeedWithoutAssignedMaterial,
} from "@/src/features/pre-orders/utils/closedBalance";
import type {
  PreOrderLineAvance,
  PreOrderPurchaseOrderRef,
  PurchaseNeed,
} from "@/src/features/pre-orders/interfaces/pre-order.interface";
import { mountPreOrderSheet, preOrder } from "./support/preOrderSheetHarness";

/** EC-1169: la pre-orden con una OC de saldo cerrado. */

const LABEL = "Saldo cerrado, sin material asignado";
const CLOSED: PreOrderPurchaseOrderRef = { id: 7, folio: "OC-7", estatus: 5, estatus_label: "Recibida", saldo_cerrado: true };
const RECEIVED: PreOrderPurchaseOrderRef = { id: 8, folio: "OC-8", estatus: 5, estatus_label: "Recibida", saldo_cerrado: false };
const OPEN: PreOrderPurchaseOrderRef = { id: 9, folio: "OC-9", estatus: 4, estatus_label: "Parcialmente recibida", saldo_cerrado: false };
const ORDENES = [CLOSED, RECEIVED, OPEN];

const need = (values: Partial<PurchaseNeed> = {}): PurchaseNeed => ({
  id: 1,
  material_nombre: "TELA",
  unidad: "M",
  estatus: "recibida",
  cantidad: 0,
  cantidad_recibida: 0,
  orden_compra: CLOSED.id,
  ...values,
});
const avance = (values: Partial<PreOrderLineAvance> = {}): PreOrderLineAvance => ({
  estado: "recibido",
  cantidad_recibida: 0,
  orden_compra: CLOSED.id,
  orden_compra_folio: "OC-7",
  ...values,
});

test.describe("regla de la necesidad", () => {
  test("recibida, en 0 y con el saldo de su OC cerrado: sin material asignado", () => {
    expect(isNeedWithoutAssignedMaterial(need(), ORDENES)).toBe(true);
  });

  const nearMisses: [string, Partial<PurchaseNeed>][] = [
    ["OC abierta", { orden_compra: OPEN.id }],
    ["OC recibida completa", { orden_compra: RECEIVED.id }],
    ["sin OC", { orden_compra: null }],
    ["OC fuera de la lista", { orden_compra: 99 }],
    ["recibió una parte", { cantidad: 3, cantidad_recibida: 3 }],
    ["cantidad en 0 pero con algo recibido", { cantidad_recibida: 3 }],
    ["cantidad mayor que 0 sin nada recibido", { cantidad: 3 }],
    ["sin `cantidad_recibida`", { cantidad_recibida: undefined }],
    ["pendiente", { estatus: "pendiente" }],
    ["cancelada", { estatus: "cancelada" }],
    ["sin estatus", { estatus: undefined }],
  ];
  for (const [name, values] of nearMisses) {
    test(`${name}: conserva su estatus`, () => {
      expect(isNeedWithoutAssignedMaterial(need(values), ORDENES)).toBe(false);
    });
  }

  test("una OC sin `saldo_cerrado` en la respuesta no cuenta como cerrada", () => {
    expect(isNeedWithoutAssignedMaterial(need(), [{ id: CLOSED.id, estatus: 5 }])).toBe(false);
  });
});

test.describe("regla del avance de un renglón", () => {
  test("recibido, con 0 y el saldo de su OC cerrado: sin material asignado", () => {
    expect(isLineWithoutAssignedMaterial(avance(), ORDENES)).toBe(true);
  });

  const nearMisses: [string, PreOrderLineAvance | null | undefined][] = [
    ["OC recibida completa", avance({ orden_compra: RECEIVED.id })],
    ["sin OC", avance({ orden_compra: null })],
    ["OC fuera de la lista", avance({ orden_compra: 99 })],
    ["recibió una parte", avance({ cantidad_recibida: 3 })],
    ["sin `cantidad_recibida`", avance({ cantidad_recibida: null })],
    ["por comprar", avance({ estado: "por_comprar" })],
    ["en compra", avance({ estado: "en_compra" })],
    ["sin avance (null)", null],
    ["sin avance (undefined)", undefined],
  ];
  for (const [name, value] of nearMisses) {
    test(`${name}: conserva su estado`, () => {
      expect(isLineWithoutAssignedMaterial(value, ORDENES)).toBe(false);
    });
  }
});

test.describe("hoja de la pre-orden", () => {
  const item = (page: Page, text: string) => page.getByRole("listitem").filter({ hasText: text });

  test("la OC de saldo cerrado se distingue de la recibida completa", async ({ page }) => {
    await mountPreOrderSheet(page, preOrder({ ordenes_compra: [CLOSED, RECEIVED] }));
    await expect(item(page, "OC-7")).toHaveText("OC-7Saldo cerrado");
    await expect(item(page, "OC-8")).toHaveText("OC-8Recibida");
  });

  test("necesidades: solo la que quedó en 0 lleva el rótulo y el conteo las incluye todas", async ({ page }) => {
    await mountPreOrderSheet(
      page,
      preOrder({
        ordenes_compra: ORDENES,
        necesidades: [
          need({ id: 1, material_nombre: "TELA AZUL" }),
          need({ id: 2, material_nombre: "TELA AZUL", estatus: "pendiente", cantidad: 10, orden_compra: null }),
          need({ id: 3, material_nombre: "HILO", cantidad: 3, cantidad_recibida: 3 }),
          need({ id: 4, material_nombre: "BOTÓN", cantidad: 5, cantidad_recibida: 5, orden_compra: RECEIVED.id }),
        ],
      }),
    );
    await expect(page.getByText("Necesidades de compra (4)", { exact: true })).toBeVisible();
    await expect(item(page, "TELA AZUL")).toHaveText([`TELA AZUL0 M${LABEL}`, "TELA AZUL10 MPendiente"]);
    await expect(item(page, "HILO")).toHaveText("HILO3 MRecibida");
    await expect(item(page, "BOTÓN")).toHaveText("BOTÓN5 MRecibida");
    await expect(page.getByText(LABEL)).toHaveCount(1);
  });

  test("resurtido: el renglón con 0 recibido no dice 'Recibido' y los demás no cambian", async ({ page }) => {
    const line = (id: number, sku: string, value: PreOrderLineAvance) => ({
      id, sku, nombre: "PLAYERA", talla_nombre: null, color_nombre: null, pedido_detalle: null, cantidad: 10, unidad: "pz", tipo_linea: "compra", avance: value,
    });
    await mountPreOrderSheet(
      page,
      preOrder({
        origen: "resurtido",
        estatus: "convertida",
        ordenes_compra: ORDENES,
        detalles: [
          line(1, "SKU-0", avance()),
          line(2, "SKU-PARTE", avance({ cantidad_recibida: 3 })),
          line(3, "SKU-TODO", avance({ cantidad_recibida: 10, orden_compra: RECEIVED.id, orden_compra_folio: "OC-8" })),
        ],
      }),
    );
    await page.getByRole("button", { name: "SKUs del resurtido (3)" }).click();
    const progress = (sku: string) => page.getByRole("row").filter({ hasText: sku }).getByRole("cell").last();
    await expect(progress("SKU-0")).toHaveText(`${LABEL}OC-7`);
    await expect(progress("SKU-PARTE")).toHaveText("RecibidoOC-7Recibido 3 / 10 pz");
    await expect(progress("SKU-TODO")).toHaveText("RecibidoOC-8Recibido 10 / 10 pz");
  });
});
