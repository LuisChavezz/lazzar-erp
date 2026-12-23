import { expect, test } from "@playwright/test";
import {
  errorOf,
  expectBlocked,
  field,
  fillAll,
  onlyBody,
  openConfigList,
  openCreate,
  openEdit,
  submit,
  writes,
} from "./support/configListHarness";

/**
 * EC-1170 (issue #734): en monedas, series y usuarios un obligatorio con solo
 * espacios muestra su error y no envía nada; con espacios sobrantes viaja
 * recortado. En el alta y en la edición.
 */

const CURRENCY = { id: 3, codigo_iso: "XTS", nombre: "PRUEBA", simbolo: "$", decimales: 2, activo: true };
const SERIE = {
  id_serie_folio: 9, tipo_documento: "FACTURA", serie: "F", folio_actual: 4, folio_inicial: 1, folio_final: 9999,
  prefijo: "FAC", sufijo: "X", relleno_ceros: 4, separador: "-", incluir_anio: false, reiniciar_anual: false,
  ultimo_anio: 26, activo: true, empresa: 1, sucursal: 1,
};
const USER = {
  id: 7, username: "ana", email: "ana@prueba.test", first_name: "ANA", last_name: "LOPEZ", is_active: true,
  estatus: "activo", empresa: 1, sucursal_default: 1, sucursales: [1], roles_ids: [5], is_admin_empresa: false,
  date_joined: "2026-01-01T00:00:00Z",
};

const CASES = [
  {
    list: "currencies",
    row: CURRENCY,
    create: "Nueva Moneda",
    others: { codigo_iso: "XTS" },
    required: { nombre: "El nombre es requerido", simbolo: "El símbolo es requerido" },
    padded: { nombre: "  PESO DE PRUEBA ", simbolo: " P$ " },
    trimmed: { nombre: "PESO DE PRUEBA", simbolo: "P$" },
    urls: { alta: ["POST", "/nucleo/monedas/"], edición: ["PATCH", "/nucleo/monedas/XTS/"] },
  },
  {
    list: "series",
    row: SERIE,
    create: "+ Nueva Serie",
    others: {},
    required: {
      tipo_documento: "El tipo de documento es requerido",
      serie: "La serie es requerida",
      separador: "El separador es requerido",
    },
    padded: { tipo_documento: " PEDIDO ", serie: " P ", separador: " / ", prefijo: " AB ", sufijo: " CD " },
    trimmed: { tipo_documento: "PEDIDO", serie: "P", separador: "/", prefijo: "AB", sufijo: "CD" },
    urls: { alta: ["POST", "/nucleo/series-folios/"], edición: ["PATCH", "/nucleo/series-folios/9/"] },
  },
  {
    list: "users",
    row: USER,
    create: "+ Nuevo Usuario",
    others: { email: "ana@prueba.test", password: "  clave con espacios  " },
    required: {
      username: "El nombre de usuario es requerido",
      first_name: "El nombre es requerido",
      last_name: "El apellido es requerido",
    },
    padded: { username: " ana.lopez ", first_name: " ANA ", last_name: "  LOPEZ RUIZ " },
    trimmed: { username: "ana.lopez", first_name: "ANA", last_name: "LOPEZ RUIZ" },
    urls: { alta: ["POST", "/usuarios/"], edición: ["PUT", "/usuarios/7/"] },
  },
] as const;

for (const { list, row, create, others, required, padded, trimmed, urls } of CASES) {
  for (const mode of ["alta", "edición"] as const) {
    test(`${list}, ${mode}: solo espacios no se envía; con sobrantes viaja recortado`, async ({ page }) => {
      await openConfigList(page, { list, rows: [row] });
      await (mode === "alta" ? openCreate(page, create) : openEdit(page));
      if (list === "users" && mode === "edición") {
        await page.getByRole("button", { name: "Cambiar contraseña" }).click();
      }
      // El código ISO solo se captura en el alta (EC-1174).
      if (list !== "currencies" || mode === "alta") await fillAll(page, others);
      if (list === "users" && mode === "alta") {
        await page.getByRole("checkbox", { name: "Ventas" }).check();
        await page.getByRole("checkbox", { name: "Sucursal 2" }).check();
      }

      // Al salir del campo, sin enviar.
      for (const [name, message] of Object.entries(required)) {
        await field(page, name).fill("   ");
        await field(page, name).blur();
        await expect(errorOf(page, name)).toHaveText(message);
      }
      await expectBlocked(page, required);

      await fillAll(page, padded);
      await submit(page);
      const body = await onlyBody(page);
      // La contraseña de `others` viaja tal cual, con sus espacios.
      expect(body).toMatchObject({ ...others, ...trimmed });
      const [{ method, url }] = await writes(page);
      expect([method, url]).toEqual(urls[mode]);
    });
  }
}

test("moneda guardada sin símbolo: abre vacío y pide el símbolo en español", async ({ page }) => {
  await openConfigList(page, { list: "currencies", rows: [{ ...CURRENCY, simbolo: null }] });
  await openEdit(page);
  await expect(field(page, "simbolo")).toHaveValue("");
  await expectBlocked(page, { simbolo: "El símbolo es requerido" });
  await field(page, "simbolo").fill("$");
  await submit(page);
  expect(await onlyBody(page)).toEqual({ simbolo: "$", codigo_iso: "XTS" });
});
