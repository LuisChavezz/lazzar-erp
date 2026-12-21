import { expect, test, type Page } from "@playwright/test";
import {
  addColor,
  colorSelect,
  lastPost,
  mountWizard,
  pickMaterials,
  type WizardBackend,
} from "./support/materialWizardHarness";

/** EC-1153: alta de SKU de muestra con el asistente real montado en un navegador. */

const talla = (id: number, talla_nombre: string) => ({ id, talla_nombre, cantidad: 2, sku_produccion: null });
const LINE = {
  id: 720,
  producto_nombre_externo: "Chamarra",
  color_nombre: "Azul",
  categoria_producto: null,
  sku_prefijo: "MP720",
  tallas: [
    { ...talla(11, "CH"), sku_siguiente: "MP720-100-CH" },
    { ...talla(12, "G"), sku_siguiente: "MP720-100-G" },
  ],
};

const mount = (page: Page, backend?: WizardBackend) =>
  mountWizard(
    page,
    {
      modulePath: "@/src/features/special-orders/components/SampleSkuOnboardingStepManager",
      component: "SampleSkuOnboardingStepManager",
      props: `{ pedidoId: 300, line: ${JSON.stringify(LINE)}, onClose: function () {} }`,
    },
    backend,
  );

const quantity = (page: Page, row: number) =>
  page.locator(`input[name="materia_prima_detalle[${row - 1}].cantidad"]`);
const generar = (page: Page) => page.getByRole("button", { name: "Generar SKU y BOM" });

test("sin color, el cuerpo es el de siempre", async ({ page }) => {
  await mount(page);
  await pickMaterials(page, ["SHIFON"]);
  await quantity(page, 1).fill("1.5");
  await generar(page).click();
  expect((await lastPost(page)).materia_prima_detalle).toEqual([
    { componente: 1, cantidad: "1.50", unidad: 12, desperdicio: "0.00", obligatorio: true },
  ]);
});

test("un material en dos colores y otro sin color: al volver del Paso 1 no se pierde nada", async ({ page }) => {
  await mount(page);
  await pickMaterials(page, ["SHIFON", "GABARDINA"]);
  await colorSelect(page, "SHIFON", 1).selectOption({ label: "NEGRO" });
  await quantity(page, 1).fill("1.5");
  await addColor(page, "SHIFON").click();
  await colorSelect(page, "SHIFON", 2).selectOption({ label: "GRIS" });
  await quantity(page, 2).fill("0.25");
  await quantity(page, 3).fill("3");
  await expect(page.getByLabel("Cantidad por pieza de SHIFON - GRIS")).toHaveValue("0.25");
  // GABARDINA no tiene colores activos: lo dice y sigue siendo capturable.
  await expect(colorSelect(page, "GABARDINA", 3)).toBeDisabled();
  await expect(page.getByText("Este material no tiene colores activos en el catálogo.")).toBeVisible();

  await page.getByRole("button", { name: "Regresar" }).click();
  await pickMaterials(page, []);

  await expect(colorSelect(page, "SHIFON", 1)).toHaveValue("901");
  await expect(colorSelect(page, "SHIFON", 2)).toHaveValue("902");
  await expect(quantity(page, 1)).toHaveValue("1.5");
  await expect(quantity(page, 2)).toHaveValue("0.25");
  await expect(quantity(page, 3)).toHaveValue("3");

  await generar(page).click();
  const rows = (await lastPost(page)).materia_prima_detalle;
  expect(rows.map((r) => [r.componente, r.componente_variante, r.cantidad])).toEqual([
    [1, 901, "1.50"],
    [1, 902, "0.25"],
    [2, undefined, "3.00"],
  ]);
  expect("componente_variante" in rows[2]).toBe(false);
});

test("avisa de la mezcla y de la falta de existencia, y deja enviar", async ({ page }) => {
  await mount(page);
  await pickMaterials(page, ["SHIFON"]);
  await quantity(page, 1).fill("1");
  await addColor(page, "SHIFON").click();
  await quantity(page, 2).fill("1");
  await generar(page).click();
  await expect(page.getByText("Elige el color de este renglón")).toBeVisible();
  await colorSelect(page, "SHIFON", 2).selectOption({ label: "GRIS" });
  await expect(page.getByText("Elige el color de este renglón")).toHaveCount(0);
  await expect(page.getByText("SHIFON va con color y sin color: la OP consumirá los dos renglones.")).toBeVisible();
  await expect(page.getByText(/Sin existencia de este color en los almacenes que puedes ver/)).toBeVisible();
  await generar(page).click();
  expect((await lastPost(page)).materia_prima_detalle).toHaveLength(2);
});

test("el error del color cae en el select de su renglón", async ({ page }) => {
  await mount(page, {
    postError: { materia_prima_detalle: { "1": { componente_variante: ["La variante V902 está inactiva."] } } },
  });
  await pickMaterials(page, ["SHIFON"]);
  await colorSelect(page, "SHIFON", 1).selectOption({ label: "NEGRO" });
  await addColor(page, "SHIFON").click();
  await colorSelect(page, "SHIFON", 2).selectOption({ label: "GRIS" });
  await quantity(page, 1).fill("1");
  await quantity(page, 2).fill("1");
  await generar(page).click();
  const field = (row: number) =>
    page.locator("div.group\\/field").filter({ has: colorSelect(page, "SHIFON", row) });
  await expect(field(2)).toContainText("La variante V902 está inactiva.");
  await expect(field(1)).not.toContainText("inactiva");
});
