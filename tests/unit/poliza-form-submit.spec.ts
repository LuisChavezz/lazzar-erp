import { expect, test, type Page } from "@playwright/test";
import {
  ALL,
  countRequests,
  createDialog,
  dialogs,
  fillPolizaForm,
  menu,
  open,
  release,
  row,
  setMode,
  writes,
} from "./support/polizaListHarness";

/**
 * EC-1006: el candado del alta de una póliza y sus dos pasos sin respuesta,
 * crear el borrador y contabilizarlo, con la lista y el formulario reales.
 */

const CREATE = "post /finanzas/polizas/";
const POST = "post /finanzas/polizas/9/contabilizar/";

const draftButton = (page: Page) => createDialog(page).getByRole("button", { name: /Guardar borrador|Guardando/ });
const postButton = (page: Page) =>
  createDialog(page).getByRole("button", { name: /Guardar y contabilizar|Contabilizando/ });
const clearButton = (page: Page) => createDialog(page).getByRole("button", { name: "Limpiar", exact: true });
/** Con el botón: Escape desde un `<select>` no cierra un diálogo (EC-922). */
const closeDialog = (page: Page) =>
  createDialog(page).getByRole("button", { name: "Cerrar" }).last().click();
const recheck = (page: Page) =>
  createDialog(page).getByRole("button", { name: "Volver a consultar" });
const submitForm = (page: Page) =>
  createDialog(page)
    .locator("form")
    .evaluate((form: HTMLFormElement) => form.requestSubmit());

test.describe("candado del alta", () => {
  test("en un mismo instante solo gana el primer botón: no cambia a contabilizar ni se limpia", async ({ page }) => {
    await open(page, { mode: { create: "hold" } });
    await fillPolizaForm(page);
    await expect(postButton(page)).toBeEnabled();
    // Todo antes de que React vuelva a pintar.
    await createDialog(page).evaluate((dialog) => {
      const buttons = [...dialog.querySelectorAll("button")];
      const click = (text: string) => {
        const button = buttons.find((item) => item.textContent?.trim() === text);
        if (!button) throw new Error(`Sin botón «${text}»`);
        button.click();
      };
      click("Guardar borrador");
      dialog.querySelector("form")?.requestSubmit();
      click("Limpiar");
      click("Cerrar");
      // Al final: un Enter después regresaría la intención a "Borrador".
      click("Guardar y contabilizar");
    });
    await expect.poll(() => writes(page)).toEqual([CREATE]);
    await expect(createDialog(page)).toContainText("Guardando...");
    await expect(createDialog(page)).not.toContainText("Contabilizando...");
    await expect(createDialog(page).getByLabel("Folio")).toHaveValue("DIA-9");

    await release(page, "create");
    await expect(page.getByText("Borrador de póliza DIA-9 guardado")).toBeVisible();
    await expect(createDialog(page)).toHaveCount(0);
    await expect(row(page, "DIA-9")).toContainText("Borrador");
    expect(await writes(page)).toEqual([CREATE]);
  });

  test("mientras crea y mientras contabiliza, el diálogo no se cierra", async ({ page }) => {
    await open(page, { mode: { create: "hold", post: "hold" } });
    await fillPolizaForm(page);
    await postButton(page).click();
    for (const [key, sent] of [
      ["create", [CREATE]],
      ["post", [CREATE, POST]],
    ] as const) {
      await expect.poll(() => writes(page)).toEqual([...sent]);
      await page.keyboard.press("Escape");
      await closeDialog(page);
      await expect(createDialog(page)).toBeVisible();
      await expect(draftButton(page)).toBeDisabled();
      await expect(clearButton(page)).toBeDisabled();
      await release(page, key);
    }
    await expect(page.getByText("Póliza DIA-9 registrada y contabilizada")).toBeVisible();
    await expect(createDialog(page)).toHaveCount(0);
    await expect(row(page, "DIA-9")).toContainText("Contabilizada");
    expect(await writes(page)).toEqual([CREATE, POST]);
  });

  test("un error de validación o un rechazo sueltan el candado", async ({ page }) => {
    await open(page, { mode: { create: "reject" } });
    await page.getByRole("button", { name: "+ Nueva póliza" }).click();
    await draftButton(page).click();
    await expect(createDialog(page)).toContainText("El folio es requerido");
    await closeDialog(page);
    await expect(createDialog(page)).toHaveCount(0);
    expect(await writes(page)).toEqual([]);

    await fillPolizaForm(page);
    await draftButton(page).click();
    await expect(createDialog(page)).toContainText("No se registró ninguna póliza.");
    await expect(draftButton(page)).toBeEnabled();
    expect(await countRequests(page, ALL)).toBe(1);
    await closeDialog(page);
    await expect(createDialog(page)).toHaveCount(0);
  });

  test("sin sucursal en el workspace no se envía nada", async ({ page }) => {
    await open(page, { withoutBranch: true });
    await fillPolizaForm(page);
    await expect(draftButton(page)).toBeDisabled();
    await submitForm(page);
    await expect(createDialog(page)).toBeVisible();
    expect(await writes(page)).toEqual([]);
  });
});

