import { expect, test, type Page } from "@playwright/test";
import { mountRfid, ZPL_FIXTURE, type HarnessOptions, type HarnessWindow, type ZplBatch } from "./support/rfidPrintHarness";

/**
 * EC-1156: reimprimir y copiar desde el detalle de una impresión RFID. Monta el
 * diálogo REAL con el backend y Browser Print simulados: cada etiqueta sale con
 * su propio EPC, idéntica a la que generó el backend.
 */

const lote = ZPL_FIXTURE.variante;
const zpl = (...numeros: number[]) => numeros.map((numero) => lote.zpl_individual[numero - 1]);

type Estado = "PENDIENTE" | "IMPRESO" | "LEIDO" | "CANCELADO";

const detailOf = (batch: ZplBatch, overrides: Record<string, unknown> = {}, estados: Record<number, Estado> = {}) => ({
  id: 42, folio: "LAB-000042", empresa: 1, sucursal: 1, usuario: 1, producto: 1, producto_variante: 7,
  producto_nombre: "Prenda", producto_variante_nombre: null, sku: "SKU-7", codigo_producto: null,
  cantidad: batch.zpl_individual.length, rfid_mode: batch.rfid_mode, printer_name: null, printer_address: null,
  status: "EXITO", observaciones: null, created_at: "2026-11-05T12:09:00-06:00", updated_at: "2026-11-05T12:09:00-06:00",
  zpl_enviado: batch.zpl_individual[0],
  etiquetas: batch.rfid_mode
    ? batch.etiquetas.map(({ n, epc, serial, barcode_value }) => ({
        id: 100 + n, impresion: 42, epc, serial, barcode_value, estado: estados[n] ?? "IMPRESO", created_at: "", updated_at: "",
      }))
    : [],
  ...overrides,
});

const open = async (page: Page, detail: unknown, options: Partial<HarnessOptions> = {}) => {
  const harness = await mountRfid(page, {
    entry: "@/src/features/rfid-labels/components/RfidLabelDetailDialog",
    render: `function App() {
      var state = React.useState(true);
      var mounted = React.useState(true);
      // Desmontar la vista completa, como "atrás" del navegador.
      window.__unmount = function () { mounted[1](false); };
      return mounted[0] ? h(Entry.RfidLabelDetailDialog, { etiquetaId: 42, open: state[0], onOpenChange: state[1] }) : null;
    }`,
    detail: () => detail,
    ...options,
  });
  await expect(page.getByRole("heading", { name: "Impresión Zebra" })).toBeVisible();
  return harness;
};

const row = (page: Page, numero: number, total = 5) =>
  page.getByRole("button", { name: new RegExp(`Etiqueta ${numero} de ${total}(?!\\d)`) });
const selectedRows = (page: Page) => page.locator('button[aria-pressed="true"]');
const printButton = (page: Page) => page.getByRole("button", { name: /^(Imprimir|Enviando)/ });
const copyButton = (page: Page) => page.getByRole("button", { name: "Copiar" });
const pick = async (page: Page, ...numeros: number[]) => {
  for (const numero of numeros) await row(page, numero).click();
};

test("con el SDK real, salen solo las elegidas, en el orden del lote y byte por byte", async ({ page }) => {
  const harness = await open(page, detailOf(lote), { realSdk: true });
  await expect(selectedRows(page)).toHaveCount(0);
  await expect(page.getByText("No se puede imprimir: Selecciona al menos una etiqueta.")).toBeVisible();
  await expect(page.getByText(/Es solo una muestra: el ZPL de la etiqueta 1\./)).toBeVisible();

  await pick(page, 5, 2, 3);
  await expect(page.getByText("3 de 5 seleccionadas")).toBeVisible();
  await expect(page.locator("pre")).toHaveText(zpl(2)[0]);
  await expect(page.getByText(/ZPL de la etiqueta 2 .*la primera de las 3 seleccionadas/)).toBeVisible();

  await page.getByRole("button", { name: "Imprimir 3 etiquetas" }).click();
  await expect(page.getByText("3 etiquetas enviadas a Zebra de prueba")).toBeVisible();
  expect(harness.writes).toEqual(zpl(2, 3, 5));
  expect(harness.registered).toEqual([]);
  await expect(selectedRows(page)).toHaveCount(0);
  expect(harness.errors).toEqual([]);
});

