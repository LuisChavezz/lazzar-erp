import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/** `FormInput` siempre asocia su etiqueta: por `id`, por `name` o, sin ninguno, por uno generado. */

const mount = async (page: Page, inputs: string) => {
  const bundle = bundleForBrowser(["react", "react-dom/client", "@/src/components/FormInput"]);
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({ content: bundle });
  await page.addScriptTag({
    content: `
      var h = window.__modules[0].createElement;
      var FormInput = window.__modules[2].FormInput;
      window.__modules[1].createRoot(document.getElementById("root")).render(h("div", null, ${inputs}));
    `,
  });
};

test("usa `id`, y si no hay, `name`", async ({ page }) => {
  await mount(page, `
    h(FormInput, { label: "Con id", id: "mi-id", name: "mi-nombre" }),
    h(FormInput, { label: "Con name", name: "otro-nombre" }),
    h(FormInput, { label: "Id indefinido", id: undefined, name: "tercero" })
  `);
  await expect(page.getByLabel("Con id")).toHaveAttribute("id", "mi-id");
  await expect(page.getByLabel("Con name")).toHaveAttribute("id", "otro-nombre");
  await expect(page.getByLabel("Id indefinido")).toHaveAttribute("id", "tercero");
});

test("sin `id` ni `name`, cada campo queda asociado a su propia etiqueta", async ({ page }) => {
  await mount(page, `
    h(FormInput, { label: "Primero" }),
    h(FormInput, { label: "Segundo", id: undefined })
  `);
  await page.getByText("Segundo").click();
  await expect(page.getByLabel("Segundo")).toBeFocused();
  await page.getByLabel("Primero").fill("uno");
  await expect(page.getByLabel("Segundo")).toHaveValue("");
  const ids = await page.locator("input").evaluateAll((inputs) => inputs.map((input) => input.id));
  expect(ids.every(Boolean)).toBe(true);
  expect(new Set(ids).size).toBe(2);
});

test("`autocomplete` es `off` salvo que se pida otro", async ({ page }) => {
  await mount(page, `
    h(FormInput, { label: "Por defecto" }),
    h(FormInput, { label: "Indefinido", autoComplete: undefined }),
    h(FormInput, { label: "Otro", autoComplete: "new-password" })
  `);
  await expect(page.getByLabel("Por defecto")).toHaveAttribute("autocomplete", "off");
  await expect(page.getByLabel("Indefinido")).toHaveAttribute("autocomplete", "off");
  await expect(page.getByLabel("Otro")).toHaveAttribute("autocomplete", "new-password");
});
