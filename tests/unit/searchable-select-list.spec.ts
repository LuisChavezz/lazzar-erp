import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1157: `SearchableSelectList` y los selectores que lo usan, con los
 * componentes REALES en Chromium. Lo elegido se fija arriba al abrir la lista y
 * al cambiar la búsqueda, nunca al hacer clic: así un doble clic actúa sobre la
 * misma fila y lo elegido siempre está en la lista.
 */

const STUBS = {
  "@/src/features/opportunities/hooks/useTransferCandidates": `
    var React = require("react");
    var names = ["Ana", "Beto", "Carla", "Diego"];
    var all = names.map(function (name, i) {
      return { id: i + 1, nombre_completo: name, email: name.toLowerCase() + "@example.test", username: name };
    });
    exports.useTransferCandidates = function () {
      var state = React.useState(all);
      // Una relectura que deja fuera a esos usuarios.
      window.__dropCandidates = function (dropped) {
        state[1](all.filter(function (user) { return !dropped.includes(user.nombre_completo); }));
      };
      return { candidates: state[0], isLoading: false, isInitialError: false, isFetching: false, refetch: function () {} };
    };
  `,
  "@/src/features/opportunities/hooks/useTransferOpportunity": `
    exports.useTransferOpportunity = function () {
      return { isPending: false, mutateAsync: function (v) { window.__confirmed = v.vendedor; return Promise.resolve(); } };
    };
  `,
  "@/src/features/opportunities/hooks/useOpportunityStaleNotice": `
    exports.useOpportunityStaleNotice = function () {};
  `,
};

const HARNESS = `
  var React = window.__modules[0];
  var h = React.createElement;
  var MainDialog = window.__modules[3].MainDialog;
  var options = JSON.parse(document.getElementById("options").textContent);
  var makeItems = function (from, to) {
    var items = [];
    for (var i = from; i <= to; i += 1) items.push({ id: i, name: "Fila " + String(i).padStart(3, "0") });
    return items;
  };
  var common = {
    searchPlaceholder: "Buscar", emptyMessage: "VACIO", noResultsMessage: "SIN-COINCIDENCIAS",
    filterPredicate: function (item, term) { return item.name.toLowerCase().includes(term); },
    getKey: function (item) { return item.id; },
    renderContent: function (item) { return item.name; },
  };
  function App() {
    var state = React.useState({ from: 1, to: options.count, isLoading: false, selected: options.selected || [] });
    var value = state[0];
    window.__set = function (next) { state[1](function (prev) { return Object.assign({}, prev, next); }); };
    var items = makeItems(value.from, value.to);
    if (options.kind === "transfer") {
      return h(window.__modules[7].OpportunityTransferDialog, {
        opportunity: { id: 9, vendedor: 99, vendedor_nombre: "Zoe", nombre: "Prueba" }, onClose: function () {},
      });
    }
    if (options.kind === "list") {
      return h(window.__modules[6].SearchableSelectList, Object.assign({}, common, {
        items: items, maxVisible: options.maxVisible, debounceMs: options.debounceMs,
        isSelected: function (item) { return value.selected.includes(item.id); },
        onSelect: function (item) {
          state[1](function (prev) {
            return Object.assign({}, prev, { selected: prev.selected.includes(item.id)
              ? prev.selected.filter(function (id) { return id !== item.id; })
              : prev.selected.concat(item.id) });
          });
        },
        renderIndicator: function () { return null; },
      }));
    }
    var Picker = options.kind === "single"
      ? window.__modules[4].SingleSelectPickerDialogContent
      : window.__modules[5].MultiSelectPickerDialogContent;
    return h(MainDialog, { open: true, onOpenChange: function () {}, title: "", showCloseButton: false },
      h(Picker, Object.assign({}, common, {
        title: "Selector", subtitle: "Prueba", items: items, isLoading: value.isLoading,
        selectedKey: (options.selected || [])[0] ?? null,
        onCancel: function () {},
        onConfirm: function (result) {
          window.__confirmed = Array.isArray(result) ? result.map(function (item) { return item.id; }) : result.id;
        },
      })));
  }
  window.__modules[1].createRoot(document.getElementById("root")).render(h(window.__modules[2].Theme, null, h(App)));
`;

/** Lo mínimo de layout (no hay Tailwind): lista con scroll, filas de alto fijo e indicador de 20 px. */
const CSS = `
  .w-5 { display: inline-block; width: 20px; height: 20px; vertical-align: top; }
  .w-5 svg { width: 14px; height: 14px; }
  .max-h-60 { max-height: 240px; position: relative; overflow-y: auto; }
  .max-h-60 > button { display: block; width: 100%; height: 46px; margin: 0 0 4px; box-sizing: border-box; }
`;

