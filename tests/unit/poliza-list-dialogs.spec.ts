import { expect, test, type Page } from "@playwright/test";
import {
  ALL,
  cachedRows,
  chooseAction,
  dialogs,
  hide,
  invalidate,
  menu,
  open,
  release,
  removeRow,
  row,
  setMode,
  setValues,
  state,
  writes,
} from "./support/polizaListHarness";

/**
 * EC-1006: los diálogos del listado de pólizas leen el DETALLE, y cancelar y
 * eliminar releen la póliza justo antes. Cubre los cambios hechos por otra sesión.
 */

const DRAFT = "DIA-1";
const POSTED = "POL-000002";
const GONE = "La póliza ya no está disponible. Se actualizó el listado.";

const dialog = (page: Page, folio = DRAFT) => dialogs(page).filter({ hasText: folio });
const openDialog = async (page: Page, action: string, folio = DRAFT) => {
  await chooseAction(page, folio, action);
  await expect(dialog(page, folio)).toHaveCount(1);
};
/** Abre y espera a que termine la lectura de la apertura. */
const openSettled = async (page: Page, action: string, folio = DRAFT) => {
  await openDialog(page, action, folio);
  await expect.poll(async () => (await state(page)).details.length).toBe(1);
  await page.waitForTimeout(50);
};
const confirm = (page: Page, name: string) =>
  dialogs(page).getByRole("button", { name, exact: true });
const submitCancel = async (page: Page, folio = DRAFT) => {
  await dialog(page, folio).getByRole("textbox").fill("Se duplicó");
  await confirm(page, "Cancelar póliza").click();
};

for (const action of ["Ver detalle", "Contabilizar", "Cancelar póliza", "Eliminar borrador"]) {
  test.describe(`diálogo de «${action}»`, () => {
    test("se relee en cada apertura", async ({ page }) => {
      await open(page);
      await openDialog(page, action);
      await expect.poll(async () => (await state(page)).details).toEqual([1]);
      await page.keyboard.press("Escape");
      await expect(dialogs(page)).toHaveCount(0);
      await openDialog(page, action);
      await expect.poll(async () => (await state(page)).details).toEqual([1, 1]);
    });

    test("sigue abierto aunque la lista ya no la traiga o su lectura falle", async ({ page }) => {
      await open(page, { mode: { detail: "fail" } });
      await openDialog(page, action);
      await hide(page, { all: [1] });
      await invalidate(page, "polizas");
      await expect(menu(page, DRAFT)).toHaveCount(0);
      await invalidate(page, "poliza-detail");
      await expect(dialog(page)).toHaveCount(1);
    });

    test("se cierra con un 404, dice por qué y quita la fila; después se puede reabrir", async ({ page }) => {
      await open(page);
      await openSettled(page, action);
      await setMode(page, { detail: "missing" });
      await hide(page, { all: [1] });
      await invalidate(page, "poliza-detail");
      await expect(dialogs(page)).toHaveCount(0);
      await expect(page.getByText(GONE)).toHaveCount(1);
      await expect(menu(page, DRAFT)).toHaveCount(0);

      await setMode(page, { detail: "ok" });
      await hide(page, {});
      await invalidate(page, "polizas");
      await openDialog(page, action);
      await invalidate(page, "poliza-detail");
      await expect(dialog(page)).toHaveCount(1);
    });
  });
}

test("el detalle abre con la fila y después muestra lo que trae su lectura", async ({ page }) => {
  await open(page, { mode: { detail: "hold" } });
  await expect(menu(page, DRAFT)).toBeVisible();
  await setValues(page, 1, { estatus: "Cancelada", motivo_cancelacion: "Desde otra sesión" });
  await openDialog(page, "Ver detalle");
  await expect(dialog(page)).toContainText("Borrador");
  await release(page, "detail");
  await expect(dialog(page)).toContainText("Póliza cancelada");
  await expect(dialog(page)).toContainText("Desde otra sesión");
});

test.describe("otra sesión cambió el estatus y el detalle ya lo muestra", () => {
  const cases = [
    ["Contabilizar", "Cancelada", "La póliza ya está cancelada; ya no se puede contabilizar."],
    ["Eliminar borrador", "Cancelada", "La póliza ya está cancelada; ya no se puede eliminar."],
    ["Cancelar póliza", "Contabilizada", "cancelarla ahora generaría una contrapóliza."],
    ["Cancelar póliza", "Cancelada", "La póliza ya está cancelada; ya no se puede cancelar."],
  ] as const;
  for (const [action, estatus, message] of cases) {
    test(`«${action}» → ${estatus}: cierra con aviso y pone al día la fila aunque la lista no se relea`, async ({ page }) => {
      await open(page);
      await openSettled(page, action);
      await setValues(page, 1, { estatus });
      await setMode(page, { all: "fail" });
      await invalidate(page, "poliza-detail");
      await expect(dialogs(page)).toHaveCount(0);
      await expect(page.getByText(message)).toHaveCount(1);
      await expect.poll(async () => (await cachedRows(page))[ALL]?.[0]).toBe(`1:${estatus}`);
      expect(await writes(page)).toEqual([]);
    });
  }

  test("el detalle abierto no se cierra por un cambio de estatus", async ({ page }) => {
    await open(page);
    await openSettled(page, "Ver detalle");
    await setValues(page, 1, { estatus: "Contabilizada" });
    await invalidate(page, "poliza-detail");
    await expect(dialog(page)).toContainText("Esta póliza está contabilizada");
  });
});

