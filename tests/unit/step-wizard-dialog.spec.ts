import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1012: `StepWizardDialog`, el marco de los asistentes de alta (factura,
 * nota de crédito, factura de proveedor). Monta el componente REAL en Chromium
 * con un contenido de prueba del mismo patrón que los asistentes: el Paso 2 se
 * monta solo mientras está en curso y envía con `runWithSubmitLock`.
 */

const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Query = window.__modules[2];
  var Theme = window.__modules[3].Theme;
  var StepWizardDialog = window.__modules[4].StepWizardDialog;
  var runWithSubmitLock = window.__modules[5].runWithSubmitLock;
  var h = React.createElement;
  var client = new Query.QueryClient();
  window.__submits = 0;
  window.__openChanges = [];

  function StepTwo(props) {
    var value = React.useState("");
    return h("div", null,
      h("input", { "aria-label": "Dato", value: value[0], onChange: function (e) { value[1](e.target.value); } }),
      h("button", { type: "button", onClick: props.onBack }, "Regresar"),
      h("button", {
        type: "button",
        onClick: function () {
          runWithSubmitLock(props.submitLockRef, function () {
            window.__submits += 1;
            return new Promise(function (resolve) { window.__release = resolve; });
          });
        }
      }, "Enviar"));
  }

  function App() {
    var open = React.useState(true);
    return h(StepWizardDialog, {
      open: open[0],
      onOpenChange: function (next) { window.__openChanges.push(next); open[1](next); },
      title: "Asistente de prueba",
      steps: ["step-1", "step-2"],
      labels: { "step-1": "Documento", "step-2": "Captura" },
      submitMutationKey: ["prueba"],
    }, function (wizard) {
      return wizard.currentStep === "step-1"
        ? h("button", { type: "button", onClick: function () { wizard.goToStep("step-2"); } }, "Continuar")
        : h(StepTwo, {
            onBack: function () { wizard.goToStep("step-1"); },
            submitLockRef: wizard.submitLockRef,
          });
    });
  }

  ReactDOMClient.createRoot(document.getElementById("root")).render(
    h(Theme, null, h(Query.QueryClientProvider, { client: client }, h(App))));
`;

const ORIGIN = "http://harness.test";
let script: string | undefined;

const mount = async (page: Page) => {
  script ??= bundleForBrowser([
    "react",
    "react-dom/client",
    "@tanstack/react-query",
    "@radix-ui/themes",
    "@/src/components/StepWizardDialog",
    "@/src/utils/actionLocks",
  ]);
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(
    script,
  )}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  await page.goto(`${ORIGIN}/`);
  const dialog = page.getByRole("dialog", { name: /Asistente de prueba/ });
  await expect(dialog).toBeVisible();
  return dialog;
};

const progress = (page: Page) => page.getByRole("progressbar", { name: "Progreso por pasos" });

test.describe("StepWizardDialog", () => {
  test("arranca en el Paso 1 y avanza con la barra de pasos", async ({ page }) => {
    await mount(page);
    await expect(progress(page)).toHaveAttribute("aria-valuenow", "1");
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(progress(page)).toHaveAttribute("aria-valuenow", "2");
    await expect(page.getByLabel("Dato")).toBeVisible();
  });

  test("regresar al Paso 1 descarta lo capturado en el Paso 2", async ({ page }) => {
    await mount(page);
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByLabel("Dato").fill("capturado");
    await page.getByRole("button", { name: "Regresar" }).click();
    await expect(progress(page)).toHaveAttribute("aria-valuenow", "1");
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByLabel("Dato")).toHaveValue("");
  });

  test("el doble envío sale una sola vez y no se cierra mientras viaja", async ({ page }) => {
    const dialog = await mount(page);
    await page.getByRole("button", { name: "Continuar" }).click();
    const enviar = page.getByRole("button", { name: "Enviar" });
    await enviar.click();
    await enviar.click();
    expect(await page.evaluate(() => (window as unknown as { __submits: number }).__submits)).toBe(1);

    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Cerrar" }).first().click();
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __openChanges: boolean[] }).__openChanges)).toEqual([]);

    await page.evaluate(() => (window as unknown as { __release: () => void }).__release());
    await expect.poll(() => page.evaluate(() => {
      const w = window as unknown as { __submits: number };
      return w.__submits;
    })).toBe(1);
    await page.getByRole("button", { name: "Cerrar" }).first().click();
    await expect(dialog).toBeHidden();
  });

  test("sin un envío en vuelo, cerrar sí cierra", async ({ page }) => {
    const dialog = await mount(page);
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Cerrar" }).first().click();
    await expect(dialog).toBeHidden();
    expect(
      await page.evaluate(() => (window as unknown as { __openChanges: boolean[] }).__openChanges),
    ).toEqual([false]);
  });
});
