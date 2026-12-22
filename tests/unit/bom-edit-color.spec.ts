import { expect, test, type Page } from "@playwright/test";
import {
  colorSelect,
  lastPost,
  mountWizard,
  requestsOf,
  type WizardBackend,
} from "./support/materialWizardHarness";

/** EC-1153: cambiar el color de un renglón al editar una BOM (`BomList`), en un navegador. */

/** SHIFON (#1): 901 NEGRO con existencia, 902 GRIS sin existencia; 990 es un color dado de baja. */
const row = (id: number, componente: number, variante: number | null, color: string | null) => ({
  bom_detalle_id: id,
  cantidad: "1.00",
  obligatorio: true,
  observaciones: null,
  activo: true,
  bom: 9,
  variante_produccion: null,
  componente,
  componente_nombre: componente === 1 ? "SHIFON" : "GABARDINA",
  componente_variante: variante,
  componente_variante_sku: variante === null ? null : `V${variante}`,
  componente_variante_color: color,
  unidad: 12,
  unidad_clave: "MTR",
  desperdicio: "0.00",
});
type Row = ReturnType<typeof row>;

const OP = { op_id: 46, folio_op: "2026-OP-00046" };
const OP2 = { op_id: 47, folio_op: "2026-OP-00047" };
const bom = (rows: Row[], ops: (typeof OP)[] = [], otras = 0) => [
  {
    bom_id: 9,
    materia_prima_detalle: rows,
    ops_abiertas: ops,
    ops_abiertas_otras_sucursales: otras,
  },
];

const mount = async (page: Page, backend: WizardBackend) => {
  await mountWizard(
    page,
    {
      modulePath: "@/src/features/product-variants/components/BomList",
      component: "default",
      props: '{ productoVarianteId: 3107, mode: "edit", onClose: function () { window.__done += 1; } }',
    },
    backend,
  );
  await expect(page.getByRole("button", { name: "Guardar" })).toBeVisible();
};

const guardar = (page: Page) => page.getByRole("button", { name: "Guardar", exact: true }).click();
const aviso = (page: Page) => page.getByRole("dialog", { name: "Cambiar el color del material" });
const patches = async (page: Page) => (await requestsOf(page)).filter((r) => r.method === "patch");
const bomReads = async (page: Page) =>
  (await requestsOf(page)).filter((r) => r.url.startsWith("/produccion/lista-material")).length;
const sentColors = async (page: Page) =>
  (await lastPost(page)).materia_prima_detalle.map((r) => r.componente_variante);

test.describe("sin cambiar colores", () => {
  test("solo la cantidad: el mismo cuerpo de siempre, sin aviso ni otra lectura, con OP abiertas", async ({ page }) => {
    const rows = [row(1, 1, 901, "NEGRO"), row(2, 2, null, null)];
    await mount(page, { savedBom: bom(rows, [OP], 2) });
    await page.locator('input[type="number"]').first().fill("3");
    await guardar(page);
    await expect.poll(() => patches(page)).toHaveLength(1);
    expect(await lastPost(page)).toEqual({ materia_prima_detalle: [{ ...rows[0], cantidad: "3" }, rows[1]] });
    await expect(aviso(page)).toHaveCount(0);
    expect((await requestsOf(page)).some((r) => r.url.includes("existencias"))).toBe(false);
  });

  test("un color inactivo se ve y se conserva; cambiarlo y regresarlo no cuenta como cambio", async ({ page }) => {
    await mount(page, { savedBom: bom([row(1, 1, 990, "ROSA")], [OP]) });
    const select = colorSelect(page, "SHIFON", 1);
    await expect(select).toHaveValue("990");
    await expect(select.locator("option:checked")).toHaveText("ROSA (inactivo)");
    await select.selectOption({ label: "NEGRO" });
    await expect(page.getByRole("cell", { name: "SHIFON - NEGRO" })).toBeVisible();
    await select.selectOption({ label: "ROSA (inactivo)" });
    await page.locator('input[type="number"]').fill("2");
    await guardar(page);
    await expect.poll(() => patches(page)).toHaveLength(1);
    expect(await sentColors(page)).toEqual([990]);
    await expect(aviso(page)).toHaveCount(0);
  });

  test("una BOM que ya mezcla con y sin color no avisa hasta tocar ese material", async ({ page }) => {
    await mount(page, { savedBom: bom([row(1, 1, 902, "GRIS"), row(2, 1, null, null)]) });
    await expect(colorSelect(page, "SHIFON", 1)).toBeEnabled();
    await expect(page.getByText(/consumirá los dos renglones|Sin existencia/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Agregar otro color|Quitar el renglón/ })).toHaveCount(0);
    await colorSelect(page, "SHIFON", 1).selectOption({ label: "NEGRO" });
    await expect(page.getByText(/SHIFON va con color y sin color/)).toBeVisible();
  });
});

test.describe("poner, cambiar y quitar un color", () => {
  test("sin OP abiertas se guarda sin preguntar, tras releer la BOM", async ({ page }) => {
    await mount(page, { savedBom: bom([row(1, 1, null, null)]) });
    await colorSelect(page, "SHIFON", 1).selectOption({ label: "GRIS" });
    await expect(page.getByText(/Sin existencia de este color/)).toBeVisible();
    await guardar(page);
    await expect.poll(() => patches(page)).toHaveLength(1);
    expect(await sentColors(page)).toEqual([902]);
    await expect(aviso(page)).toHaveCount(0);
    expect(await bomReads(page)).toBeGreaterThanOrEqual(2);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __done: number }).__done)).toBe(1);
  });

  for (const [caso, opcion, enviado] of [
    ["cambiarlo", "GRIS", 902],
    ["quitarlo", "Sin color", null],
  ] as const) {
    test(`${caso} con una OP abierta pide confirmar; cancelar no guarda`, async ({ page }) => {
      await mount(page, { savedBom: bom([row(1, 1, 901, "NEGRO")], [OP]) });
      await colorSelect(page, "SHIFON", 1).selectOption({ label: opcion });
      await guardar(page);
      await expect(aviso(page)).toBeVisible();
      await aviso(page).getByRole("button", { name: "Cancelar" }).click();
      await expect(aviso(page)).toHaveCount(0);
      expect(await patches(page)).toHaveLength(0);

      await guardar(page);
      await aviso(page).getByRole("button", { name: "Guardar de todos modos" }).click();
      await expect.poll(() => patches(page)).toHaveLength(1);
      expect(await sentColors(page)).toEqual([enviado]);
    });
  }
});

