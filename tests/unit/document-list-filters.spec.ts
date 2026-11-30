import { expect, test, type Page } from "@playwright/test";
import { resolveDateRangeChange } from "@/src/utils/dateRangeChange";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1002: barra de filtros de los listados de documentos. La regla del rango
 * se prueba aparte; el aviso se prueba montando en Chromium la barra REAL con
 * el `DateParamInput` REAL, que es quien restaura el campo al salir.
 */

test.describe("resolveDateRangeChange", () => {
  const applied = { from: "2026-10-10", to: "2026-10-20" };

  test("rechaza el extremo que invierte el rango", () => {
    expect(resolveDateRangeChange(applied, "from", "2026-10-21")).toBe("inverted");
    expect(resolveDateRangeChange(applied, "to", "2026-10-09")).toBe("inverted");
  });

  test("el mismo día en ambos extremos es válido", () => {
    expect(resolveDateRangeChange(applied, "from", "2026-10-20")).toBe("applied");
    expect(resolveDateRangeChange(applied, "to", "2026-10-10")).toBe("applied");
  });

  test("con un solo extremo nunca se invierte", () => {
    expect(resolveDateRangeChange({}, "from", "2030-01-01")).toBe("applied");
    expect(resolveDateRangeChange({ from: "2026-10-10" }, "from", "2030-01-01")).toBe("applied");
  });

  test("quitar un extremo aplicado es un cambio; salir de uno vacío no", () => {
    expect(resolveDateRangeChange(applied, "to", "")).toBe("applied");
    expect(resolveDateRangeChange({ from: "2026-10-10" }, "to", "")).toBe("ignored");
  });

  test("volver a teclear el valor aplicado no escribe nada", () => {
    expect(resolveDateRangeChange(applied, "from", "2026-10-10")).toBe("restored");
  });
});

/** La barra con estado propio; `__calls` registra los cambios que publica. */
const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Filters = window.__modules[2].DocumentListFilters;
  var h = React.createElement;
  window.__calls = [];
  window.__mount = function (options) {
    function App() {
      var state = React.useState(options.filters);
      var filters = state[0];
      window.__setFilters = state[1];
      var set = function (key) {
        return function (value) {
          window.__calls.push([key, value === undefined ? null : value]);
          state[1](function (current) {
            var next = Object.assign({}, current);
            if (value === undefined) delete next[key]; else next[key] = value;
            return next;
          });
        };
      };
      return h(Filters, {
        dates: options.only && options.only !== "dates" ? undefined : {
          from: filters.fecha_inicio, to: filters.fecha_fin,
          onFromChange: set("fecha_inicio"), onToChange: set("fecha_fin")
        },
        tercero: options.only && options.only !== "tercero" ? undefined : {
          name: "cliente", label: "Cliente", allLabel: "Todos los clientes", value: filters.cliente,
          options: [{ value: "1", label: "ACME" }, { value: "2", label: "BETA" }],
          isLoading: options.isLoading,
          optionsError: options.optionsError,
          fallbackLabel: function (id) { return "Cliente #" + id; }, onChange: set("cliente")
        },
        responsable: options.only && options.only !== "responsable" ? undefined : {
          name: "vendedor", label: "Vendedor", allLabel: "Todos los vendedores", value: filters.vendedor,
          options: [{ value: "7", label: "Ana" }],
          fallbackLabel: function (id) { return "Vendedor #" + id; }, onChange: set("vendedor")
        },
        hasActiveFilters: Object.keys(filters).length > 0,
        onClear: function () { window.__calls.push(["clear"]); state[1]({}); }
      });
    }
    ReactDOMClient.createRoot(document.getElementById("root")).render(h(App));
  };