interface Options {
  kind: "single" | "multi" | "list" | "transfer";
  count?: number;
  selected?: number[];
  maxVisible?: number;
  debounceMs?: number;
}

const ORIGIN = "http://harness.test";
let script: string | undefined;

const mount = async (page: Page, options: Options) => {
  script ??= bundleForBrowser(
    [
      "react", "react-dom/client", "@radix-ui/themes",
      "@/src/components/MainDialog",
      "@/src/components/SingleSelectPickerDialogContent",
      "@/src/components/MultiSelectPickerDialogContent",
      "@/src/components/SearchableSelectList",
      "@/src/features/opportunities/components/OpportunityTransferDialog",
    ],
    { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body><div id="root"></div><script type="application/json" id="options">${JSON.stringify(
    { count: 12, ...options },
  )}</script>${inline(script)}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  await page.goto(`${ORIGIN}/`);
  await expect(rows(page).first()).toBeVisible();
};

const rows = (page: Page) => page.locator("button[aria-pressed]");
const pressed = (page: Page) => page.locator('button[aria-pressed="true"]');
const search = (page: Page) => page.getByRole("searchbox");
const name = (id: number) => `Fila ${String(id).padStart(3, "0")}`;
const names = (...ids: number[]) => ids.map(name);
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const row = (page: Page, id: number) => rows(page).filter({ hasText: name(id) });
const confirmButton = (page: Page) => page.getByRole("button", { name: "Confirmar selección" });
const confirmed = (page: Page) => page.evaluate(() => (window as unknown as { __confirmed: unknown }).__confirmed);
const set = (page: Page, next: object) =>
  page.evaluate((value) => (window as unknown as { __set: (v: object) => void }).__set(value), next);
const scrollTop = (page: Page) => page.locator(".max-h-60").evaluate((list) => list.scrollTop);

/** Dos clics de mouse en el MISMO punto de la pantalla, estén o no las mismas filas. */
const doubleClickAt = async (page: Page, id: number) => {
  await row(page, id).scrollIntoViewIfNeeded();
  const box = (await row(page, id).boundingBox())!;
  await page.mouse.dblclick(box.x + 40, box.y + box.height / 2);
};

for (const kind of ["single", "multi"] as const) {
  test.describe(`selector ${kind === "single" ? "único" : "múltiple"}`, () => {
    test("lo elegido sigue a la vista al buscar otra cosa, y se puede quitar", async ({ page }) => {
      await mount(page, { kind });
      await row(page, 5).click();
      await expect(rows(page)).toHaveText(names(...range(1, 12)));

      await search(page).fill("fila 01");
      await expect(rows(page)).toHaveText(names(5, 10, 11, 12));
      await expect(pressed(page)).toHaveText(names(5));

      // Quitarlo no lo saca de su lugar hasta que cambie la búsqueda.
      await row(page, 5).click();
      await expect(pressed(page)).toHaveCount(0);
      await expect(rows(page)).toHaveText(names(5, 10, 11, 12));
      await expect(confirmButton(page)).toBeDisabled();
      await search(page).fill("fila 011");
      await expect(rows(page)).toHaveText(names(11));
    });

    test("un doble clic actúa sobre la misma fila", async ({ page }) => {
      await mount(page, { kind });
      const expectUntouched = async (...ids: number[]) => {
        await expect(rows(page)).toHaveText(names(...ids));
        await expect(pressed(page)).toHaveCount(0);
      };
      // Sin búsqueda, sin scroll y con scroll.
      await doubleClickAt(page, 3);
      await expectUntouched(...range(1, 12));
      await doubleClickAt(page, 11);
      await expectUntouched(...range(1, 12));
      // Con búsqueda.
      await search(page).fill("fila 01");
      await doubleClickAt(page, 11);
      await expectUntouched(10, 11, 12);
      // Sobre una fijada que no coincide con la búsqueda: se quita y vuelve.
      await row(page, 12).click();
      await search(page).fill("fila 00");
      await expect(rows(page)).toHaveText(names(12, ...range(1, 9)));
      await doubleClickAt(page, 12);
      await expect(rows(page)).toHaveText(names(12, ...range(1, 9)));
      await expect(pressed(page)).toHaveText(names(12));
    });

    test("lo elegido sube al cambiar la búsqueda y al limpiarla, con la lista desde arriba", async ({ page }) => {
      await mount(page, { kind, count: 60 });
      await row(page, 40).click();
      await search(page).fill("fila 0");
      await expect(rows(page).first()).toHaveText(name(40));
      expect(await scrollTop(page)).toBe(0);

      await row(page, 30).click();
      await search(page).fill("");
      await expect(rows(page).first()).toHaveText(name(30));
      await expect(rows(page)).toHaveCount(60);
      expect(await scrollTop(page)).toBe(0);
    });

    test("sin coincidencias, el mensaje sale debajo de lo fijado", async ({ page }) => {
      await mount(page, { kind });
      await search(page).fill("zzz");
      await expect(page.getByText("SIN-COINCIDENCIAS")).toBeVisible();
      await expect(rows(page)).toHaveCount(0);
      await search(page).fill("");
      await expect(page.getByText("SIN-COINCIDENCIAS")).toHaveCount(0);

      await row(page, 5).click();
      await search(page).fill("zzz");
      await expect(rows(page)).toHaveText(names(5));
      const message = await page.getByText("SIN-COINCIDENCIAS").boundingBox();
      expect(message!.y).toBeGreaterThan((await row(page, 5).boundingBox())!.y);
      // Lo fijado SÍ coincide: no se dice que no hay resultados.
      await search(page).fill("fila 005");
      await expect(rows(page)).toHaveText(names(5));
      await expect(page.getByText("SIN-COINCIDENCIAS")).toHaveCount(0);
    });
  });
}

test("único: lo ya vinculado abre fijo arriba y elegir otro no mueve ninguna fila", async ({ page }) => {
  await mount(page, { kind: "single", selected: [8] });
  const order = names(8, ...range(1, 7), ...range(9, 12));
  await expect(rows(page)).toHaveText(order);
  await row(page, 3).click();
  await expect(rows(page)).toHaveText(order);
  await expect(pressed(page)).toHaveText(names(3));
  await confirmButton(page).click();
  expect(await confirmed(page)).toBe(3);
});

test("único: no se confirma si lo elegido ya no está en la lista", async ({ page }) => {
  await mount(page, { kind: "single" });
  await row(page, 5).click();
  await expect(confirmButton(page)).toBeEnabled();
  await set(page, { from: 6 });
  await expect(pressed(page)).toHaveCount(0);
  await expect(confirmButton(page)).toBeDisabled();
  await row(page, 7).click();
  await expect(confirmButton(page)).toBeEnabled();
});

test("único: un valor vinculado que la lista no ofrece no se puede confirmar al abrir", async ({ page }) => {
  await mount(page, { kind: "single", selected: [500] });
  await expect(confirmButton(page)).toBeDisabled();
});

test("múltiple: marcar varias seguidas no mueve la lista, y se confirma en el orden de los ítems", async ({ page }) => {
  await mount(page, { kind: "multi", count: 60 });
  await row(page, 33).scrollIntoViewIfNeeded();
  const top = await scrollTop(page);
  expect(top).toBeGreaterThan(0);
  for (const id of [33, 32, 31]) {
    const box = (await row(page, id).boundingBox())!;
    await page.mouse.click(box.x + 40, box.y + box.height / 2);
    expect(await scrollTop(page)).toBe(top);
  }
  await expect(rows(page)).toHaveText(names(...range(1, 60)));
  await search(page).fill("fila 005");
  await row(page, 5).click();
  await expect(rows(page)).toHaveText(names(31, 32, 33, 5));
  await confirmButton(page).click();
  expect(await confirmed(page)).toEqual([5, 31, 32, 33]);
});

test("múltiple: la selección sobrevive a un refresco sin ítems y queda fija al volver", async ({ page }) => {
  await mount(page, { kind: "multi" });
  await row(page, 5).click();
  await row(page, 9).click();
  // Como `ReceptionLinesSelectorDialog`: cargando y con la lista vacía.
  await set(page, { to: 0, isLoading: true });
  await expect(rows(page)).toHaveCount(0);
  await expect(confirmButton(page)).toBeDisabled();
  await set(page, { to: 12, isLoading: false });
  await expect(rows(page)).toHaveText(names(5, 9, ...range(1, 4), ...range(6, 8), 10, 11, 12));
  await expect(pressed(page)).toHaveText(names(5, 9));
});

test.describe("lista", () => {
  test("ítems que se vacían y vuelven con la lista montada: lo elegido queda fijo arriba", async ({ page }) => {
    await mount(page, { kind: "list", count: 6, selected: [] });
    await row(page, 4).click();
    await set(page, { to: 0 });
    await expect(page.getByText("VACIO")).toBeVisible();
    await expect(page.getByText("SIN-COINCIDENCIAS")).toHaveCount(0);
    await set(page, { to: 6 });
    await expect(rows(page)).toHaveText(names(4, 1, 2, 3, 5, 6));
  });

  test("lo elegido por otra vía se pinta aunque no coincida, y no se va al quitarlo", async ({ page }) => {
    await mount(page, { kind: "list" });
    await search(page).fill("fila 01");
    await set(page, { selected: [3] });
    await expect(rows(page)).toHaveText(names(10, 11, 12, 3));
    await doubleClickAt(page, 3);
    await expect(rows(page)).toHaveText(names(10, 11, 12, 3));
    await expect(pressed(page)).toHaveText(names(3));
    await set(page, { selected: [] });
    await expect(rows(page)).toHaveText(names(10, 11, 12, 3));
    await search(page).fill("fila 010");
    await expect(rows(page)).toHaveText(names(10));
  });

  test("con espera, el orden sigue a la búsqueda aplicada y no al texto", async ({ page }) => {
    await page.clock.install();
    await mount(page, { kind: "list", debounceMs: 300 });
    await search(page).fill("fila 01");
    await row(page, 5).click();
    await expect(rows(page)).toHaveText(names(...range(1, 12)));
    await page.clock.runFor(400);
    await expect(rows(page)).toHaveText(names(5, 10, 11, 12));
  });

  test("maxVisible: cada elegida agrega una fila al final, sin mover las demás", async ({ page }) => {
    await mount(page, { kind: "list", count: 20, maxVisible: 4 });
    await expect(rows(page)).toHaveText(names(1, 2, 3, 4));
    await expect(page.getByText("Mostrando 4 de 20.")).toBeVisible();
    for (let id = 1; id <= 9; id += 1) {
      await row(page, id).click();
      await expect(rows(page)).toHaveText(names(...range(1, id + 4)));
    }
    await expect(page.getByText("Mostrando 13 de 20.")).toBeVisible();
    // Quitar tampoco saca filas, ni siquiera la última.
    await row(page, 2).click();
    await doubleClickAt(page, 13);
    await expect(rows(page)).toHaveText(names(...range(1, 13)));
    await row(page, 9).click();
    await expect(rows(page)).toHaveText(names(...range(1, 13)));
  });

  test("maxVisible: lo elegido fuera del tope siempre se pinta", async ({ page }) => {
    await mount(page, { kind: "list", count: 20, maxVisible: 4, selected: [15] });
    await expect(rows(page)).toHaveText(names(15, 1, 2, 3, 4));
    await set(page, { selected: [15, 18] });
    await expect(rows(page)).toHaveText(names(15, 1, 2, 3, 4, 18));
    // Lo que se agrega después va detrás de lo ya pintado.
    await row(page, 1).click();
    await expect(rows(page)).toHaveText(names(15, 1, 2, 3, 4, 18, 5));
    await search(page).fill("fila 01");
    await expect(rows(page)).toHaveText(names(1, 15, 18, 10, 11, 12, 13));
  });
});

test("transferir oportunidad: el elegido sigue a la vista al buscar y es a quien se transfiere", async ({ page }) => {
  await mount(page, { kind: "transfer" });
  await rows(page).filter({ hasText: "Carla" }).dblclick();
  await expect(rows(page)).toHaveText([/^Ana/, /^Beto/, /^Carla/, /^Diego/]);
  await search(page).fill("beto");
  await expect(rows(page)).toHaveText([/^Carla/, /^Beto/]);
  await expect(pressed(page)).toHaveText(/^Carla/);
  await expect(page.getByRole("note")).toContainText("Carla");
  await page.getByRole("button", { name: "Transferir" }).click();
  await expect.poll(() => confirmed(page)).toBe(3);
});

test("transferir oportunidad: si el elegido sale de la lista no se transfiere hasta elegir a otro", async ({ page }) => {
  await mount(page, { kind: "transfer" });
  const transferir = page.getByRole("button", { name: "Transferir" });
  const dropCandidates = (...dropped: string[]) =>
    page.evaluate(
      (value) => (window as unknown as { __dropCandidates: (v: string[]) => void }).__dropCandidates(value),
      dropped,
    );
  await expect(transferir).toBeDisabled();
  await rows(page).filter({ hasText: "Carla" }).click();
  await expect(transferir).toBeEnabled();

  await dropCandidates("Carla");
  await expect(rows(page)).toHaveText([/^Ana/, /^Beto/, /^Diego/]);
  await expect(transferir).toBeDisabled();
  await expect(page.getByRole("note")).toContainText("al nuevo vendedor");
  // Ni con Enter ni con un envío que se salte el botón deshabilitado.
  await search(page).press("Enter");
  await page.locator("form").evaluate((form: HTMLFormElement) => form.requestSubmit());
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await confirmed(page)).toBeUndefined();

  await rows(page).filter({ hasText: "Diego" }).click();
  await expect(transferir).toBeEnabled();
  await transferir.click();
  await expect.poll(() => confirmed(page)).toBe(4);
});