test.describe("el alta se quedó sin respuesta", () => {
  test("relee la lista completa; si el borrador está, dice que se guardó y no deja reenviarlo", async ({ page }) => {
    await open(page);
    await expect(menu(page, "DIA-1")).toBeVisible();
    await fillPolizaForm(page);
    await setMode(page, { create: "cut", all: "hold" });
    await postButton(page).click();
    await expect(createDialog(page)).toContainText("la póliza pudo haberse guardado como borrador");
    await expect(createDialog(page)).toContainText("la lista completa de pólizas, sin filtros");
    await expect(createDialog(page)).not.toContainText("No se registró ninguna póliza");
    await expect.poll(() => countRequests(page, ALL)).toBe(2);
    // La relectura sigue en curso: ni reintentar ni cerrar.
    await expect(draftButton(page)).toBeDisabled();
    await expect(postButton(page)).toBeDisabled();
    await closeDialog(page);
    await expect(createDialog(page)).toBeVisible();

    await release(page, "all");
    await expect(createDialog(page)).toContainText("La póliza DIA-9 sí se guardó como borrador");
    await expect(createDialog(page)).not.toContainText("filtros de fecha");
    await expect(draftButton(page)).toBeDisabled();
    await expect(postButton(page)).toBeDisabled();
    await submitForm(page);
    await closeDialog(page);
    await expect(row(page, "DIA-9")).toContainText("Borrador");
    // Sin su id no se contabiliza, y el alta no se repite.
    expect(await writes(page)).toEqual([CREATE]);

    // Otro formulario es otra póliza.
    await page.getByRole("button", { name: "+ Nueva póliza" }).click();
    await expect(createDialog(page)).not.toContainText("sí se guardó");
    await expect(createDialog(page).getByLabel("Folio")).toHaveValue("");
  });

  test("con un filtro de fechas, el aviso dice que puede ocultarla", async ({ page }) => {
    await open(page, { search: "?fecha_inicio=2026-11-15&fecha_fin=2026-11-30" });
    await expect(menu(page, "POL-000002")).toBeVisible();
    await fillPolizaForm(page);
    await setMode(page, { create: "cut" });
    await draftButton(page).click();
    await expect(createDialog(page)).toContainText("La póliza DIA-9 sí se guardó como borrador");
    await expect(createDialog(page)).toContainText(
      "Los filtros de fecha del listado pueden ocultarla: quítalos para verla.",
    );
    await expect(draftButton(page)).toBeDisabled();
    // La tabla filtrada no la trae: por eso se buscó en la completa.
    await closeDialog(page);
    await expect(row(page, "DIA-9")).toHaveCount(0);
    expect(await writes(page)).toEqual([CREATE]);
  });

  test("si la lista completa no la trae, dice que no se guardó y deja reenviarla", async ({ page }) => {
    await open(page);
    await expect(menu(page, "DIA-1")).toBeVisible();
    await fillPolizaForm(page);
    await setMode(page, { create: "lost" });
    await draftButton(page).click();
    await expect(createDialog(page)).toContainText("no aparece en la lista completa de pólizas: no se guardó");
    await expect(draftButton(page)).toBeEnabled();
    await setMode(page, { create: "ok" });
    await draftButton(page).click();
    await expect(page.getByText("Borrador de póliza DIA-9 guardado")).toBeVisible();
    expect(await writes(page)).toEqual([CREATE, CREATE]);
  });

  test("si falla la relectura, cerrar y abrir otro formulario no quita el bloqueo", async ({ page }) => {
    await open(page);
    await expect(menu(page, "DIA-1")).toBeVisible();
    await fillPolizaForm(page);
    await setMode(page, { create: "cut", all: "fail" });
    await draftButton(page).click();
    await expect(recheck(page)).toBeVisible();
    await closeDialog(page);
    await expect(createDialog(page)).toHaveCount(0);

    await fillPolizaForm(page, { folio: "dia-10" });
    await expect(recheck(page)).toBeVisible();
    await expect(draftButton(page)).toBeDisabled();
    await submitForm(page);
    expect(await writes(page)).toEqual([CREATE]);

    // La lista completa ya trae la DIA-9: el formulario nuevo dice que se guardó.
    await setMode(page, { all: "ok" });
    await recheck(page).click();
    await expect(recheck(page)).toHaveCount(0);
    await expect(createDialog(page)).toContainText("La póliza DIA-9 sí se guardó como borrador");
    await expect(draftButton(page)).toBeDisabled();
    await closeDialog(page);
    await page.getByRole("button", { name: "+ Nueva póliza" }).click();
    await expect(draftButton(page)).toBeEnabled();
    expect(await writes(page)).toEqual([CREATE]);
  });

  test("si falla la relectura, no se puede enviar por ninguna vía hasta «Volver a consultar»", async ({ page }) => {
    await open(page);
    await expect(menu(page, "DIA-1")).toBeVisible();
    await fillPolizaForm(page);
    await setMode(page, { create: "cut", all: "fail" });
    await draftButton(page).click();
    await expect(recheck(page)).toBeVisible();
    await expect(createDialog(page)).toContainText("No se pudieron consultar las pólizas");
    await expect(draftButton(page)).toBeDisabled();
    await expect(postButton(page)).toBeDisabled();
    await submitForm(page);

    // Sigue fallando: sigue bloqueado.
    const before = await countRequests(page, ALL);
    await recheck(page).click();
    await expect.poll(() => countRequests(page, ALL)).toBeGreaterThan(before);
    await expect(recheck(page)).toBeEnabled();
    await expect(draftButton(page)).toBeDisabled();

    // El servidor sí la guardó: ya no se bloquea por la relectura, sino porque se guardó.
    await setMode(page, { all: "ok" });
    await recheck(page).click();
    await expect(recheck(page)).toHaveCount(0);
    await expect(createDialog(page)).toContainText("sí se guardó como borrador");
    await expect(draftButton(page)).toBeDisabled();
    expect(await writes(page)).toEqual([CREATE]);
  });
});

