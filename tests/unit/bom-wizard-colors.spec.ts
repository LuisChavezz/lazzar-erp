import { expect, test, type Page } from "@playwright/test";
import { mountWizard, pickMaterials, type WizardBackend } from "./support/materialWizardHarness";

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
