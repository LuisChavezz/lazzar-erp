import { expect, test, type Page } from "@playwright/test";
import { salidaMaquilaSupplierLabel } from "@/src/features/maquila-outputs/constants/salidaMaquilaOrigen";
import { openSuppliers, supplier, supplierReads, writes } from "./support/supplierHarness";

/** EC-1173: a quién puede ir una SM según su origen, y cómo se le llama. */

const MAQUILERO = supplier({ id: 1, nombre: "TALLER UNO", es_maquilero: true });
const BORDADOR = supplier({ id: 2, nombre: "BORDADOS DOS", es_bordador: true });
const SUPPLIERS = [MAQUILERO, BORDADOR, supplier({ id: 3, nombre: "TELAS TRES", es_proveedor_mp: true })];

const select = (page: Page) => page.locator('select[name="centro_confeccion"]');

test("el nombre de quien la recibe depende del origen; mezclados, los dos", () => {
  expect(salidaMaquilaSupplierLabel("OP")).toBe("Maquilero");
  expect(salidaMaquilaSupplierLabel("OR")).toBe("Maquilero");
  expect(salidaMaquilaSupplierLabel("OB")).toBe("Maquilero o bordador");
  expect(salidaMaquilaSupplierLabel(null)).toBe("Maquilero o bordador");
});

test("la SM de una OB ofrece maquileros y bordadores, y propone al bordador de la OB", async ({ page }) => {
  await openSuppliers(page, { screen: { name: "sm", origen: "OB", centroConfeccion: 2 }, suppliers: SUPPLIERS });
  await expect(select(page).locator("option")).toHaveText([
    "Selecciona un maquilero o bordador",
    "TALLER UNO",
    "BORDADOS DOS",
  ]);
  await expect(select(page)).toHaveValue("2");
  await expect(page.getByText("salen a confeccionarse con un maquilero o bordador")).toBeVisible();
  // Una sola petición: la lista que toca.
  expect(await supplierReads(page)).toEqual([{ clasificacion: "es_maquilero,es_bordador" }]);

  await page.getByLabel("Piezas de PLAYERA").fill("4");
  await page.getByLabel("Precio de maquila de PLAYERA").fill("12.5");
  await page.getByRole("button", { name: "Generar SM" }).click();
  await expect.poll(async () => (await writes(page))[0]?.body).toMatchObject({ ob: 50, centro_confeccion: 2 });
});

for (const origen of ["OP", "OR"] as const) {
  test(`la SM de una ${origen} ofrece solo maquileros`, async ({ page }) => {
    await openSuppliers(page, { screen: { name: "sm", origen, centroConfeccion: 2 }, suppliers: SUPPLIERS });
    await expect(select(page).locator("option")).toHaveText(["Selecciona un maquilero", "TALLER UNO"]);
    await expect(select(page)).toHaveValue("");
    await expect(page.getByText(/bordador/i)).toHaveCount(0);
    expect(await supplierReads(page)).toEqual([{ es_maquilero: true }]);
    await page.getByRole("button", { name: "Generar SM" }).click();
    await expect(page.getByText("Elige el maquilero.")).toBeVisible();
  });
}

test("sin proveedores del tipo, dice dónde marcarlos", async ({ page }) => {
  await openSuppliers(page, { screen: { name: "sm", origen: "OB" }, suppliers: [] });
  await expect(page.getByText(/Aún no hay maquileros ni bordadores\./)).toContainText(
    "edita al proveedor y marca «Maquilero» o «Bordador».",
  );
});

test("el filtro del listado incluye bordadores y nombra un id que ya no está", async ({ page }) => {
  await openSuppliers(page, { screen: { name: "sm-filters", centro: 99 }, suppliers: SUPPLIERS });
  const filter = page.locator("select").nth(1);
  await expect(filter.locator("option")).toHaveText([
    "Todos los maquileros y bordadores",
    "Maquilero o bordador #99",
    "TALLER UNO",
    "BORDADOS DOS",
  ]);
});
