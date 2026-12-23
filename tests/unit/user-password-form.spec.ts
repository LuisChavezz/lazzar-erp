import { expect, test, type Page } from "@playwright/test";
import {
  errorOf,
  expectBlocked,
  field,
  fillAll,
  onlyBody,
  openConfigList,
  openCreate,
  refetchList,
  setNet,
  submit,
  writes,
} from "./support/configListHarness";

/**
 * EC-1171: la contraseña de un usuario solo viaja en el alta o si se pidió
 * cambiarla, y nunca al id de otro usuario.
 */

const user = (id: number, username: string) => ({
  id, username, email: `${username}@prueba.test`, first_name: username.toUpperCase(), last_name: "LOPEZ",
  is_active: true, estatus: "activo", empresa: 1, sucursal_default: 1, sucursales: [1], roles_ids: [5],
  is_admin_empresa: false, date_joined: "2026-01-01T00:00:00Z",
});
const ANA = user(7, "ana");
const BETO = user(8, "beto");
const MIN_ERROR = "La contraseña debe tener al menos 6 caracteres";
/** Seis caracteres sin las orillas. */
const PADDED = "  abc123 ";

const password = (page: Page) => field(page, "password");
const changeButton = (page: Page) => page.getByRole("button", { name: "Cambiar contraseña", exact: true });
const cancelButton = (page: Page) => page.getByRole("button", { name: "Cancelar cambio de contraseña" });
const dialog = (page: Page) => page.getByRole("dialog");

const openEditOf = async (page: Page, username: string) => {
  await page.getByRole("row", { name: new RegExp(`${username}@`) }).getByRole("button").click();
  await page.getByRole("menuitem", { name: "Editar" }).click();
  await expect(field(page, "username")).toHaveValue(username);
};
const start = async (page: Page, rows = [ANA, BETO]) => {
  await openConfigList(page, { list: "users", rows });
  await openEditOf(page, "ana");
};
const startChange = async (page: Page, value: string) => {
  await changeButton(page).click();
  await password(page).fill(value);
};
const expectNotRequested = async (page: Page) => {
  await expect(changeButton(page)).toBeVisible();
  await expect(password(page)).toHaveCount(0);
  await expect(dialog(page).getByText(MIN_ERROR)).toHaveCount(0);
};
const fillCreate = async (page: Page) => {
  await fillAll(page, { username: "nuevo", email: "nuevo@prueba.test", first_name: "N", last_name: "N" });
  await page.getByRole("checkbox", { name: "Ventas" }).check();
  await page.getByRole("checkbox", { name: "Sucursal 2" }).check();
};

test.describe("edición", () => {
  test("sin pedir el cambio no hay campo y no se envía `password`", async ({ page }) => {
    await start(page);
    await expectNotRequested(page);
    await field(page, "first_name").fill("ANA MARIA");
    await submit(page);
    const body = await onlyBody(page);
    expect(Object.keys(body)).not.toContain("password");
    expect(body).toMatchObject({ first_name: "ANA MARIA", username: "ana", empresa: 1 });
  });

  test("al pedirlo es obligatoria, con mínimo sin contar las orillas, y viaja como se escribió", async ({ page }) => {
    await start(page);
    await changeButton(page).click();
    await expectBlocked(page, { password: MIN_ERROR });
    for (const invalid of ["12345", "        ", "  12345  "]) {
      await password(page).fill(invalid);
      await expect(errorOf(page, "password")).toHaveCount(0);
      await password(page).blur();
      await expect(errorOf(page, "password")).toHaveText(MIN_ERROR);
      await expectBlocked(page, { password: MIN_ERROR });
    }
    await password(page).fill(PADDED);
    await submit(page);
    expect(await onlyBody(page)).toMatchObject({ username: "ana", password: PADDED });
  });

  test("el foco va al campo y, al cancelar, regresa al botón; solo con teclado", async ({ page }) => {
    await start(page);
    await changeButton(page).focus();
    await page.keyboard.press("Enter");
    await expect(password(page)).toBeFocused();
    await page.keyboard.type("corta");
    await page.keyboard.press("Tab");
    await expect(cancelButton(page)).toBeFocused();
    await expect(errorOf(page, "password")).toHaveText(MIN_ERROR);
    await page.keyboard.press("Enter");
    await expect(changeButton(page)).toBeFocused();
    await expectNotRequested(page);
    expect(await writes(page)).toEqual([]);

    // Lo descartado no vuelve ni se envía.
    await page.keyboard.press("Enter");
    await expect(password(page)).toHaveValue("");
    await cancelButton(page).click();
    await submit(page);
    expect(Object.keys(await onlyBody(page))).not.toContain("password");
  });

  test("un clic en «Cancelar» con el error a punto de aparecer sí cancela", async ({ page }) => {
    await start(page);
    await startChange(page, "corta");
    await cancelButton(page).click();
    await expectNotRequested(page);
  });

  test("«Limpiar» y cerrar descartan lo escrito", async ({ page }) => {
    await start(page);
    await startChange(page, "corta");
    await password(page).blur();
    await page.getByRole("button", { name: "Limpiar", exact: true }).click();
    await expectNotRequested(page);

    await startChange(page, PADDED);
    await page.getByRole("button", { name: "Cerrar", exact: true }).click();
    await expect(dialog(page)).toHaveCount(0);
    for (const username of ["ana", "beto"]) {
      await openEditOf(page, username);
      await expectNotRequested(page);
      await changeButton(page).click();
      await expect(password(page)).toHaveValue("");
      await page.keyboard.press("Escape");
      await expect(dialog(page)).toHaveCount(0);
    }
  });

  test("rechazada conserva campo y valor con el mensaje del backend; al guardar bien se descarta", async ({ page }) => {
    const rejected = "Contraseña no válida.";
    await start(page);
    await startChange(page, PADDED);
    await setNet(page, { reject: { password: [rejected] } });
    await submit(page);
    await expect(errorOf(page, "password")).toHaveText(rejected);
    await expect(password(page)).toHaveValue(PADDED);

    // El error del servidor también se va al cancelar.
    await cancelButton(page).click();
    await changeButton(page).click();
    await expect(errorOf(page, "password")).toHaveCount(0);

    await password(page).fill(PADDED);
    await setNet(page, { reject: null });
    await submit(page);
    await expect(dialog(page)).toHaveCount(0);
    expect((await writes(page)).map(({ body }) => body.password)).toEqual([PADDED, PADDED]);
    await openEditOf(page, "ana");
    await expectNotRequested(page);
  });

  test("la ayuda y el error quedan enlazados al campo", async ({ page }) => {
    const help = "Reemplazará la contraseña actual del usuario.";
    await start(page);
    await changeButton(page).click();
    await expect(password(page)).toHaveAccessibleDescription(help);
    await expect(password(page)).toHaveAttribute("autocomplete", "new-password");
    await password(page).blur();
    await expect(password(page)).toHaveAccessibleDescription(`${help} ${MIN_ERROR}`);
    await expect(password(page)).toHaveAttribute("aria-invalid", "true");
  });
});

