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

/** El botón que confirma cada acción. */
const CONFIRM: Record<string, string> = {
  Contabilizar: "Contabilizar",
  "Eliminar borrador": "Eliminar permanentemente",
  "Cancelar póliza": "Cancelar póliza",
};

test.describe("otra sesión cambió el estatus y el detalle ya lo muestra", () => {
  const cases = [
    ["Contabilizar", DRAFT, 1, "Cancelada", "La póliza ya está cancelada; ya no se puede contabilizar."],
    ["Eliminar borrador", DRAFT, 1, "Cancelada", "La póliza ya está cancelada; ya no se puede eliminar."],
    ["Cancelar póliza", DRAFT, 1, "Contabilizada", "cancelarla ahora generaría una contrapóliza. Vuelve a abrir la cancelación"],
    ["Cancelar póliza", DRAFT, 1, "Cancelada", "La póliza ya está cancelada; ya no se puede cancelar."],
    ["Cancelar póliza", POSTED, 2, "Borrador", "La póliza volvió a borrador mientras confirmabas: cancelarla ya no generaría una contrapóliza. Vuelve a abrir la cancelación"],
  ] as const;
  for (const [action, folio, id, estatus, message] of cases) {
    test(`«${action}» de ${folio} → ${estatus}: sigue abierta con el aviso, sin confirmar, y pone al día la fila`, async ({ page }) => {
      await open(page);
      await openSettled(page, action, folio);
      if (action === "Cancelar póliza") await dialog(page, folio).getByRole("textbox").fill("Se duplicó");
      await setValues(page, id, { estatus });
      await setMode(page, { all: "fail" });
      await invalidate(page, "poliza-detail");
      await expect(dialog(page, folio)).toContainText(message);
      await expect(page.getByText(message)).toHaveCount(1);
      await expect(confirm(page, CONFIRM[action])).toBeDisabled();
      if (action === "Cancelar póliza") {
        await expect(dialog(page, folio).getByRole("textbox")).toHaveValue("Se duplicó");
        await dialog(page, folio).locator("form").evaluate((form: HTMLFormElement) => form.requestSubmit());
      } else {
        await confirm(page, CONFIRM[action]).evaluate((button: HTMLButtonElement) => button.click());
      }
      await expect
        .poll(async () => (await cachedRows(page))[ALL]?.find((entry) => entry.startsWith(`${id}:`)))
        .toBe(`${id}:${estatus}`);
      await page.waitForTimeout(100);
      await expect(dialog(page, folio)).toHaveCount(1);
      expect(await writes(page)).toEqual([]);

      // Con el estatus esperado de vuelta, se puede confirmar otra vez.
      await setValues(page, id, { estatus: id === 1 ? "Borrador" : "Contabilizada" });
      await invalidate(page, "poliza-detail");
      await expect(dialog(page, folio)).not.toContainText(message);
      await expect(confirm(page, CONFIRM[action])).toBeEnabled();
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
    // Sigue abierta, con el motivo, el aviso dentro y sin poder confirmar.
    await expect(dialog(page)).toContainText("cancelarla ahora generaría una contrapóliza.");
    await expect(dialog(page).getByRole("textbox")).toHaveValue("Se duplicó");
    await expect(confirm(page, "Cancelar póliza")).toBeDisabled();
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
    await expect(dialog(page)).toContainText("ya no se puede eliminar");
    await expect(confirm(page, "Eliminar permanentemente")).toBeDisabled();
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

test.describe("al cerrarse", () => {
  // En la animación de salida la confirmación sigue montada con la copia de la
  // póliza: un clic ahí no debe confirmar una acción que ya se descartó.
  for (const action of ["Contabilizar", "Eliminar borrador"]) {
    test(`«${action}» descartada no se confirma con un clic durante el cierre`, async ({ page }) => {
      await open(page);
      // El arnés no carga el CSS de Radix: sin esto el diálogo se desmonta al instante.
      await page.addStyleTag({
        content:
          "@keyframes exit { from { opacity: 1 } to { opacity: 0.9 } } [role=dialog][data-state=closed], .rt-DialogOverlay[data-state=closed] { animation: exit 1s; }",
      });
      await openSettled(page, action);
      const clicked = await dialogs(page).evaluate(async (element, label) => {
        const buttons = [...element.querySelectorAll("button")];
        const find = (text: string) => buttons.find((button) => button.textContent?.trim() === text);
        find("Volver")?.click();
        // Ya cerrada (otra tarea, con React al día), pero aún en pantalla.
        await new Promise((resolve) => setTimeout(resolve, 50));
        const confirmButton = find(label);
        if (!confirmButton?.isConnected) return false;
        confirmButton.click();
        return true;
      }, CONFIRM[action]);
      expect(clicked).toBe(true);
      await expect(dialogs(page)).toHaveCount(0);
      await page.waitForTimeout(100);
      expect(await writes(page)).toEqual([]);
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