`;

type Filters = Record<string, string | number>;
interface MountOptions {
  filters: Filters;
  only?: "dates" | "tercero" | "responsable";
  isLoading?: boolean;
  optionsError?: string;
}
interface HarnessWindow {
  __mount: (options: MountOptions) => void;
  __setFilters: (filters: Filters) => void;
  __calls: unknown[][];
}

const MESSAGE = /La fecha inicial no puede ser posterior/;

test.describe("DocumentListFilters", () => {
  let bundle = "";
  test.beforeAll(() => {
    bundle = bundleForBrowser(["react", "react-dom/client", "@/src/components/DocumentListFilters"]);
  });

  const mount = async (page: Page, options: MountOptions) => {
    await page.setContent(`<div id="root"></div><button id="fuera">Fuera</button>`);
    await page.addScriptTag({ content: bundle });
    await page.addScriptTag({ content: HARNESS });
    await page.evaluate((o) => (window as unknown as HarnessWindow).__mount(o), options);
  };
  const calls = (page: Page) => page.evaluate(() => (window as unknown as HarnessWindow).__calls);
  const leaveField = (page: Page) => page.locator("#fuera").focus();

  test("avisa del rango invertido, no lo aplica y el aviso sigue al restaurarse el campo", async ({ page }) => {
    await mount(page, { filters: { fecha_inicio: "2026-10-10" } });
    await page.getByLabel("Hasta").fill("2026-10-01");
    await expect(page.getByRole("alert")).toHaveText(MESSAGE);

    await leaveField(page);
    await expect(page.getByLabel("Hasta")).toHaveValue("");
    await expect(page.getByRole("alert")).toBeVisible();

    // Entrar y salir de un campo vacío no es un cambio.
    await page.getByLabel("Hasta").focus();
    await leaveField(page);
    await expect(page.getByRole("alert")).toBeVisible();
    expect(await calls(page)).toEqual([]);
  });

  test("vaciar la fecha rechazada quita el aviso, sin escribir", async ({ page }) => {
    await mount(page, { filters: { fecha_inicio: "2026-10-10" } });
    await page.getByLabel("Hasta").fill("2026-10-01");
    await expect(page.getByRole("alert")).toBeVisible();
    await page.getByLabel("Hasta").fill("");
    await leaveField(page);
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(await calls(page)).toEqual([]);
  });

  test("el siguiente cambio válido aplica el valor y quita el aviso", async ({ page }) => {
    await mount(page, { filters: { fecha_fin: "2026-10-10" } });
    await page.getByLabel("Desde").fill("2026-10-20");
    await expect(page.getByRole("alert")).toBeVisible();
    await page.getByLabel("Desde").fill("2026-10-05");
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(await calls(page)).toEqual([["fecha_inicio", "2026-10-05"]]);
  });

  test("volver al valor aplicado quita el aviso sin escribir", async ({ page }) => {
    await mount(page, { filters: { fecha_inicio: "2026-10-05", fecha_fin: "2026-10-10" } });
    await page.getByLabel("Desde").fill("2026-10-20");
    await expect(page.getByRole("alert")).toBeVisible();
    await page.getByLabel("Desde").fill("2026-10-05");
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(await calls(page)).toEqual([]);
  });

  test("limpiar, otro filtro o un rango nuevo desde fuera quitan el aviso", async ({ page }) => {
    const showAlert = async () => {
      await page.getByLabel("Hasta").fill("2026-01-01");
      await expect(page.getByRole("alert")).toBeVisible();
    };
    await mount(page, { filters: { fecha_inicio: "2026-10-10" } });

    await showAlert();
    await page.getByLabel("Cliente").selectOption("2");
    await expect(page.getByRole("alert")).toHaveCount(0);

    await leaveField(page);
    await showAlert();
    await page.evaluate(() => (window as unknown as HarnessWindow).__setFilters({ fecha_inicio: "2026-11-11" }));
    await expect(page.getByRole("alert")).toHaveCount(0);

    await leaveField(page);
    await showAlert();
    await page.getByRole("button", { name: "Limpiar filtros" }).click();
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect((await calls(page)).at(-1)).toEqual(["clear"]);
    await expect(page.getByRole("button", { name: "Limpiar filtros" })).toHaveCount(0);
  });

  test("un id que no está en las opciones se muestra con su texto de respaldo", async ({ page }) => {
    await mount(page, { filters: { cliente: 99 } });
    await expect(page.getByLabel("Cliente").locator("option:checked")).toHaveText("Cliente #99");
    await page.getByLabel("Cliente").selectOption("1");
    await expect(page.getByLabel("Cliente").locator("option")).toHaveText(["Todos los clientes", "ACME", "BETA"]);
    await page.getByLabel("Cliente").selectOption("");
    expect(await calls(page)).toEqual([
      ["cliente", 1],
      ["cliente", null],
    ]);
  });

  test("un error de opciones se ve bajo su campo, que sigue activo y lo describe", async ({ page }) => {
    await mount(page, { filters: { cliente: 99 }, optionsError: "No se pudieron cargar." });
    await expect(page.getByRole("alert")).toHaveText("No se pudieron cargar.");
    await expect(page.getByLabel("Cliente")).toBeEnabled();
    await expect(page.getByLabel("Cliente")).toHaveAccessibleDescription("No se pudieron cargar.");
    await expect(page.getByLabel("Vendedor")).toHaveAccessibleDescription("");
  });

  test("los id no salen del nombre del parámetro, y cada etiqueta enfoca su campo", async ({ page }) => {
    await mount(page, { filters: {} });
    const ids = await page.locator("input, select").evaluateAll((fields) => fields.map((field) => field.id));
    expect(new Set(ids).size).toBe(4);
    for (const id of ids) expect(id).not.toMatch(/^(cliente|vendedor|fecha_\w+)$/);
    for (const label of ["Desde", "Hasta", "Cliente", "Vendedor"]) {
      await page.locator("label", { hasText: label }).click();
      await expect(page.getByLabel(label)).toBeFocused();
    }
  });

  test("un filtro omitido no se pinta, y uno que carga se desactiva", async ({ page }) => {
    await mount(page, { filters: {}, only: "tercero", isLoading: true });
    await expect(page.getByLabel("Cliente")).toBeDisabled();
    await expect(page.locator("label")).toHaveText(["Cliente"]);
    await expect(page.getByRole("button", { name: "Limpiar filtros" })).toHaveCount(0);
  });
});
