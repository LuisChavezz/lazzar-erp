import { expect, test, type Page } from "@playwright/test";
import {
  addColor,
  colorSelect,
  lastPost,
  mountWizard,
  pickMaterials,
  requestsOf,
  type WizardBackend,
} from "./support/materialWizardHarness";

/** EC-1153: alta de BOM con el asistente real montado en un navegador. */

const mount = (page: Page, backend?: WizardBackend) =>
  mountWizard(
    page,
    {
      modulePath: "@/src/features/bom/components/BomStepManager",
      component: "BomStepManager",
      props: "{ productoVarianteId: 3107, onSuccess: function () { window.__done += 1; } }",
    },
    backend,
  );

const quantity = (page: Page, row: number) =>
  page.locator(`input[name="materia_prima_detalle[${row - 1}].cantidad"]`);

test.describe("regresar al Paso 1", () => {
  test("conserva lo configurado de los materiales que siguen elegidos", async ({ page }) => {
    await mount(page);
    await pickMaterials(page, ["SHIFON", "GABARDINA"]);
    await quantity(page, 1).fill("2.5");
    await quantity(page, 2).fill("4");
    await page.getByPlaceholder("Notas para toda la lista").fill("Corte especial");

    await page.getByRole("button", { name: "Regresar" }).click();
    // Quita GABARDINA y suma HILO.
    await pickMaterials(page, ["GABARDINA", "HILO"]);

    await expect(quantity(page, 1)).toHaveValue("2.5");
    await expect(page.getByRole("heading", { name: "HILO" })).toBeVisible();
    await expect(quantity(page, 2)).toHaveValue("1");
    await expect(page.getByPlaceholder("Notas para toda la lista")).toHaveValue("Corte especial");
  });
});

const STOCK_WARNING = /Sin existencia de este color en los almacenes que puedes ver/;
const crear = (page: Page) => page.getByRole("button", { name: "Crear lista de materiales" });

const savedBom = (componente_variante: number | null, color: string | null) => [
  {
    bom_id: 9,
    materia_prima_detalle: [
      { bom_detalle_id: 1, componente: 1, componente_variante, componente_variante_color: color, activo: true },
    ],
  },
];

test.describe("color del material", () => {
  test("sin color, el cuerpo y la pantalla son los de siempre", async ({ page }) => {
    await mount(page);
    await pickMaterials(page, ["SHIFON", "HILO"]);
    await quantity(page, 1).fill("2");
    await expect(colorSelect(page, "SHIFON", 1)).toHaveValue("none");
    await expect(colorSelect(page, "SHIFON", 1)).toBeEnabled();
    // Los colores de todos los materiales salen en una petición, y sin color no se pide existencia.
    const requests = await requestsOf(page);
    expect(requests.filter((r) => r.url === "/catalogo/producto-variante/")).toHaveLength(1);
    expect(requests.some((r) => r.url.includes("/inventarios/existencias/"))).toBe(false);
    await crear(page).click();
    expect((await lastPost(page)).materia_prima_detalle).toEqual([
      { variante_produccion: null, componente: 1, cantidad: 2, unidad: 12, obligatorio: true, observaciones: "" },
      { variante_produccion: null, componente: 3, cantidad: 1, unidad: 12, obligatorio: true, observaciones: "" },
    ]);
  });

  test("repite el material con otro color y solo esos renglones llevan componente_variante", async ({ page }) => {
    await mount(page);
    await pickMaterials(page, ["SHIFON", "GABARDINA"]);
    await colorSelect(page, "SHIFON", 1).selectOption({ label: "NEGRO" });
    await expect(page.getByRole("heading", { name: "SHIFON - NEGRO" })).toBeVisible();
    await addColor(page, "SHIFON").click();

    // Falta elegir el color del renglón nuevo: no se envía.
    await expect(page.getByText("Elige el color del renglón anterior para agregar otro.")).toBeVisible();
    await crear(page).click();
    await expect(page.getByText("Elige el color de este renglón")).toBeVisible();
    expect((await requestsOf(page)).some((r) => r.method === "post")).toBe(false);

    // El color ya usado no se puede repetir.
    await expect(
      colorSelect(page, "SHIFON", 2).locator("option", { hasText: "NEGRO (ya está en otro renglón)" }),
    ).toHaveJSProperty("disabled", true);
    await colorSelect(page, "SHIFON", 2).selectOption({ label: "GRIS" });
    await expect(page.getByText("Ya están todos los colores activos de este material.")).toBeVisible();
    await quantity(page, 2).fill("3");
    await crear(page).click();

    const rows = (await lastPost(page)).materia_prima_detalle;
    expect(rows.map((r) => [r.componente, r.componente_variante, r.cantidad])).toEqual([
      [1, 901, 1],
      [1, 902, 3],
      [2, undefined, 1],
    ]);
    expect("componente_variante" in rows[2]).toBe(false);
  });

  test("al regresar al Paso 1 conserva los colores; un renglón repetido se puede quitar", async ({ page }) => {
    await mount(page);
    await pickMaterials(page, ["SHIFON"]);
    await colorSelect(page, "SHIFON", 1).selectOption({ label: "NEGRO" });
    await addColor(page, "SHIFON").click();
    await colorSelect(page, "SHIFON", 2).selectOption({ label: "GRIS" });
    await quantity(page, 2).fill("7");
    await page.getByRole("button", { name: "Regresar" }).click();
    await pickMaterials(page, ["HILO"]);

    await expect(colorSelect(page, "SHIFON", 1)).toHaveValue("901");
    await expect(colorSelect(page, "SHIFON", 2)).toHaveValue("902");
    await expect(quantity(page, 2)).toHaveValue("7");
    await expect(colorSelect(page, "HILO", 3)).toBeEnabled();

    await page.getByRole("button", { name: "Quitar el renglón 1 de SHIFON" }).click();
    await expect(colorSelect(page, "SHIFON", 1)).toHaveValue("902");
    await expect(quantity(page, 1)).toHaveValue("7");
    await expect(page.getByRole("button", { name: /^Quitar el renglón/ })).toHaveCount(0);
  });

  test("sin colores activos, cargando y con error son estados distintos", async ({ page }) => {
    await mount(page);
    await pickMaterials(page, ["GABARDINA"]);
    await expect(colorSelect(page, "GABARDINA", 1)).toBeDisabled();
    await expect(page.getByText("Este material no tiene colores activos en el catálogo.")).toBeVisible();
    await expect(addColor(page, "GABARDINA")).toHaveCount(0);

    await mount(page, { holdColors: true });
    await pickMaterials(page, ["GABARDINA"]);
    await expect(colorSelect(page, "GABARDINA", 1)).toContainText("Cargando colores...");
    await expect(page.getByText(/no tiene colores activos/)).toHaveCount(0);

    await mount(page, { fail: { colors: true } });
    await pickMaterials(page, ["GABARDINA"]);
    await expect(page.getByText("No se pudieron cargar los colores.")).toBeVisible();
    await expect(page.getByText(/no tiene colores activos/)).toHaveCount(0);
    await page.evaluate(() => {
      (window as unknown as { __fail: object }).__fail = {};
    });
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByText(/no tiene colores activos/)).toBeVisible();
  });
});