test("copiar junta el ZPL de las elegidas en el orden del lote", async ({ page }) => {
  const harness = await open(page, detailOf(lote));
  await expect(copyButton(page)).toBeDisabled();
  await expect(page.getByText("No se puede copiar: Selecciona al menos una etiqueta.")).toBeVisible();
  await pick(page, 4, 2);
  await copyButton(page).click();
  await expect(page.getByText("ZPL de 2 etiquetas copiado al portapapeles")).toBeVisible();
  expect(await harness.copied()).toEqual([zpl(2, 4).join("\n")]);
});

test("se copia sin impresora, pero no se imprime", async ({ page }) => {
  const harness = await open(page, detailOf(lote), { noPrinter: true });
  await pick(page, 3);
  await expect(printButton(page)).toBeDisabled();
  await expect(printButton(page)).toHaveAttribute("title", "Necesitas una impresora detectada por Browser Print.");
  await copyButton(page).click();
  await expect.poll(harness.copied).toEqual(zpl(3));
});

test("con una sola etiqueta llega seleccionada", async ({ page }) => {
  const batch: ZplBatch = { ...lote, etiquetas: lote.etiquetas.slice(0, 1), zpl_individual: zpl(1) };
  const harness = await open(page, detailOf(batch));
  await expect(row(page, 1, 1)).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Imprimir etiqueta" }).click();
  await expect(page.getByText("Etiqueta enviada a Zebra de prueba")).toBeVisible();
  expect(await harness.sends()).toEqual(zpl(1));
});

test("LAB-000021 (formato viejo) sale tal cual", async ({ page }) => {
  const harness = await open(page, detailOf(ZPL_FIXTURE.textoSinPuntos));
  await printButton(page).click();
  await expect.poll(harness.sends).toEqual(ZPL_FIXTURE.textoSinPuntos.zpl_individual);
});

test("sin RFID reenvía el ZPL guardado, una vez y sin selector", async ({ page }) => {
  const harness = await open(page, detailOf(ZPL_FIXTURE.sinRfid));
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  await copyButton(page).click();
  await printButton(page).click();
  await expect(page.getByText("Etiqueta enviada a Zebra de prueba")).toBeVisible();
  expect(await harness.sends()).toEqual([ZPL_FIXTURE.sinRfid.zpl_individual[0]]);
  expect(await harness.copied()).toEqual([ZPL_FIXTURE.sinRfid.zpl_individual[0]]);
});

test("sin ZPL guardado no hay nada que elegir ni enviar", async ({ page }) => {
  await open(page, detailOf(lote, { zpl_enviado: null }));
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  await expect(printButton(page)).toBeDisabled();
  await expect(copyButton(page)).toBeDisabled();
  await expect(page.getByText("No se puede imprimir: Sin ZPL registrado para esta impresión.")).toBeVisible();
});

for (const [caso, etiquetas] of [["vacías", []], ["ausentes", undefined]] as const) {
  test(`con etiquetas ${caso} en una impresión RFID no envía el ZPL guardado`, async ({ page }) => {
    await open(page, detailOf(lote, { etiquetas }));
    await expect(printButton(page)).toBeDisabled();
    await expect(page.getByText("No se puede imprimir: Esta impresión no tiene etiquetas RFID registradas.")).toBeVisible();
  });
}

test("si una elegida no se puede reconstruir no sale ninguna, y dice cuál", async ({ page }) => {
  const detail = detailOf(lote);
  detail.etiquetas[3].epc = "MAL";
  const harness = await open(page, detail);
  await pick(page, 2, 4);
  await expect(printButton(page)).toBeDisabled();
  await expect(copyButton(page)).toBeDisabled();
  await expect(page.getByText(/No se puede imprimir: No se puede reconstruir la etiqueta 4 .*24 caracteres/)).toBeVisible();
  await pick(page, 4);
  await printButton(page).click();
  await expect.poll(harness.sends).toEqual(zpl(2));
});