test.describe("otra sesión cambió el estatus y aún no se sabe: se relee justo antes", () => {
  test("un borrador contabilizado no se cancela: no nace una contrapóliza sin anunciar", async ({ page }) => {
    await open(page);
    await openSettled(page, "Cancelar póliza");
    await setValues(page, 1, { estatus: "Contabilizada" });
    await submitCancel(page);
    await expect(page.getByText("cancelarla ahora generaría una contrapóliza.")).toHaveCount(1);
    await expect(dialogs(page)).toHaveCount(0);
    await expect(row(page, DRAFT)).toContainText("Contabilizada");
    expect(await writes(page)).toEqual([]);
  });

  test("un borrador cancelado no se elimina, y vuelve a la lista como Cancelada", async ({ page }) => {
    await open(page);
    await openSettled(page, "Eliminar borrador");
    await setValues(page, 1, { estatus: "Cancelada" });
    // Aunque no se pueda releer la lista.
    await setMode(page, { all: "fail" });
    await confirm(page, "Eliminar permanentemente").click();
    await expect(page.getByText("ya no se puede eliminar")).toHaveCount(1);
    await expect(dialogs(page)).toHaveCount(0);
    await expect(row(page, DRAFT)).toContainText("Cancelada");
    expect(await writes(page)).toEqual([]);
  });

  for (const action of ["Cancelar póliza", "Eliminar borrador"]) {
    test(`si ya no existe, «${action}» no escribe nada y lo dice una vez`, async ({ page }) => {
      await open(page);
      await openSettled(page, action);
      await removeRow(page, 1);
      if (action === "Cancelar póliza") await submitCancel(page);
      else await confirm(page, "Eliminar permanentemente").click();
      await expect(page.getByText(GONE)).toHaveCount(1);
      await expect(dialogs(page)).toHaveCount(0);
      await expect(menu(page, DRAFT)).toHaveCount(0);
      expect(await writes(page)).toEqual([]);
    });
  }

  test("si la lectura previa falla, no se cancela y el motivo escrito se conserva", async ({ page }) => {
    await open(page);
    await openSettled(page, "Cancelar póliza");
    await setMode(page, { detail: "fail" });
    await submitCancel(page);
    await expect(dialogs(page).getByText("Cancelando…")).toHaveCount(0);
    await expect(dialog(page).getByRole("textbox")).toHaveValue("Se duplicó");
    await expect(page.getByText("pudo haberse cancelado")).toHaveCount(0);
    expect(await writes(page)).toEqual([]);

    await setMode(page, { detail: "ok" });
    await confirm(page, "Cancelar póliza").click();
    await expect(page.getByText("Póliza cancelada correctamente")).toBeVisible();
    expect(await writes(page)).toEqual(["post /finanzas/polizas/1/cancelar/"]);
  });

  test("si la lectura previa falla, no se elimina y la fila vuelve", async ({ page }) => {
    await open(page);
    await openSettled(page, "Eliminar borrador");
    await setMode(page, { detail: "cut" });
    await confirm(page, "Eliminar permanentemente").click();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(row(page, DRAFT)).toContainText("Borrador");
    // El DELETE no salió: no se dice que pudo eliminarse.
    await expect(page.getByText("pudo haberse eliminado")).toHaveCount(0);
    expect(await writes(page)).toEqual([]);
  });
});

