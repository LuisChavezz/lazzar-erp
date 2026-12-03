import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-962: `useStaleDataReload` (recarga tras un rechazo por datos viejos) con su
 * aviso REAL (`StaleDataReloadNotice`), como lo usan los Pasos 2 de surtido,
 * empaque, envío y factura: un botón "Registrar" deshabilitado por
 * `isBlocking`, el `silenceDataToast` que se pasa a la consulta y un `refetch`
 * que la prueba resuelve a mano (bien o mal).
 */

const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var useStaleDataReload = window.__modules[2].useStaleDataReload;
  var Notice = window.__modules[3].StaleDataReloadNotice;
  var h = React.createElement;

  var COPY = {
    updating: "Las cantidades cambiaron. Actualizando…",
    updated: "Las cantidades cambiaron. Se actualizaron los datos.",
    failed: "Las cantidades cambiaron y no se pudieron actualizar. Tu captura sigue aquí.",
  };

  function App() {
    var stale = useStaleDataReload();
    var updatedAt = React.useState(1);
    var dataUpdatedAt = updatedAt[0];
    var setDataUpdatedAt = updatedAt[1];
    // El refetch queda pendiente hasta que la prueba lo resuelve.
    var refetch = function () {
      return new Promise(function (resolve) {
        window.__resolveRefetch = function (ok) {
          var at = Date.now();
          if (ok) setDataUpdatedAt(at);
          resolve({ isSuccess: ok, dataUpdatedAt: ok ? at : dataUpdatedAt });
        };
      });
    };
    var r = stale.track(refetch, dataUpdatedAt);
    return h("div", null,
      h("p", { "data-testid": "estado" }, r.reloadState),
      h("p", { "data-testid": "silencio" }, String(stale.silenceDataToast)),
      h("button", { type: "button", disabled: r.isBlocking }, "Registrar"),
      h("button", { type: "button", onClick: function () { void r.reload(); } }, "Rechazo por datos viejos"),
      h("button", { type: "button", onClick: r.clear }, "Otro error"),
      h(Notice, { state: r.reloadState, copy: COPY, onRetry: function () { void r.reload(); }, onDismiss: r.clear }));
  }
  ReactDOMClient.createRoot(document.getElementById("root")).render(h(App));
`;

const ORIGIN = "http://harness.test";
let script: string | undefined;

const mount = async (page: Page) => {
  script ??= bundleForBrowser([
    "react",
    "react-dom/client",
    "@/src/hooks/useStaleDataReload",
    "@/src/components/StaleDataReloadNotice",
  ]);
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(
    script,
  )}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  await page.goto(`${ORIGIN}/`);
};

const resolveRefetch = (page: Page, ok: boolean) =>
  page.evaluate((value) => (window as unknown as { __resolveRefetch: (v: boolean) => void }).__resolveRefetch(value), ok);

const registrar = (page: Page) => page.getByRole("button", { name: "Registrar" });
const estado = (page: Page) => page.getByTestId("estado");
const silencio = (page: Page) => page.getByTestId("silencio");
const aviso = (page: Page) => page.getByRole("status");

test.describe("useStaleDataReload", () => {
  test("sin recarga no bloquea ni calla el toast", async ({ page }) => {
    await mount(page);
    await expect(estado(page)).toHaveText("idle");
    await expect(registrar(page)).toBeEnabled();
    await expect(silencio(page)).toHaveText("false");
    await expect(aviso(page)).toHaveCount(0);
  });

  test("mientras la relectura viaja, bloquea el registro y calla el toast", async ({ page }) => {
    await mount(page);
    await page.getByRole("button", { name: "Rechazo por datos viejos" }).click();
    await expect(estado(page)).toHaveText("updating");
    await expect(registrar(page)).toBeDisabled();
    await expect(silencio(page)).toHaveText("true");
    await expect(aviso(page)).toHaveText(/Actualizando/);
  });

  test("si la relectura falla, sigue bloqueado con Reintentar y sin decir que se actualizó", async ({ page }) => {
    await mount(page);
    await page.getByRole("button", { name: "Rechazo por datos viejos" }).click();
    await resolveRefetch(page, false);
    await expect(estado(page)).toHaveText("failed");
    await expect(registrar(page)).toBeDisabled();
    await expect(silencio(page)).toHaveText("true");
    await expect(aviso(page)).toContainText("no se pudieron actualizar");
    await expect(aviso(page)).not.toContainText("Se actualizaron");
    await expect(aviso(page).getByRole("button", { name: "Reintentar" })).toBeVisible();
  });

  test("Reintentar con éxito desbloquea y dice que se actualizó", async ({ page }) => {
    await mount(page);
    await page.getByRole("button", { name: "Rechazo por datos viejos" }).click();
    await resolveRefetch(page, false);
    await aviso(page).getByRole("button", { name: "Reintentar" }).click();
    await expect(estado(page)).toHaveText("updating");
    await expect(registrar(page)).toBeDisabled();
    await resolveRefetch(page, true);
    await expect(estado(page)).toHaveText("updated");
    await expect(registrar(page)).toBeEnabled();
    await expect(silencio(page)).toHaveText("false");
    await expect(aviso(page)).toContainText("Se actualizaron los datos");
    await aviso(page).getByRole("button", { name: "Descartar aviso" }).click();
    await expect(aviso(page)).toHaveCount(0);
  });

  test("otro error del envío quita el aviso y desbloquea", async ({ page }) => {
    await mount(page);
    await page.getByRole("button", { name: "Rechazo por datos viejos" }).click();
    await resolveRefetch(page, false);
    await expect(registrar(page)).toBeDisabled();
    await page.getByRole("button", { name: "Otro error" }).click();
    await expect(estado(page)).toHaveText("idle");
    await expect(aviso(page)).toHaveCount(0);
    await expect(registrar(page)).toBeEnabled();
    await expect(silencio(page)).toHaveText("false");
  });
});
