import { expect, test, type Page } from "@playwright/test";
import {
  answerFreshBom,
  colorSelect,
  lastPost,
  mountWizard,
  requestsOf,
} from "./support/materialWizardHarness";

/**
 * EC-1153: cerrar "Editar Lista de Materiales" mientras se revisan las OP abiertas
 * abandona el cambio de color. Con la lista de variantes y sus diálogos REALES, y una
 * animación de salida larga: el contenido sigue montado después de cerrar.
 */
const EXIT_ANIMATION = `
  @keyframes salida { to { opacity: 0.5; } }
  [role="dialog"][data-state="closed"], .rt-DialogOverlay[data-state="closed"] { animation: salida 60s; }
`;

// Empaquetar la lista completa cuenta en el primer test de cada worker: con la suite
// entera corriendo puede pasar de los 30 s de siempre.
test.describe.configure({ timeout: 60_000 });

const bom = (ops: { op_id: number; folio_op: string }[] = []) => [
  {
    bom_id: 9,
    materia_prima_detalle: [
      {
        bom_detalle_id: 1,
        cantidad: "1.00",
        obligatorio: true,
        observaciones: null,
        activo: true,
        bom: 9,
        variante_produccion: null,
        componente: 1,
        componente_nombre: "SHIFON",
        componente_variante: 901,
        componente_variante_sku: "V901",
        componente_variante_color: "NEGRO",
        unidad: 12,
        unidad_clave: "MTR",
        desperdicio: "0.00",
      },
    ],
    ops_abiertas: ops,
    ops_abiertas_otras_sucursales: 0,
  },
];
const CON_OP = bom([{ op_id: 46, folio_op: "2026-OP-00046" }]);

const patches = async (page: Page) => (await requestsOf(page)).filter((r) => r.method === "patch");
const editor = (page: Page, state: "open" | "closed") =>
  page.locator(`[role="dialog"][data-state="${state}"]`, { hasText: "Editar Lista de Materiales" });
const aviso = (page: Page) => page.locator('[role="alertdialog"], [role="dialog"]', { hasText: "Cambiar el color del material" });
const toasts = (page: Page) => page.locator('div[role="status"]');

/** Con el teclado: también alcanza la fila mientras el diálogo anterior sale de pantalla. */
const openEditor = async (page: Page) => {
  await page.locator('tbody button[aria-haspopup="menu"]').first().focus();
  await page.keyboard.press("Enter");
  await page.locator('[role="menuitem"]', { hasText: "Editar Lista de Materiales" }).press("Enter");
  await expect(editor(page, "open")).toBeVisible();
};
const saveColor = async (page: Page, color: string) => {
  await colorSelect(page, "SHIFON", 1).selectOption({ label: color });
  await editor(page, "open").getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(editor(page, "open").getByRole("button", { name: "Guardando..." })).toBeVisible();
};
const mountAndSave = async (page: Page) => {
  await mountWizard(
    page,
    {
      modulePath: "@/src/features/product-variants/components/ProductVariantList",
      component: "default",
      props: "{}",
      style: EXIT_ANIMATION,
      toaster: true,
    },
    { savedBom: bom(), holdFreshBom: true, permissions: ["E-CONFIGURACION"] },
  );
  await openEditor(page);
  await saveColor(page, "GRIS");
};
const cerrar = (page: Page) => editor(page, "open").getByRole("button", { name: "Cerrar", exact: true }).click();

const CIERRES: [string, (page: Page) => Promise<void>][] = [
  ["Cerrar", cerrar],
  ["la X", (page) => editor(page, "open").getByRole("button", { name: "Cerrar diálogo" }).click()],
  ["Escape", (page) => page.keyboard.press("Escape")],
];
const RESPUESTAS: [string, unknown[] | null][] = [
  ["sin OP abiertas", bom()],
  ["con OP abiertas", CON_OP],
  ["con error", null],
];

for (const [cierre, close] of CIERRES) {
  for (const [caso, respuesta] of RESPUESTAS) {
    test(`cerrar con ${cierre} y que la revisión responda ${caso}: no guarda ni avisa`, async ({ page }) => {
      await mountAndSave(page);
      await close(page);
      // Cerrado, pero todavía en pantalla: el caso que un `unmount` no ve.
      await expect(editor(page, "closed")).toBeVisible();
      await answerFreshBom(page, 0, respuesta);
      expect(await patches(page)).toHaveLength(0);
      await expect(aviso(page)).toHaveCount(0);
      await expect(toasts(page)).toHaveCount(0);
    });
  }
}

test("cerrar, reabrir y guardar con la primera revisión pendiente: solo guarda el segundo intento", async ({ page }) => {
  await mountAndSave(page);
  await cerrar(page);
  await expect(editor(page, "closed")).toBeVisible();
  await openEditor(page);
  // Contenido nuevo: el color abandonado no reaparece.
  await expect(colorSelect(page, "SHIFON", 1)).toHaveValue("901");
  await saveColor(page, "Sin color");

  await answerFreshBom(page, 0, bom());
  expect(await patches(page)).toHaveLength(0);
  await answerFreshBom(page, 1, bom());
  await expect.poll(() => patches(page)).toHaveLength(1);
  expect((await lastPost(page)).materia_prima_detalle[0].componente_variante).toBeNull();
  await expect(editor(page, "closed")).toBeVisible();
  expect(await patches(page)).toHaveLength(1);
});

test("un clic fuera no cierra el diálogo y el guardado normal termina", async ({ page }) => {
  await mountAndSave(page);
  await page.mouse.click(5, 5);
  await expect(editor(page, "open")).toBeVisible();
  await answerFreshBom(page, 0, bom());
  await expect.poll(() => patches(page)).toHaveLength(1);
  expect((await lastPost(page)).materia_prima_detalle[0].componente_variante).toBe(902);
  await expect(toasts(page)).toHaveText("Lista de materiales actualizada correctamente");
  await expect(editor(page, "closed")).toBeVisible();
});

test("sin cerrar, con OP abiertas sigue pidiendo confirmar", async ({ page }) => {
  await mountAndSave(page);
  await answerFreshBom(page, 0, CON_OP);
  await expect(aviso(page)).toBeVisible();
  expect(await patches(page)).toHaveLength(0);
});
