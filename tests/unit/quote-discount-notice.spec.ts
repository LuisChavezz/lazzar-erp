import { expect, test, type Page } from "@playwright/test";
import { openForm, type FormKind } from "./support/quoteFormHarness";

/**
 * EC-1175 (issue #690): la edición de cotización avisa, junto a los totales, que
 * el descuento global guardado se ajustará al guardar. Monta los formularios
 * reales de alta, edición y Mesa de Control. Corre con `npm run test:unit`.
 */

/** Partida de muestra: no necesita productos del catálogo. */
const line = (id: number, cantidad: number, precio: string) => ({
  id,
  producto: null,
  producto_nombre: null,
  producto_nombre_externo: `MUESTRA ${id}`,
  categoria_producto: null,
  color: null,
  color_nombre: null,
  color_codigo_hex: null,
  precio_unitario: precio,
  subtotal_linea: "0.00",
  tallas: [
    {
      id,
      talla: 1,
      talla_nombre: "M",
      cantidad,
      precio_unitario: precio,
      subtotal_talla: "0.00",
      lleva_bordado: false,
      bordado_config: null,
      lleva_reflejante: false,
      reflejante_config: null,
      lleva_corte_manga: false,
      corte_manga_config: null,
    },
  ],
});

/** Bruto 1000: 300 de la primera partida y 700 de la segunda. */
const LINES = [line(1, 3, "100.00"), line(2, 7, "100.00")];

const open = (page: Page, form: FormKind, descuento: string, detalles = LINES) =>
  openForm(page, form, { document: { descuento_global: descuento, detalles } });

const notice = (page: Page) =>
  page.getByRole("status").filter({ hasText: "El descuento global se ajustará al guardar." });

/** El renglón de los totales que queda justo arriba del aviso. */
const rowAbove = (page: Page) => notice(page).locator("xpath=preceding-sibling::*[1]");

const removeLastLine = (page: Page) =>
  page.getByRole("button", { name: "Eliminar partida" }).last().click();

const setLastPrice = async (page: Page, precio: string) => {
  const input = page.getByLabel(/^Precio unitario/).last();
  await input.fill(precio);
  await input.blur();
};

/** Guarda y devuelve el `descuento_global` de la petición. */
const saveAndReadDiscount = async (page: Page): Promise<string> => {
  await page.locator('button[type="submit"]').click();
  const readWrites = () =>
    page.evaluate(
      () =>
        (window as unknown as { __writes: { body: { pedido: { descuento_global: string } } }[] })
          .__writes,
    );
  await expect.poll(async () => (await readWrites()).length).toBe(1);
  return (await readWrites())[0].body.pedido.descuento_global;
};

test.describe("Edición de cotización", () => {
  test("bruto menor que el descuento: avisa junto a los totales con el importe que se envía", async ({
    page,
  }) => {
    await open(page, "edit", "500.00");
    await expect(notice(page)).toHaveCount(0);

    await removeLastLine(page);
    await expect(notice(page)).toContainText("De MXN 500.00 a MXN 300.00");
    await expect(notice(page)).toContainText(
      "El descuento no puede ser mayor que el subtotal de las partidas.",
    );
    await expect(rowAbove(page)).toContainText("Descuento global");

    expect(await saveAndReadDiscount(page)).toBe("300.00");
    // La vista de éxito reemplaza al formulario: ya no hay nada que ajustar.
    await expect(notice(page)).toHaveCount(0);
  });

  test("el bruto vuelve a cubrir el descuento: el aviso desaparece y se envía el original", async ({
    page,
  }) => {
    await open(page, "edit", "500.00");
    await setLastPrice(page, "10");
    await expect(notice(page)).toContainText("De MXN 500.00 a MXN 370.00");

    await setLastPrice(page, "100");
    await expect(notice(page)).toHaveCount(0);
    expect(await saveAndReadDiscount(page)).toBe("500.00");
  });

  for (const [caso, descuento, detalles] of [
    ["descuento menor que el bruto", "500.00", LINES],
    ["descuento igual al bruto", "1000.00", LINES],
    ["residuos de punto flotante sin descuento", "0.00", [line(1, 3, "0.10"), line(2, 7, "19.99")]],
    ["residuos de punto flotante, igual al bruto", "140.23", [line(1, 3, "0.10"), line(2, 7, "19.99")]],
  ] as const) {
    test(`sin ajuste no hay aviso: ${caso}`, async ({ page }) => {
      await open(page, "edit", descuento, [...detalles]);
      await expect(notice(page)).toHaveCount(0);
      expect(await saveAndReadDiscount(page)).toBe(descuento);
    });
  }

  test("descuento guardado negativo: avisa con su propio motivo y envía 0", async ({ page }) => {
    await open(page, "edit", "-20.00");
    await expect(notice(page)).toContainText("De -MXN 20.00 a MXN 0.00");
    await expect(notice(page)).toContainText("Un descuento no puede ser negativo.");
    await expect(notice(page)).not.toContainText("mayor que el subtotal");
    expect(await saveAndReadDiscount(page)).toBe("0.00");
  });

  test("sin partidas: avisa hasta 0, bajo el subtotal, y envía 0", async ({ page }) => {
    await open(page, "edit", "500.00");
    await removeLastLine(page);
    await removeLastLine(page);
    await expect(notice(page)).toContainText("De MXN 500.00 a MXN 0.00");
    // Con descuento 0 no hay renglón "Descuento global": el aviso queda bajo "Subtotal".
    await expect(rowAbove(page)).toContainText("Subtotal");
    expect(await saveAndReadDiscount(page)).toBe("0.00");
  });
});

test("Mesa de Control: conserva su aviso arriba del formulario, con el código de moneda", async ({
  page,
}) => {
  await openForm(page, "mesa", {
    document: { descuento_global: "500.00", detalles: [line(1, 3, "100.00")], flete: "50.00" },
  });
  await expect(notice(page)).toHaveCount(1);
  await expect(notice(page)).toContainText("De MXN 500.00 a MXN 300.00");
  await expect(page.locator("form").getByText("se ajustará al guardar")).toHaveCount(0);
  // El aviso vecino del gran total usa el mismo formato.
  await expect(page.getByText("Guardado hoy:")).toHaveText(
    "Guardado hoy: MXN 0.00 → se guardará: MXN 58.00",
  );
  expect(await saveAndReadDiscount(page)).toBe("300.00");
});

test("Alta de cotización: no pinta el aviso", async ({ page }) => {
  await openForm(page, "create");
  await expect(page.getByText("Gran Total", { exact: true })).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
});
