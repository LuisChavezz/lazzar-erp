import { expect, test, type Page } from "@playwright/test";
import { appCss } from "./support/appCss";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1171: con error, el borde de `FormInput` se ve rojo en cada variante y
 * tema, también con el foco. Se mide el color calculado con el CSS real de la
 * app: las clases estaban puestas, pero ganaba la gris.
 */

const VARIANTS = ["default", "ghost", "ghostSearch", "compact"] as const;

/** Color calculado de una variable de color de Tailwind. */
const colorOf = (page: Page, name: string) =>
  page.evaluate((variable) => {
    const probe = document.createElement("div");
    probe.style.color = `var(${variable})`;
    document.body.append(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  }, `--color-${name}`);

const EXPECTED = {
  default: { error: { light: "red-500", dark: "red-500" }, normal: { light: "slate-300", dark: "slate-700" }, focus: "#0ea5e9" },
  ghost: { error: { light: "red-500", dark: "red-500" }, normal: { light: "slate-300", dark: "slate-800" }, focus: "sky-500" },
  ghostSearch: { error: { light: "red-500", dark: "red-500" }, normal: { light: "slate-300", dark: "slate-800" }, focus: "sky-500" },
  compact: { error: { light: "rose-400", dark: "rose-500" }, normal: { light: "slate-300", dark: "slate-700" }, focus: "sky-500" },
} as const;

for (const theme of ["light", "dark"] as const) {
  test(`borde con y sin error, en reposo y con el foco (${theme})`, async ({ page }) => {
    const css = await appCss();
    await page.setContent(`<!doctype html><html class="${theme}"><head></head><body><div id="root"></div></body></html>`);
    await page.addStyleTag({ content: `${css}\n*{transition:none!important}` });
    await page.addScriptTag({
      content: bundleForBrowser(["react", "react-dom/client", "@/src/components/FormInput"]),
    });
    await page.addScriptTag({
      content: `
        var h = window.__modules[0].createElement;
        window.__modules[1].createRoot(document.getElementById("root")).render(
          h("div", null, ${JSON.stringify(VARIANTS)}.flatMap(function (variant) {
            return [false, true].map(function (bad) {
              return h(window.__modules[2].FormInput, {
                key: variant + bad, variant: variant, name: variant + (bad ? "-error" : "-ok"),
                error: bad ? { message: "Mal" } : undefined
              });
            });
          })));
      `,
    });

    for (const variant of VARIANTS) {
      const { error, normal, focus } = EXPECTED[variant];
      const bad = page.locator(`[name="${variant}-error"]`);
      const ok = page.locator(`[name="${variant}-ok"]`);
      const red = await colorOf(page, error[theme]);
      expect(red).not.toBe("rgb(0, 0, 0)");

      await expect(bad, `${variant} con error`).toHaveCSS("border-bottom-color", red);
      await expect(ok, `${variant} sin error`).toHaveCSS("border-bottom-color", await colorOf(page, normal[theme]));
      await bad.focus();
      await expect(bad, `${variant} con error y foco`).toHaveCSS("border-bottom-color", red);
      await ok.focus();
      await expect(ok, `${variant} sin error y con foco`).toHaveCSS(
        "border-bottom-color",
        focus.startsWith("#") ? "rgb(14, 165, 233)" : await colorOf(page, focus),
      );
    }
  });
}