test.describe("aviso de OP abiertas", () => {
  const TAIL = " Su detalle mostrará el color nuevo junto a lo que ya se consumió con el anterior.";
  const abrir = async (page: Page, backend: Omit<WizardBackend, "savedBom">) => {
    // Al abrir no había OP: la que cuenta es la lectura de al guardar.
    await mount(page, { savedBom: bom([row(1, 1, 901, "NEGRO")]), ...backend });
    await colorSelect(page, "SHIFON", 1).selectOption({ label: "GRIS" });
    await guardar(page);
    await expect(aviso(page)).toBeVisible();
  };
  const fresh = (ops: (typeof OP)[], otras: number) => bom([row(1, 1, 901, "NEGRO")], ops, otras);

  for (const [caso, ops, otras, texto] of [
    ["una visible", [OP], 0, "Este BOM tiene abierta la OP 2026-OP-00046."],
    ["varias visibles", [OP, OP2], 0, "Este BOM tiene abiertas las OP 2026-OP-00046 y 2026-OP-00047."],
    ["una oculta", [], 1, "Este BOM tiene abierta 1 OP en otra sucursal."],
    ["varias ocultas", [], 3, "Este BOM tiene abiertas 3 OP en otras sucursales."],
    ["una visible y ocultas", [OP], 2, "Este BOM tiene abierta la OP 2026-OP-00046 y 2 OP en otras sucursales."],
    ["varias y una oculta", [OP, OP2], 1, "Este BOM tiene abiertas las OP 2026-OP-00046, 2026-OP-00047 y 1 OP en otra sucursal."],
  ] as const) {
    test(caso, async ({ page }) => {
      await abrir(page, { freshBom: fresh([...ops], otras) });
      await expect(aviso(page).getByText("Este BOM tiene")).toHaveText(texto + TAIL);
    });
  }

  test("el folio enlaza solo con R-PRODUCCION-OP", async ({ page }) => {
    await abrir(page, { freshBom: fresh([OP], 0), permissions: ["R-PRODUCCION-OP"] });
    const link = aviso(page).getByRole("link", { name: OP.folio_op });
    await expect(link).toHaveAttribute("href", "/manufacturing/production-orders/46");
    await expect(link).toHaveAttribute("target", "_blank");

    await abrir(page, { freshBom: fresh([OP], 0), permissions: ["R-CONFIGURACION", "R-PRODUCCION"] });
    await expect(aviso(page)).toContainText(OP.folio_op);
    await expect(aviso(page).getByRole("link")).toHaveCount(0);
  });

  test("si no se puede revisar, lo dice y deja guardar", async ({ page }) => {
    await abrir(page, { fail: { freshBom: true } });
    await expect(aviso(page)).toContainText("No se pudo revisar si este BOM tiene OP abiertas.");
    await aviso(page).getByRole("button", { name: "Guardar de todos modos" }).click();
    await expect.poll(() => patches(page)).toHaveLength(1);
  });
});

test("el mismo material con el mismo color no se puede elegir dos veces", async ({ page }) => {
  await mount(page, { savedBom: bom([row(1, 1, 901, "NEGRO"), row(2, 1, 990, "ROSA")]) });
  const options = colorSelect(page, "SHIFON", 2).locator("option");
  await expect(options.filter({ hasText: "NEGRO" })).toHaveText("NEGRO (ya está en otro renglón)");
  await expect(options.filter({ hasText: "NEGRO" })).toHaveJSProperty("disabled", true);
  await expect(options.filter({ hasText: "GRIS" })).toHaveJSProperty("disabled", false);
  // El color inactivo de un renglón no se ofrece en los demás.
  await expect(colorSelect(page, "SHIFON", 1).locator("option", { hasText: "ROSA" })).toHaveCount(0);
});

test("los errores del servidor caen en su renglón y se van al corregirlo", async ({ page }) => {
  await mount(page, {
    savedBom: bom([row(1, 1, 901, "NEGRO"), row(2, 2, null, null)]),
    postError: {
      materia_prima_detalle: [
        { componente_variante: ["La variante V902 está inactiva."] },
        { unidad: ["La unidad del material es PZA."] },
      ],
    },
  });
  await colorSelect(page, "SHIFON", 1).selectOption({ label: "GRIS" });
  await guardar(page);
  // Cada material ocupa dos filas: la de sus datos y la de su color.
  const colorRow = (index: number) => page.locator("tbody tr").nth(index * 2 + 1);
  await expect(colorRow(0)).toContainText("La variante V902 está inactiva.");
  await expect(colorRow(1)).toContainText("La unidad del material es PZA.");
  await colorSelect(page, "SHIFON", 1).selectOption({ label: "Sin color" });
  await expect(page.getByText("La variante V902 está inactiva.")).toHaveCount(0);
  await expect(colorRow(1)).toContainText("La unidad del material es PZA.");
});
