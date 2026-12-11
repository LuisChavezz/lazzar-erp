import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";
import { isAcceptedMoneyPaste } from "@/src/utils/moneyPaste";

/**
 * EC-1086: `MoneyInput` REAL montado en Chromium y tecleado con el teclado de
 * Playwright (el cursor y el pegado solo se prueban de verdad en un navegador).
 * Cada campo guarda lo que recibe `onValueChange` como lo haría un formulario:
 * el de texto lo guarda tal cual; el numérico con `Number(raw)` y NaN → 0.
 * `window.__emitted` junta todo lo emitido para comprobar que nunca hay comas.
 *
 * `delay` simula un formulario pesado: el nuevo valor llega al campo (eco) solo
 * `delay` ms después de teclear, a veces con la siguiente tecla ya escrita.
 * `manual` no devuelve el eco: la prueba fija `value` a mano con
 * `__set_<nombre>`. `__remount_<nombre>` cambia la `key` del campo (reinicio).
 * `sdi` guarda `sanitizeDecimalInput(raw, 2)` (como cobros, pólizas, nómina…) y
 * `orEmpty` guarda `raw === "" ? 0 : Number(raw)` y pinta `valor || ""`
 * (como `ProductForm`): consumidores que guardan algo DISTINTO de lo emitido.
 */

const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var MoneyInput = window.__modules[2].MoneyInput;
  var sanitizeDecimalInput = window.__modules[3].sanitizeDecimalInput;
  var h = React.createElement;
  window.__emitted = [];

  function Campo(props) {
    var state = React.useState(props.initial);
    var key = React.useState(0);
    window["__set_" + props.name] = state[1];
    window["__remount_" + props.name] = function () { key[1](function (k) { return k + 1; }); };
    return h("div", null,
      h(MoneyInput, {
        key: key[0],
        name: props.name, "aria-label": props.name, value: props.orEmpty ? state[0] || "" : state[0],
        decimals: props.decimals, allowNegative: props.allowNegative, plain: props.plain,
        onValueChange: function (raw) {
          window.__emitted.push(raw);
          if (props.manual) return;
          var next = raw;
          if (props.sdi) next = sanitizeDecimalInput(raw, 2);
          else if (props.orEmpty) next = raw === "" ? 0 : Number(raw);
          else if (props.numeric) {
            var n = Number(raw);
            next = Number.isNaN(n) ? 0 : n;
          }
          if (props.delay) setTimeout(function () { state[1](next); }, props.delay);
          else state[1](next);
        }
      }),
      h("output", { "data-testid": props.name + "-state" }, JSON.stringify(state[0]))
    );
  }

  ReactDOMClient.createRoot(document.getElementById("root")).render(h("div", null,
    h(Campo, { name: "texto", initial: "" }),
    h(Campo, { name: "numero", initial: 0, numeric: true }),
    h(Campo, { name: "cambio", initial: "", decimals: 6 }),
    h(Campo, { name: "saldo", initial: "", allowNegative: true }),
    h(Campo, { name: "celda", initial: "1250", plain: true }),
    h(Campo, { name: "lentoNum", initial: 8, numeric: true, delay: 150 }),
    h(Campo, { name: "lentoTxt", initial: "8", delay: 150 }),
    h(Campo, { name: "manual", initial: "", manual: true }),
    h(Campo, { name: "manualNum", initial: 0, numeric: true, manual: true }),
    h(Campo, { name: "sdi", initial: "50", sdi: true }),
    h(Campo, { name: "sdiLento", initial: "50", sdi: true, delay: 150 }),
    h(Campo, { name: "orEmpty", initial: 50, orEmpty: true }),
    h(Campo, { name: "orEmptyLento", initial: 50, orEmpty: true, delay: 150 })
  ));