test.describe("la lista cambia con la edición abierta", () => {
  test("se reordena: se guarda sobre el usuario que se abrió, con sus datos", async ({ page }) => {
    await start(page);
    await startChange(page, PADDED);
    await field(page, "first_name").fill("ANA MARIA");
    await setNet(page, { rows: [BETO, ANA] });
    await refetchList(page);
    await expect(page.locator("tbody tr").first()).toContainText("beto@");
    await submit(page);
    expect(await onlyBody(page)).toMatchObject({ username: "ana", first_name: "ANA MARIA", password: PADDED });
    expect((await writes(page))[0].url).toBe("/usuarios/7/");
  });

  // Perder el diálogo es aceptable; terminar editando a otro, no.
  const others = Array.from({ length: 20 }, (_, index) => user(100 + index, `nuevo${index}`));
  const LEAVES = [
    { how: "lo eliminan", rows: [BETO], search: "" },
    { how: "deja de cumplir la búsqueda", rows: [{ ...ANA, username: "otra", email: "otra@prueba.test", first_name: "OTRA" }, BETO], search: "ana" },
    { how: "pasa a otra página", rows: [...others, ANA, BETO], search: "" },
  ];
  for (const { how, rows, search } of LEAVES) {
    test(`${how}: el diálogo se cierra, no envía nada y la página sigue usable`, async ({ page }) => {
      await openConfigList(page, { list: "users", rows: [ANA, BETO] });
      if (search) await page.getByPlaceholder("Buscar usuario...").fill(search);
      await openEditOf(page, "ana");
      await startChange(page, PADDED);
      await setNet(page, { rows });
      await refetchList(page);
      await expect(dialog(page)).toHaveCount(0);
      expect(await writes(page)).toEqual([]);

      if (search) await page.getByPlaceholder("Buscar usuario...").fill("");
      await openEditOf(page, rows === LEAVES[2].rows ? "nuevo0" : "beto");
      await expectNotRequested(page);
    });
  }
});

test("alta: visible, obligatoria, mismo mínimo y viaja como se escribió", async ({ page }) => {
  await openConfigList(page, { list: "users", rows: [ANA] });
  await openCreate(page, "+ Nuevo Usuario");
  await expect(changeButton(page)).toHaveCount(0);
  await expect(password(page)).not.toBeFocused();
  await expect(password(page)).toHaveAttribute("autocomplete", "new-password");
  await fillCreate(page);
  await expectBlocked(page, { password: MIN_ERROR });
  await expect(password(page)).toHaveAccessibleDescription(MIN_ERROR);
  for (const invalid of ["      ", " 12345 "]) {
    await password(page).fill(invalid);
    await expectBlocked(page, { password: MIN_ERROR });
  }
  await password(page).fill(PADDED);
  await submit(page);
  expect(await onlyBody(page)).toMatchObject({ username: "nuevo", password: PADDED });
});
