import { expect, test } from "@playwright/test";
import { mountPurchaseOrderDetail, purchaseOrder, receipt } from "./support/purchaseOrderDetailHarness";

/** EC-1163: con recepciones, el detalle bloquea "Editar" y dice por qué. */

const REASON = "La orden tiene recepciones registradas y no puede modificarse.";

for (const [name, recepciones] of [
  ["una cancelada", [receipt(6)]],
  ["una rechazada", [receipt(5)]],
] as const) {
  test(`con ${name}: visible, enfocable y sin efecto`, async ({ page }) => {
    await mountPurchaseOrderDetail(page, purchaseOrder({ recepciones }));
    const edit = page.getByRole("button", { name: "Editar" });
    await expect(edit).toHaveAttribute("aria-disabled", "true");
    await expect(edit).toHaveAccessibleDescription(REASON);
    await expect(page.getByText(REASON)).toBeVisible();
    await edit.focus();
    await expect(edit).toBeFocused();
    await page.keyboard.press("Enter");
    await edit.click({ force: true });
    await expect(page.getByTestId("editar-abierto")).toHaveCount(0);
  });
}

test("sin recepciones se edita como siempre", async ({ page }) => {
  await mountPurchaseOrderDetail(page, purchaseOrder());
  const edit = page.getByRole("button", { name: "Editar" });
  await expect(edit).not.toHaveAttribute("aria-disabled");
  await expect(page.getByText(REASON)).toHaveCount(0);
  await edit.click();
  await expect(page.getByTestId("editar-abierto")).toBeAttached();
});

test("el aviso de faltantes no manda a «Editar» si está bloqueado", async ({ page }) => {
  const pending = { estatus: 2, estatus_label: "Pendiente", faltantes_autorizar: ["almacen"] };
  await mountPurchaseOrderDetail(page, purchaseOrder({ ...pending, recepciones: [receipt(6)] }));
  await expect(page.getByText("Almacén destino", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/Complétala con/)).toHaveCount(0);

  await page.unrouteAll();
  await mountPurchaseOrderDetail(page, purchaseOrder(pending));
  await expect(page.getByText(/Complétala con/)).toBeVisible();
});

test("una Recibida o sin permiso no muestra «Editar» ni el motivo", async ({ page }) => {
  await mountPurchaseOrderDetail(page, purchaseOrder({ estatus: 5, recepciones: [receipt(5)] }));
  await expect(page.getByRole("button", { name: "Editar" })).toHaveCount(0);
  await expect(page.getByText(REASON)).toHaveCount(0);
});