`;

// `localhost` y no `harness.test`: el portapapeles (`navigator.clipboard`) solo
// existe en un contexto seguro, y lo necesitan las pruebas de pegado real.
const ORIGIN = "http://localhost:4599";
let script: string | undefined;

const mount = async (page: Page) => {
  script ??= bundleForBrowser([
    "react",
    "react-dom/client",
    "@/src/components/MoneyInput",
    "@/src/utils/decimal",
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

const input = (page: Page, name: string) => page.locator(`input[name="${name}"]`);
const state = (page: Page, name: string) => page.getByTestId(`${name}-state`);
const emitted = (page: Page) =>
  page.evaluate(() => (window as unknown as { __emitted: string[] }).__emitted);
const caret = (page: Page, name: string) =>
  input(page, name).evaluate((el: HTMLInputElement) => el.selectionStart);

/** Pegado REAL: copia `text` al portapapeles y pulsa Ctrl+V en el campo enfocado. */
const paste = async (page: Page, text: string) => {
  await page.evaluate((value) => navigator.clipboard.writeText(value), text);
  await page.keyboard.press("ControlOrMeta+V");
};

test.describe("isAcceptedMoneyPaste", () => {
  test("acepta comas de miles y textos sin coma", () => {
    for (const text of ["1,250", "1,250.50", "1250.50", "1,250,000", " 1,250 ", "$1,250.50", ""]) {
      expect(isAcceptedMoneyPaste(text), text).toBe(true);
    }
  });

  test("rechaza una coma que no va seguida de exactamente 3 dígitos", () => {
    for (const text of ["3,50", "1.250,50", "1,5", "12,34.5", "1,2345", "1,250,5", "1,"]) {
      expect(isAcceptedMoneyPaste(text), text).toBe(false);
    }
  });
});

test.describe("MoneyInput", () => {
  test("agrupa miles al teclear y el formulario recibe el valor sin comas", async ({ page }) => {
    await mount(page);
    await input(page, "texto").click();
    await page.keyboard.type("1250000.5");
    await expect(input(page, "texto")).toHaveValue("1,250,000.5");
    await expect(state(page, "texto")).toHaveText('"1250000.5"');
    expect((await emitted(page)).some((raw) => raw.includes(","))).toBe(false);
  });

  test("conserva una captura a medias: '12.' y '.5'", async ({ page }) => {
    await mount(page);
    await input(page, "texto").click();
    await page.keyboard.type("1234.");
    await expect(input(page, "texto")).toHaveValue("1,234.");
    await expect(state(page, "texto")).toHaveText('"1234."');

    await input(page, "texto").fill("");
    await input(page, "texto").click();
    await page.keyboard.type(".5");
    await expect(input(page, "texto")).toHaveValue(".5");
    await expect(state(page, "texto")).toHaveText('".5"');
  });

  test("con estado numérico, el punto y los ceros a medias sobreviven", async ({ page }) => {
    await mount(page);
    await input(page, "numero").fill("");
    await input(page, "numero").click();
    await page.keyboard.type("1500.");
    await expect(input(page, "numero")).toHaveValue("1,500.");
    await expect(state(page, "numero")).toHaveText("1500");
    await page.keyboard.type("50");
    await expect(input(page, "numero")).toHaveValue("1,500.50");
    await expect(state(page, "numero")).toHaveText("1500.5");
  });

  test("no deja teclear más decimales que `decimals` y no rellena", async ({ page }) => {
    await mount(page);
    await input(page, "texto").click();
    await page.keyboard.type("10.12345");
    await expect(input(page, "texto")).toHaveValue("10.12");
    await expect(state(page, "texto")).toHaveText('"10.12"');

    await input(page, "cambio").click();
    await page.keyboard.type("17.12345678");
    await expect(input(page, "cambio")).toHaveValue("17.123456");
    await expect(state(page, "cambio")).toHaveText('"17.123456"');
  });

  test("el signo menos solo se acepta con allowNegative", async ({ page }) => {
    await mount(page);
    await input(page, "texto").click();
    await page.keyboard.type("-1500");
    await expect(input(page, "texto")).toHaveValue("1,500");
    await expect(state(page, "texto")).toHaveText('"1500"');

    await input(page, "saldo").click();
    await page.keyboard.type("-1500.25");
    await expect(input(page, "saldo")).toHaveValue("-1,500.25");
    await expect(state(page, "saldo")).toHaveText('"-1500.25"');
  });

  test.describe("pegado real", () => {
    test.beforeEach(async ({ context }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: ORIGIN });
    });

    test("con o sin comas de miles da lo mismo", async ({ page }) => {
      await mount(page);
      for (const [text, shown, raw] of [
        ["1,250,000.50", "1,250,000.50", "1250000.50"],
        ["1250000.50", "1,250,000.50", "1250000.50"],
        ["1,250", "1,250", "1250"],
      ]) {
        await input(page, "texto").fill("");
        await input(page, "texto").click();
        await paste(page, text);
        await expect(input(page, "texto")).toHaveValue(shown);
        await expect(state(page, "texto")).toHaveText(JSON.stringify(raw));
      }
      expect((await emitted(page)).some((raw) => raw.includes(","))).toBe(false);
    });

    test("una coma que no separa miles se rechaza y el campo conserva su valor", async ({ page }) => {
      await mount(page);
      await input(page, "texto").click();
      await page.keyboard.type("777");
      for (const text of ["3,50", "1.250,50", "1,5", "12,34.5"]) {
        await input(page, "texto").selectText();
        await paste(page, text);
        await expect(input(page, "texto")).toHaveValue("777");
        await expect(state(page, "texto")).toHaveText('"777"');
      }
    });

    test("pegar sobre una selección reemplaza solo lo seleccionado", async ({ page }) => {
      await mount(page);
      await input(page, "texto").click();
      await page.keyboard.type("1234567");
      // "1,|234|,567": se reemplaza "234" por "9,999".
      await input(page, "texto").evaluate((el: HTMLInputElement) => el.setSelectionRange(2, 5));
      await paste(page, "9,999");
      await expect(input(page, "texto")).toHaveValue("19,999,567");
      await expect(state(page, "texto")).toHaveText('"19999567"');
    });
  });

  test("borrar junto a una coma borra el dígito y el cursor no salta", async ({ page }) => {
    await mount(page);
    await input(page, "texto").click();
    await page.keyboard.type("1234567");
    await expect(input(page, "texto")).toHaveValue("1,234,567");

    // Cursor justo después de la primera coma ("1,|234,567"): Backspace se
    // salta la coma y borra el "1".
    await input(page, "texto").evaluate((el: HTMLInputElement) => el.setSelectionRange(2, 2));
    await page.keyboard.press("Backspace");
    await expect(input(page, "texto")).toHaveValue("234,567");
    await expect(state(page, "texto")).toHaveText('"234567"');
    expect(await caret(page, "texto")).toBe(0);

    // Insertar a media cifra reagrupa sin mandar el cursor al final.
    await input(page, "texto").evaluate((el: HTMLInputElement) => el.setSelectionRange(3, 3));
    await page.keyboard.type("9");
    await expect(input(page, "texto")).toHaveValue("2,349,567");
    expect(await caret(page, "texto")).toBe(5);

    // Delete con el cursor delante de una coma borra el dígito que le sigue.
    await input(page, "texto").evaluate((el: HTMLInputElement) => el.setSelectionRange(1, 1));
    await page.keyboard.press("Delete");
    await expect(input(page, "texto")).toHaveValue("249,567");
    await expect(state(page, "texto")).toHaveText('"249567"');
  });

  test("un cambio externo de `value` (string o número) se pinta formateado sin emitir", async ({ page }) => {
    await mount(page);
    await expect(input(page, "celda")).toHaveValue("1,250");
    await page.evaluate(() => {
      const w = window as unknown as Record<string, (v: unknown) => void>;
      w.__set_texto("98765.43");
      w.__set_numero(4500000.5);
    });
    await expect(input(page, "texto")).toHaveValue("98,765.43");
    await expect(input(page, "numero")).toHaveValue("4,500,000.5");
    expect(await emitted(page)).toEqual([]);

    await page.evaluate(() => (window as unknown as Record<string, (v: unknown) => void>).__set_numero(0));
    await expect(input(page, "numero")).toHaveValue("0");
  });

  test("vaciar el campo emite '' y conserva inputMode decimal", async ({ page }) => {
    await mount(page);
    await input(page, "texto").click();
    await page.keyboard.type("15");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    await expect(state(page, "texto")).toHaveText('""');
    await expect(input(page, "texto")).toHaveAttribute("inputmode", "decimal");
    await expect(input(page, "celda")).toHaveAttribute("inputmode", "decimal");
  });
});

/**
 * Formulario pesado (EC-1086, verificación en vivo): el eco del valor llega
 * tarde, ya con la siguiente tecla escrita. Antes del arreglo `MoneyInput`
 * tomaba ese eco viejo como un cambio externo y reescribía el texto ("75.05"
 * terminaba en "75" o en "7.5").
 */
test.describe("eco tardío del formulario", () => {
  const setValue = (page: Page, name: string, value: unknown) =>
    page.evaluate(([n, v]) => (window as unknown as Record<string, (x: unknown) => void>)[`__set_${n}`](v), [
      name,
      value,
    ] as const);

  for (const [name, numeric] of [
    ["lentoNum", true],
    ["lentoTxt", false],
  ] as const) {
    for (const [typed, shown] of [
      ["75.05", "75.05"],
      ["8.", "8."],
      ["1250000.00", "1,250,000.00"],
    ] as const) {
      test(`${numeric ? "numérico" : "string"}: "${typed}" tecleado con eco a 150 ms queda "${shown}"`, async ({ page }) => {
        await mount(page);
        await input(page, name).selectText();
        await page.keyboard.type(typed, { delay: 100 });
        await page.waitForTimeout(500);
        await expect(input(page, name)).toHaveValue(shown);
        const raw = typed;
        await expect(state(page, name)).toHaveText(numeric ? String(Number(raw)) : JSON.stringify(raw));
      });
    }
  }

  test("un eco fuera de orden de un valor viejo no reescribe lo tecleado", async ({ page }) => {
    for (const [name, older, newer] of [
      ["manual", "7", "75"],
      ["manualNum", 7, 75],
    ] as const) {
      await mount(page);
      await input(page, name).selectText();
      await page.keyboard.type("75.");
      await expect(input(page, name)).toHaveValue("75.");
      // Llegan tarde y en desorden los ecos de "75" y de "7".
      await setValue(page, name, newer);
      await setValue(page, name, older);
      await expect(input(page, name)).toHaveValue("75.");
      await page.keyboard.type("05");
      await expect(input(page, name)).toHaveValue("75.05");
    }
  });

  test("un cambio externo real se aplica: con el campo sin foco y tras editarlo", async ({ page }) => {
    await mount(page);
    // Carga de datos: llega sin que el usuario haya tocado el campo.
    await setValue(page, "lentoTxt", "1250000.5");
    await expect(input(page, "lentoTxt")).toHaveValue("1,250,000.5");

    // Se edita (eco tardío), se sale del campo y luego otro control lo llena
    // ("Mismo precio para todas", "Usar" el total esperado, "Aplicar IVA").
    await input(page, "lentoTxt").selectText();
    await page.keyboard.type("75.05", { delay: 100 });
    await page.keyboard.press("Tab");
    await page.waitForTimeout(400);
    await expect(input(page, "lentoTxt")).toHaveValue("75.05");
    await setValue(page, "lentoTxt", "12.5");
    await expect(input(page, "lentoTxt")).toHaveValue("12.5");

    // Lo mismo con estado numérico, incluido un valor que ya se había tecleado.
    await input(page, "lentoNum").selectText();
    await page.keyboard.type("7.5", { delay: 100 });
    await page.keyboard.press("Tab");
    await page.waitForTimeout(400);
    await setValue(page, "lentoNum", 7);
    await expect(input(page, "lentoNum")).toHaveValue("7");
  });

  test("al remontar (Limpiar) toma el valor del formulario", async ({ page }) => {
    await mount(page);
    await input(page, "manualNum").selectText();
    await page.keyboard.type("0.");
    await expect(input(page, "manualNum")).toHaveValue("0.");
    await page.evaluate(() => {
      const w = window as unknown as Record<string, (v?: unknown) => void>;
      w.__set_manualNum(0);
      w.__remount_manualNum();
    });
    await expect(input(page, "manualNum")).toHaveValue("0");
  });
});

/**
 * Consumidores que guardan algo distinto de lo emitido: `sanitizeDecimalInput`
 * guarda "" para un "." suelto y `ProductForm` pinta `valor || ""`. Ese valor
 * transformado es un eco, no un cambio externo: antes del arreglo ".5" sobre un
 * importe seleccionado terminaba en 5 y un "0" inicial desaparecía.
 */
test.describe("consumidores que transforman el valor", () => {
  const setValue = (page: Page, name: string, value: unknown) =>
    page.evaluate(([n, v]) => (window as unknown as Record<string, (x: unknown) => void>)[`__set_${n}`](v), [
      name,
      value,
    ] as const);

  for (const name of ["sdi", "sdiLento"]) {
    test(`${name}: ".5" sobre un importe seleccionado queda ".5"`, async ({ page }) => {
      await mount(page);
      await input(page, name).selectText();
      await page.keyboard.type(".5", { delay: 100 });
      await page.waitForTimeout(400);
      await expect(input(page, name)).toHaveValue(".5");
      await expect(state(page, name)).toHaveText('".5"');
    });
  }

  for (const name of ["orEmpty", "orEmptyLento"]) {
    test(`${name}: "0.75" sobre un importe seleccionado no salta y queda "0.75"`, async ({ page }) => {
      await mount(page);
      await input(page, name).selectText();
      await page.keyboard.type("0", { delay: 100 });
      await page.waitForTimeout(300);
      await expect(input(page, name)).toHaveValue("0");
      await page.keyboard.type(".75", { delay: 100 });
      await page.waitForTimeout(400);
      await expect(input(page, name)).toHaveValue("0.75");
      await expect(state(page, name)).toHaveText("0.75");
    });
  }

  test("tras salir del campo, otro control puede volver a fijar un valor tecleado antes", async ({ page }) => {
    // Lo último tecleado es algo que el formulario guarda TRANSFORMADO ("." →
    // "", "0" → ""): sin cerrar la edición al salir, "15000" seguía anotado
    // como eco y el valor que pone otro control se ignoraba.
    for (const [name, earlier, last] of [
      ["sdiLento", "15000", "."],
      ["orEmptyLento", 15000, "0"],
    ] as const) {
      await mount(page);
      await input(page, name).selectText();
      await page.keyboard.type("15000", { delay: 100 });
      await page.keyboard.press("ControlOrMeta+A");
      await page.keyboard.type(last);
      await page.waitForTimeout(400);
      await page.keyboard.press("Tab");
      await page.waitForTimeout(400);
      await expect(input(page, name)).toHaveValue("");
      await setValue(page, name, earlier);
      await expect(input(page, name)).toHaveValue("15,000");
    }
  });

  test("al salir, el texto se iguala con lo que guardó el formulario", async ({ page }) => {
    await mount(page);
    // `sanitizeDecimalInput` guardó "" para el "." suelto: al salir se ve vacío.
    await input(page, "sdi").selectText();
    await page.keyboard.type(".");
    await expect(input(page, "sdi")).toHaveValue(".");
    await page.keyboard.press("Tab");
    await expect(input(page, "sdi")).toHaveValue("");
    await expect(state(page, "sdi")).toHaveText('""');
  });
});
