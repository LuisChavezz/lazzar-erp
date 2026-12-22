import { expect, test } from "@playwright/test";
import { mountPurchaseOrderDetail, purchaseOrder, receipt } from "./support/purchaseOrderDetailHarness";

/** EC-1163: "Cerrar saldo" en el detalle REAL de la OC y los textos de su diálogo. */

const REJECTED_TEXT = /quedará cerrada sin conservar nada de lo recibido: todo se rechazó/;
const PARTIAL_TEXT = /quedará como recibida con lo que ya llegó/;
const fullyRejected = () => purchaseOrder({ recepciones: [receipt(5)] });

test("todo rechazado: se cierra con su texto, que no cambia mientras el diálogo se cierra", async ({ page }) => {
  const backend = await mountPurchaseOrderDetail(page, fullyRejected());
  const button = page.getByRole("button", { name: "Cerrar saldo" });
  await button.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(REJECTED_TEXT)).toBeVisible();
  await expect(dialog.getByText(PARTIAL_TEXT)).toHaveCount(0);
  await dialog.getByPlaceholder("Explica por qué el proveedor ya no repondrá lo rechazado").fill("No repone");
  await dialog.getByRole("button", { name: "Cerrar saldo" }).click();

  // La orden ya está como Saldo cerrado y el diálogo sigue saliendo.
  await expect(page.getByText("Saldo cerrado", { exact: true }).first()).toBeAttached();
  const closing = page.locator('[role="dialog"][data-state="closed"]');
  await expect(closing).toHaveCount(1);
  await expect(closing).toContainText(REJECTED_TEXT);
  await expect(closing).not.toContainText(PARTIAL_TEXT);

  await expect(closing).toHaveCount(0);
  await expect(button).toHaveCount(0);
  expect(backend.closed).toEqual([{ motivo: "No repone" }]);
  expect(backend.unexpected).toEqual([]);
});

test("parcialmente recibida: el texto de siempre", async ({ page }) => {
  await mountPurchaseOrderDetail(
    page,
    purchaseOrder({ estatus: 4, piezas_recibidas: "4.0000", recepciones: [receipt(5)] }),
  );
  await page.getByRole("button", { name: "Cerrar saldo" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(PARTIAL_TEXT)).toBeVisible();
  await expect(dialog.getByText(REJECTED_TEXT)).toHaveCount(0);
  await expect(dialog.getByPlaceholder("Explica por qué ya no se recibirá el resto")).toBeVisible();
});

test("Autorizada solo con canceladas, o sin permiso: no se ofrece", async ({ page }) => {
  await mountPurchaseOrderDetail(page, purchaseOrder({ recepciones: [receipt(6)] }));
  await expect(page.getByRole("button", { name: "Cerrar saldo" })).toHaveCount(0);

  await page.unrouteAll();
  await mountPurchaseOrderDetail(page, fullyRejected(), ["R-COMPRAS-OC", "E-COMPRAS-OC"]);
  await expect(page.getByRole("button", { name: "Cerrar saldo" })).toHaveCount(0);
});