test("un ZPL de otra impresión se rechaza", async ({ page }) => {
  await open(page, detailOf(lote, { zpl_enviado: ZPL_FIXTURE.producto.zpl_individual[0] }));
  await pick(page, 1);
  await expect(printButton(page)).toBeDisabled();
  await expect(page.getByText(/No se puede imprimir: .*no es de ninguna etiqueta de esta impresión/)).toBeVisible();
});

for (const outcome of ["error", "throw"] as const) {
  test(`fallo a medio envío (${outcome}): siguen elegidas la que falló y las que faltaban`, async ({ page }) => {
    const harness = await open(page, detailOf(lote), { outcomes: ["ok", outcome] });
    await pick(page, 1, 2, 4, 5);
    await printButton(page).click();
    await expect(page.getByRole("alert")).toContainText("Enviadas: 1 de 4. No se pudo enviar la etiqueta 2 ");
    await expect(page.getByRole("alert")).toContainText(outcome === "error" ? "Sin papel" : "El agente se cerró");
    expect(await harness.sends()).toEqual(zpl(1, 2));
    for (const numero of [2, 4, 5]) await expect(row(page, numero)).toHaveAttribute("aria-pressed", "true");
    await expect(selectedRows(page)).toHaveCount(3);

    // El reintento manda exactamente lo que faltaba y quita el aviso.
    await printButton(page).click();
    await expect(page.getByText("3 etiquetas enviadas a Zebra de prueba")).toBeVisible();
    expect(await harness.sends()).toEqual(zpl(1, 2, 2, 4, 5));
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
}

test("sin confirmación: esa se deselecciona, no se cierra mientras tanto y lo tardío no cuenta", async ({ page }) => {
  await page.clock.install();
  const harness = await open(page, detailOf(lote), { outcomes: ["ok", "silent"] });
  await pick(page, 1, 3, 4, 5);
  await printButton(page).click();
  await expect(page.getByRole("button", { name: "Enviando 2 de 4..." })).toBeDisabled();

  // Ni Esc, ni la X, ni "Cerrar" cierran a medio envío.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
  await page.getByRole("button", { name: "Cerrar diálogo" }).click();
  await expect(page.getByText("Espera a que termine el envío a la impresora.")).toHaveCount(1);
  await expect(page.getByRole("dialog")).toBeVisible();

  await page.clock.fastForward(15_000);
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Enviadas: 1 de 4. Browser Print no confirmó la etiqueta 3 ");
  await expect(alert).toContainText("pudo haber salido");
  await expect(row(page, 3)).toHaveAttribute("aria-pressed", "false");
  for (const numero of [4, 5]) await expect(row(page, numero)).toHaveAttribute("aria-pressed", "true");
  await expect(selectedRows(page)).toHaveCount(2);

  await page.evaluate(() => (window as unknown as HarnessWindow).__callbacks[1].success(""));
  await expect(alert).toBeVisible();
  expect(await harness.sends()).toEqual(zpl(1, 3));

  // Al terminar sí se cierra.
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("dos clics en el mismo tick envían una sola vez", async ({ page }) => {
  const harness = await open(page, detailOf(lote));
  await pick(page, 2, 3);
  await printButton(page).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(page.getByText("2 etiquetas enviadas a Zebra de prueba")).toBeVisible();
  expect(await harness.sends()).toEqual(zpl(2, 3));
});

test("una cancelada no se puede elegir, pendientes y leídas sí", async ({ page }) => {
  await open(page, detailOf(lote, {}, { 1: "CANCELADO", 2: "PENDIENTE", 3: "LEIDO" }));
  await expect(row(page, 1)).toHaveAttribute("aria-disabled", "true");
  await expect(row(page, 1)).toContainText("Cancelada: no se puede reimprimir.");
  await row(page, 1).click({ force: true });
  await expect(selectedRows(page)).toHaveCount(0);
  await pick(page, 2, 3);
  await expect(selectedRows(page)).toHaveCount(2);
  await expect(printButton(page)).toBeEnabled();
});

test("una elegida que se cancela en una relectura deja de contar", async ({ page }) => {
  const detail = detailOf(lote);
  await open(page, detail);
  await pick(page, 2, 3);
  detail.etiquetas[1].estado = "CANCELADO";
  await page.evaluate(() => (window as unknown as HarnessWindow).__client.invalidateQueries());
  await expect(row(page, 2)).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("1 de 5 seleccionada", { exact: false })).toBeVisible();
});

test("sin C-WMS-ETIQUETAS se ve todo, con ambos botones deshabilitados y el motivo", async ({ page }) => {
  await open(page, detailOf(lote), { permissions: ["R-WMS-ETIQUETAS"] });
  await pick(page, 2);
  await expect(printButton(page)).toBeDisabled();
  await expect(copyButton(page)).toBeDisabled();
  const motivo = "No tienes permiso para reimprimir etiquetas ni copiar su ZPL.";
  await expect(page.getByText(`No se puede imprimir: ${motivo}`)).toBeVisible();
  await expect(page.getByText(`No se puede copiar: ${motivo}`)).toBeVisible();
});

test("sin permiso tampoco se reenvía una impresión sin RFID", async ({ page }) => {
  await open(page, detailOf(ZPL_FIXTURE.sinRfid), { permissions: ["R-WMS-ETIQUETAS"] });
  await expect(printButton(page)).toBeDisabled();
  await expect(copyButton(page)).toBeDisabled();
});

/** Lote grande con EPC válidos (el ZPL guardado es el de la etiqueta 1 real). */
const loteGrande = (n: number): ZplBatch => ({
  rfid_mode: true,
  etiquetas: Array.from({ length: n }, (_, i) => ({
    n: i + 1, serial: String(i + 1), barcode_value: "X",
    epc: i === 0 ? lote.etiquetas[0].epc : `ABCDEF0123456789${(i + 1).toString(16).toUpperCase().padStart(8, "0")}`,
  })),
  zpl_individual: zpl(1),
});

test("con 1000 etiquetas pinta 50 filas, busca por EPC y fija lo elegido", async ({ page }) => {
  await open(page, detailOf(loteGrande(1000)));
  const rows = page.locator("button[aria-pressed]");
  await expect(rows).toHaveCount(50);
  const search = page.getByRole("searchbox");
  for (const term of ["ABCDEF01234567890000 0384", "00000384", "EPC: ABCDEF0123456789...00000384", "abcdef012345678900000384"]) {
    await search.fill(term);
    await expect(rows).toHaveCount(1);
    await expect(row(page, 900, 1000)).toBeVisible();
  }
  await row(page, 900, 1000).click();
  await search.fill("000003E8");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Etiqueta 900 de 1000");
});

test("no deja elegir más de 100, y lo explica", async ({ page }) => {
  await open(page, detailOf(loteGrande(160)));
  await page.evaluate(async () => {
    for (let i = 0; i < 101; i += 1) {
      const next = document.querySelector<HTMLButtonElement>('button[aria-pressed="false"]:not([aria-disabled])');
      if (!next) break;
      next.click();
      await new Promise((resolve) => setTimeout(resolve));
    }
  });
  await expect(page.getByText(/100 de 160 seleccionadas\. Llegaste al máximo de 100 etiquetas por envío/)).toBeVisible();
  await expect(selectedRows(page)).toHaveCount(100);
  const next = page.locator('button[aria-pressed="false"]').first();
  await expect(next).toHaveAttribute("aria-disabled", "true");
  await expect(next).toContainText("Máximo de etiquetas alcanzado.");
  // Quitar una libera el lugar.
  await selectedRows(page).first().click();
  await expect(page.getByText("99 de 160 seleccionadas", { exact: true })).toBeVisible();
  await expect(page.locator('button[aria-pressed="false"]').nth(1)).not.toHaveAttribute("aria-disabled");
});

const unconfirmedNotice = (page: Page) => page.getByRole("status").filter({ hasText: "Sin confirmar: pudieron haber salido" });
const unconfirmedRows = (page: Page) => unconfirmedNotice(page).getByRole("listitem");
const printed = (numero: number) => {
  const { epc } = lote.etiquetas[numero - 1];
  return `Etiqueta ${numero} · EPC: ${epc.slice(0, 16)}...${epc.slice(-8)}`;
};
/** Imprime y deja vencer el tope de la etiqueta que no responde. */
const printUntilTimeout = async (page: Page, sends: () => Promise<string[]>, expected: number) => {
  await printButton(page).click();
  await expect.poll(async () => (await sends()).length).toBe(expected);
  await page.clock.fastForward(15_000);
};

test("la etiqueta sin confirmar sigue señalada después de enviar el resto", async ({ page }) => {
  await page.clock.install();
  const harness = await open(page, detailOf(lote), { outcomes: ["ok", "silent"] });
  await pick(page, 1, 3, 4, 5);
  await printUntilTimeout(page, harness.sends, 2);
  await expect(unconfirmedRows(page)).toHaveText([printed(3)]);

  await page.getByRole("button", { name: "Imprimir 2 etiquetas" }).click();
  await expect(page.getByText("2 etiquetas enviadas a Zebra de prueba")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(unconfirmedRows(page)).toHaveText([printed(3)]);
  await expect(row(page, 3)).toContainText("Sin confirmar");
  await expect(row(page, 4)).not.toContainText("Sin confirmar");

  // Una relectura no la borra, ni la búsqueda que saca su fila de la lista.
  await page.evaluate(() => (window as unknown as HarnessWindow).__client.invalidateQueries());
  await page.getByRole("searchbox").fill(lote.etiquetas[0].epc.slice(-8));
  await expect(row(page, 3)).toHaveCount(0);
  await expect(unconfirmedRows(page)).toHaveText([printed(3)]);
});

test("varias sin confirmar se acumulan y solo su propia confirmación las quita", async ({ page }) => {
  await page.clock.install();
  const harness = await open(page, detailOf(lote), { outcomes: ["silent", "silent", "silent", "error", "ok"] });
  await pick(page, 4);
  await printUntilTimeout(page, harness.sends, 1);
  await expect(unconfirmedRows(page)).toHaveText([printed(4)]);
  await pick(page, 2);
  await printUntilTimeout(page, harness.sends, 2);
  await expect(unconfirmedRows(page)).toHaveText([printed(2), printed(4)]);

  // Un reenvío que tampoco se confirma, o que falla, conserva la marca.
  await pick(page, 4);
  await printUntilTimeout(page, harness.sends, 3);
  await expect(page.getByRole("alert")).toContainText("no confirmó la etiqueta 4");
  await expect(unconfirmedRows(page)).toHaveText([printed(2), printed(4)]);
  await pick(page, 4);
  await printButton(page).click();
  await expect(page.getByRole("alert")).toContainText("No se pudo enviar la etiqueta 4");
  await expect(unconfirmedRows(page)).toHaveText([printed(2), printed(4)]);

  // Sigue elegida tras el error: confirmada, solo se quita la suya.
  await printButton(page).click();
  await expect(unconfirmedRows(page)).toHaveText([printed(2)]);
  await expect(row(page, 4)).not.toContainText("Sin confirmar");
  await expect(row(page, 2)).toContainText("Sin confirmar");
});

const unloadBlocked = (page: Page) =>
  page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));

test("recargar pide confirmación solo durante el envío", async ({ page }) => {
  const harness = await open(page, detailOf(lote), { outcomes: ["silent"] });
  await pick(page, 1);
  expect(await unloadBlocked(page)).toBe(false);
  await printButton(page).click();
  await expect.poll(async () => (await harness.sends()).length).toBe(1);
  expect(await unloadBlocked(page)).toBe(true);
  await page.evaluate(() => (window as unknown as HarnessWindow).__callbacks[0].success(""));
  await expect(page.getByText("Etiqueta enviada a Zebra de prueba")).toBeVisible();
  expect(await unloadBlocked(page)).toBe(false);
});

const interrupted = (page: Page) => page.getByRole("status").filter({ hasText: "Reimpresión interrumpida (LAB-000042)" });
const unmount = (page: Page) => page.evaluate(() => (window as unknown as { __unmount: () => void }).__unmount());
const ending = (numero: number) => `EPC ...${lote.etiquetas[numero - 1].epc.slice(-8)}`;

for (const [caso, textos] of [
  ["se confirma", [`Enviadas: 2 de 4. Última confirmada: ${ending(2)}.`, "No enviadas: 2."]],
  ["falla", [`Enviadas: 1 de 4. Última confirmada: ${ending(1)}.`, `No enviadas: 3. Falló el envío de ${ending(2)}.`]],
  ["no se confirma", [`Enviadas: 1 de 4. Última confirmada: ${ending(1)}.`, `Sin confirmar: ${ending(2)}. Pudo haber salido`, "No enviadas: 2."]],
] as const) {
  test(`salir a medio envío avisa dónde se cortó, si la que iba en camino ${caso}`, async ({ page }) => {
    await page.clock.install();
    const harness = await open(page, detailOf(lote), { outcomes: ["ok", "silent"] });
    await pick(page, 1, 2, 4, 5);
    await printButton(page).click();
    await expect.poll(async () => (await harness.sends()).length).toBe(2);
    await unmount(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await unloadBlocked(page)).toBe(false);
    // Hasta que la etiqueta en camino se resuelva no se sabe qué decir.
    await expect(interrupted(page)).toHaveCount(0);

    if (caso === "no se confirma") await page.clock.fastForward(15_000);
    else {
      await page.evaluate((ok) => {
        const { success, error } = (window as unknown as HarnessWindow).__callbacks[1];
        if (ok) success(""); else error("Sin papel");
      }, caso === "se confirma");
    }
    for (const texto of textos) await expect(interrupted(page)).toContainText(texto);
    if (caso === "se confirma") await expect(interrupted(page)).not.toContainText("Sin confirmar");

    // Dura hasta que se cierra, y no sale ninguna etiqueta más.
    await page.clock.fastForward(120_000);
    await expect(interrupted(page)).toBeVisible();
    expect(await harness.sends()).toEqual(zpl(1, 2));
    await interrupted(page).getByRole("button", { name: "Entendido" }).click();
    await page.clock.fastForward(5_000);
    await expect(interrupted(page)).toHaveCount(0);
    expect(harness.errors).toEqual([]);
  });
}

test("salir en la última etiqueta, ya confirmada, avisa el envío completo", async ({ page }) => {
  const harness = await open(page, detailOf(lote), { outcomes: ["ok", "silent"] });
  await pick(page, 1, 2);
  await printButton(page).click();
  await expect.poll(async () => (await harness.sends()).length).toBe(2);
  await unmount(page);
  await page.evaluate(() => (window as unknown as HarnessWindow).__callbacks[1].success(""));
  await expect(page.getByText("2 etiquetas enviadas a Zebra de prueba")).toBeVisible();
  await expect(interrupted(page)).toHaveCount(0);
});

test("salir sin un envío en curso no avisa nada", async ({ page }) => {
  const harness = await open(page, detailOf(lote));
  await pick(page, 1);
  await printButton(page).click();
  await expect(page.getByText("Etiqueta enviada a Zebra de prueba")).toBeVisible();
  await pick(page, 2);
  await unmount(page);
  await page.waitForTimeout(200);
  await expect(interrupted(page)).toHaveCount(0);
  expect(await harness.sends()).toEqual(zpl(1));
});

test("el doble montaje de StrictMode no corta un envío ni muestra el aviso", async ({ page }) => {
  const harness = await open(page, detailOf(lote), { strict: true });
  await pick(page, 1, 2, 3);
  await printButton(page).click();
  await expect(page.getByText("3 etiquetas enviadas a Zebra de prueba")).toBeVisible();
  expect(await harness.sends()).toEqual(zpl(1, 2, 3));
  await expect(interrupted(page)).toHaveCount(0);
});