test.describe("acciones que sí proceden", () => {
  test("cancelar una Contabilizada: un solo aviso, y la contrapóliza llega con la relectura", async ({ page }) => {
    await open(page);
    await openSettled(page, "Cancelar póliza", POSTED);
    await expect(dialog(page, POSTED)).toContainText("se generará una contrapóliza");
    await submitCancel(page, POSTED);
    await expect(page.getByText("Se generó una contrapóliza que revierte el asiento.")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(row(page, POSTED)).toContainText("Cancelada");
    await expect(row(page, "POL-000050")).toContainText("Contabilizada");
    await expect(page.getByText(/ya no se puede/)).toHaveCount(0);
  });

  test("eliminar: un solo DELETE aunque se confirme dos veces, sin decir que «ya no está»", async ({ page }) => {
    await open(page, { mode: { delete: "hold" } });
    await openSettled(page, "Eliminar borrador");
    await confirm(page, "Eliminar permanentemente").evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
    await expect(dialogs(page)).toContainText("Eliminando...");
    await expect(menu(page, DRAFT)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(1);
    await expect.poll(() => writes(page)).toEqual(["delete /finanzas/polizas/1/"]);
    await release(page, "delete");
    await expect(page.getByText("Borrador de póliza eliminado correctamente")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(page.getByText(GONE)).toHaveCount(0);
    expect(await writes(page)).toEqual(["delete /finanzas/polizas/1/"]);
  });

  test("contabilizar: aunque falle toda relectura, la fila queda Contabilizada", async ({ page }) => {
    await open(page, { mode: { afterWrite: "fail" } });
    await openSettled(page, "Contabilizar");
    await confirm(page, "Contabilizar").click();
    await expect(page.getByText("Póliza contabilizada correctamente")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(page.getByText(/ya no se puede/)).toHaveCount(0);
    await expect(row(page, DRAFT)).toContainText("Contabilizada");
    await menu(page, DRAFT).click();
    await expect(page.getByRole("menuitem")).toHaveText([/Ver detalle/, /Cancelar póliza/]);
  });
});

test.describe("otra acción sobre la MISMA póliza, que ya cambió de estatus", () => {
  // La apertura anterior deja su copia (Borrador) en `useDialogRecord` hasta que
  // la nueva toma la suya: no debe contar como un cambio hecho por otra sesión.
  test("contabilizar y luego cancelar: abre con el texto de la contrapóliza y la genera", async ({ page }) => {
    await open(page);
    await openSettled(page, "Contabilizar");
    await confirm(page, "Contabilizar").click();
    await expect(page.getByText("Póliza contabilizada correctamente")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);

    await openDialog(page, "Cancelar póliza");
    await expect(dialog(page)).toContainText("se generará una contrapóliza");
    await page.waitForTimeout(100);
    await submitCancel(page);
    await expect(page.getByText("Se generó una contrapóliza que revierte el asiento.")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(page.getByText(/La póliza ya está/)).toHaveCount(0);
    await expect(row(page, DRAFT)).toContainText("Cancelada");
    expect(await writes(page)).toEqual([
      "post /finanzas/polizas/1/contabilizar/",
      "post /finanzas/polizas/1/cancelar/",
    ]);
  });

  for (const previous of ["Ver detalle", "Eliminar borrador"]) {
    test(`«${previous}» y, ya contabilizada por otra sesión, «Cancelar póliza»`, async ({ page }) => {
      await open(page);
      await openSettled(page, previous);
      await page.keyboard.press("Escape");
      await expect(dialogs(page)).toHaveCount(0);
      await setValues(page, 1, { estatus: "Contabilizada" });
      await invalidate(page, "polizas");
      await expect(row(page, DRAFT)).toContainText("Contabilizada");

      await openDialog(page, "Cancelar póliza");
      await page.waitForTimeout(100);
      await expect(dialog(page)).toContainText("se generará una contrapóliza");
      await expect(page.getByText(/La póliza (ya está|se contabilizó)/)).toHaveCount(0);
    });
  }
});

test.describe("sin respuesta del servidor", () => {
  test("contabilizar dice que no se pudo confirmar, nunca que falló, y relee cómo quedó", async ({ page }) => {
    await open(page, { mode: { post: "cut" } });
    await openSettled(page, "Contabilizar");
    await confirm(page, "Contabilizar").click();
    await expect(page.getByText("no se pudo confirmar si la póliza se contabilizó")).toBeVisible();
    await expect(page.getByText(/Error al contabilizar|Network Error/)).toHaveCount(0);
    await expect(dialogs(page)).toHaveCount(0);
    // El servidor sí la contabilizó: lo dice la relectura.
    await expect(row(page, DRAFT)).toContainText("Contabilizada");
    expect(await writes(page)).toEqual(["post /finanzas/polizas/1/contabilizar/"]);
  });

  test("un rechazo del backend sí muestra su motivo", async ({ page }) => {
    await open(page, { mode: { post: "reject" } });
    await openSettled(page, "Contabilizar");
    await confirm(page, "Contabilizar").click();
    await expect(page.getByText("La suma de cargos (100.00) debe ser igual")).toBeVisible();
    await expect(row(page, DRAFT)).toContainText("Borrador");
  });

  test("eliminar dice que pudo haberse eliminado, y la relectura quita la fila", async ({ page }) => {
    await open(page, { mode: { delete: "cut" } });
    await openSettled(page, "Eliminar borrador");
    await confirm(page, "Eliminar permanentemente").click();
    await expect(page.getByText("el borrador pudo haberse eliminado")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(menu(page, POSTED)).toBeVisible();
    await expect(menu(page, DRAFT)).toHaveCount(0);
  });
});
