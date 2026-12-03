import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1013: en los asistentes de Pagos y Cobros, el bloqueo de respuesta perdida
 * vive en el asistente (`PaymentCreateWizard`, `CobroCreateWizard`), no en el
 * Paso 2: salir al Paso 1 y volver a entrar NO lo borra, así que no se puede
 * reenviar el mismo documento sin releer. Los pasos se sustituyen por dobles que
 * usan el `lostResponse` que reciben; el asistente y `useLostResponseCheck` son
 * los reales.
 */

const step1 = (exportName: string, seed: string) => `
  var React = require("react");
  exports.${exportName} = function (props) {
    return React.createElement("button", {
      type: "button",
      onClick: function () { props.onChange(${seed}); props.onContinue(${seed}.cuentas); },
    }, "Continuar");
  };
`;

const step2 = `
  var React = require("react");
  function Step2(props) {
    var lost = props.lostResponse;
    return React.createElement("div", null,
      React.createElement("p", { "data-testid": "estado" }, "bloqueado: " + lost.isBlocked),
      React.createElement("button", { type: "button", onClick: function () {
        void lost.check(function () { return Promise.reject(new Error("sin red")); });
      } }, "Perder respuesta"),
      // Sin el botón real (que se deshabilita): prueba el estado, no el botón.
      React.createElement("button", { type: "button", onClick: props.onBack }, "Volver al paso 1"));
  }
`;

const CASES: { name: string; entry: string; wizard: string; stubs: Record<string, string> }[] = [
  {
    name: "pagos",
    entry: "@/src/features/payments/components/PaymentCreateDialog",
    wizard: "PaymentCreateWizard",
    stubs: {
      "@/src/features/payments/components/PaymentCxpStep": step1(
        "PaymentCxpStep",
        `{ proveedor: { id: 8, nombre: "PRUEBA" }, cuentas: [{ id: 4 }] }`,
      ),
      "@/src/features/payments/components/PaymentForm": `${step2}
        exports.__esModule = true; exports.default = Step2;`,
    },
  },
  {
    name: "cobros",
    entry: "@/src/features/collections/components/CobroCreateDialog",
    wizard: "CobroCreateWizard",
    stubs: {
      "@/src/features/collections/components/CobroInvoicesStep": step1(
        "CobroInvoicesStep",
        `{ cliente: { id: 16, label: "Prueba" }, cuentas: [{ id: 228 }] }`,
      ),
      "@/src/features/collections/components/CreateCobroForm": `${step2}
        exports.CreateCobroForm = Step2;`,
    },
  },
];

const ORIGIN = "http://harness.test";

for (const { name, entry, wizard, stubs } of CASES) {
  let script: string | undefined;

  const mount = async (page: Page) => {
    script ??= bundleForBrowser(["react", "react-dom/client", "@radix-ui/themes", entry], {
      aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" },
      stubs,
    });
    const harness = `
      var React = window.__modules[0];
      var ReactDOMClient = window.__modules[1];
      var Theme = window.__modules[2].Theme;
      var Wizard = window.__modules[3].${wizard};
      var h = React.createElement;
      function App() {
        var step = React.useState("step-1");
        var lock = React.useRef(false);
        return h(Wizard, { currentStep: step[0], goToStep: step[1], submitLockRef: lock, onCreated: function () {} });
      }
      ReactDOMClient.createRoot(document.getElementById("root")).render(h(Theme, null, h(App)));
    `;
    const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
    const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(
      script,
    )}${inline(harness)}</body></html>`;
    await page.route(`${ORIGIN}/**`, (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: html }),
    );
    await page.goto(`${ORIGIN}/`);
  };

  test(`${name}: sin respuesta, el bloqueo sobrevive a salir al Paso 1 y volver`, async ({ page }) => {
    await mount(page);
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByTestId("estado")).toHaveText("bloqueado: false");

    await page.getByRole("button", { name: "Perder respuesta" }).click();
    await expect(page.getByTestId("estado")).toHaveText("bloqueado: true");

    await page.getByRole("button", { name: "Volver al paso 1" }).click();
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByTestId("estado")).toHaveText("bloqueado: true");
  });
}