test.describe("avisos que no bloquean", () => {
  test("color sin existencia: una petición por color, y otra vez elegido sale de la caché", async ({ page }) => {
    await mount(page);
    await pickMaterials(page, ["SHIFON"]);
    await colorSelect(page, "SHIFON", 1).selectOption({ label: "GRIS" });
    await expect(page.getByText(STOCK_WARNING)).toBeVisible();
    await colorSelect(page, "SHIFON", 1).selectOption({ label: "NEGRO" });
    await expect(page.getByText(STOCK_WARNING)).toHaveCount(0);
    await colorSelect(page, "SHIFON", 1).selectOption({ label: "GRIS" });
    await expect(page.getByText(STOCK_WARNING)).toBeVisible();
    const urls = (await requestsOf(page)).map((r) => r.url).filter((url) => url.includes("existencias"));
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain("producto_variante_id=902");
    await crear(page).click();
    expect((await lastPost(page)).materia_prima_detalle[0].componente_variante).toBe(902);
  });

  test("si no se puede revisar la existencia, no afirma que falte", async ({ page }) => {
    await mount(page, { fail: { stock: true } });
    await pickMaterials(page, ["SHIFON"]);
    await colorSelect(page, "SHIFON", 1).selectOption({ label: "GRIS" });
    await expect(page.getByText("No se pudo revisar la existencia de este color.")).toBeVisible();
    await expect(page.getByText(STOCK_WARNING)).toHaveCount(0);
  });

  test("el mismo material con y sin color, en el asistente", async ({ page }) => {
    await mount(page);
    await pickMaterials(page, ["SHIFON"]);
    await addColor(page, "SHIFON").click();
    await expect(page.getByText(/la OP consumirá los dos renglones/)).toHaveCount(0);
    await colorSelect(page, "SHIFON", 2).selectOption({ label: "NEGRO" });
    await expect(
      page.getByText("SHIFON va con color y sin color: la OP consumirá los dos renglones."),
    ).toHaveCount(1);
    await crear(page).click();
    expect((await lastPost(page)).materia_prima_detalle).toHaveLength(2);
  });

  test("el mismo material con y sin color, contra la lista guardada", async ({ page }) => {
    await mount(page, { savedBom: savedBom(null, null) });
    await pickMaterials(page, ["SHIFON"]);
    await expect(page.getByText(/La lista de materiales guardada ya tiene/)).toHaveCount(0);
    await colorSelect(page, "SHIFON", 1).selectOption({ label: "NEGRO" });
    await expect(page.getByText(/guardada ya tiene SHIFON sin color/)).toBeVisible();

    await mount(page, { savedBom: savedBom(901, "NEGRO") });
    await pickMaterials(page, ["SHIFON"]);
    await expect(page.getByText(/guardada ya tiene SHIFON - NEGRO/)).toBeVisible();
  });
});

test("los errores del servidor caen en su renglón y se van al corregirlo", async ({ page }) => {
  await mount(page, {
    postError: {
      materia_prima_detalle: {
        "1": { componente_variante: ["La variante V902 está inactiva."] },
        "2": { componente: ["Material repetido (renglón 1)."] },
      },
    },
  });
  await pickMaterials(page, ["SHIFON", "GABARDINA"]);
  await colorSelect(page, "SHIFON", 1).selectOption({ label: "NEGRO" });
  await addColor(page, "SHIFON").click();
  await colorSelect(page, "SHIFON", 2).selectOption({ label: "GRIS" });
  await crear(page).click();

  const card = (name: string) =>
    page.locator("div.rounded-2xl").filter({ has: page.getByRole("heading", { name }) });
  await expect(card("SHIFON - GRIS")).toContainText("La variante V902 está inactiva.");
  await expect(card("GABARDINA")).toContainText("Material repetido (renglón 1).");
  await expect(card("SHIFON - NEGRO")).not.toContainText("inactiva");
  await expect(page.getByRole("heading")).toHaveCount(3);
  expect(await page.evaluate(() => (window as unknown as { __done: number }).__done)).toBe(0);

  await colorSelect(page, "SHIFON", 2).selectOption({ label: "Sin color" });
  await expect(page.getByText("La variante V902 está inactiva.")).toHaveCount(0);
});