test.describe("el alta se guardó y la contabilización no respondió", () => {
  test("dice que el borrador se guardó y que no se pudo confirmar; relee y no repite el alta", async ({ page }) => {
    await open(page, { mode: { post: "cut" } });
    await fillPolizaForm(page);
    await postButton(page).click();
    const notice = page.getByText("La póliza DIA-9 se guardó como Borrador");
    await expect(notice).toContainText("no se pudo confirmar si quedó contabilizada");
    await expect(page.getByText("NO se contabilizó")).toHaveCount(0);
    await expect(createDialog(page)).toHaveCount(0);
    // El servidor sí la contabilizó: lo dice la relectura.
    await expect(row(page, "DIA-9")).toContainText("Contabilizada");
    expect(await writes(page)).toEqual([CREATE, POST]);

    // Otra alta empieza en blanco.
    await page.getByRole("button", { name: "+ Nueva póliza" }).click();
    await expect(createDialog(page).getByLabel("Folio")).toHaveValue("");
  });

  test("un rechazo sí dice que NO se contabilizó, con su motivo", async ({ page }) => {
    await open(page, { mode: { post: "reject" } });
    await fillPolizaForm(page);
    await postButton(page).click();
    await expect(page.getByText("se guardó como Borrador, pero NO se contabilizó")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(row(page, "DIA-9")).toContainText("Borrador");
    expect(await writes(page)).toEqual([CREATE, POST]);
  });
});
