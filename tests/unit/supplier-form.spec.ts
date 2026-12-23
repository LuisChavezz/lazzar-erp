import { expect, test, type Page } from "@playwright/test";
import {
  cached,
  detailReads,
  files,
  internationalSupplier,
  maquilaListsInvalidated,
  openSuppliers,
  refetchDetail,
  seedCache,
  seedMaquilaLists,
  setDetail,
  settleDetail,
  supplier,
  supplierReads,
  verifiedRfcs,
  writes,
  type SupplierSetup,
} from "./support/supplierHarness";

/** EC-1173: alta, edición, detalle y lista de proveedores con las pantallas reales. */

const GENERIC_RFC = "XEXX010101000";

const input = (page: Page, field: string) => page.locator(`[name="${field}"]`);
const toggle = (page: Page, label: string) => page.getByRole("checkbox", { name: label, exact: true });
const country = (page: Page) => page.getByRole("button", { name: /^País/ });
const save = (page: Page) => page.getByRole("button", { name: /(Actualizar|Guardar) Proveedor/ }).click();
const bodies = async (page: Page) => (await writes(page)).map(({ method, body }) => ({ method, body }));

const openEdit = async (page: Page, setup: Omit<SupplierSetup, "screen">) => {
  await openSuppliers(page, { ...setup, screen: { name: "detail", id: 7 } });
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await expect(input(page, "nombre")).toBeVisible();
};

/** Una opción del menú de la primera fila de la lista. */
const rowMenu = async (page: Page, item: string) => {
  await page.locator("tbody tr").first().getByRole("button").last().click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
};

/** Avisos en pantalla. `includeHidden`: con un diálogo abierto, lo demás queda oculto para los roles. */
const toasts = (page: Page) => page.getByRole("status", { includeHidden: true });

/** Sin avisos AHORA: un `toHaveCount(0)` esperaría a que el aviso caducara. */
const expectNoToast = async (page: Page) => {
  await page.waitForTimeout(300);
  expect(await toasts(page).allTextContents()).toEqual([]);
};

const openCreate = async (page: Page, setup: Omit<SupplierSetup, "screen"> = {}) => {
  await openSuppliers(page, { ...setup, screen: { name: "list" } });
  await page.getByRole("button", { name: "Nuevo Proveedor" }).click();
  await expect(input(page, "nombre")).toBeVisible();
};

const fillRequired = async (page: Page) => {
  await input(page, "nombre").fill("Nuevo");
  await input(page, "razon_social").fill("Nuevo SA");
  await input(page, "sat_regimen_fiscal").selectOption("1");
  await input(page, "sat_forma_pago").selectOption("2");
  await input(page, "sat_metodo_pago").selectOption("3");
};

const pickCountry = async (page: Page, search: string, name: string) => {
  await country(page).click();
  await page.getByPlaceholder("Buscar país...").fill(search);
  await page.getByRole("button", { name, exact: true }).click();
  await page.getByRole("button", { name: "Confirmar selección" }).click();
  await expect(country(page)).toContainText(name);
};

test.describe("alta", () => {
  test("internacional con varios tipos y sin datos de contacto", async ({ page }) => {
    await openCreate(page);
    await fillRequired(page);
    await toggle(page, "Materia prima").check();
    await toggle(page, "Bordador").check();
    await expect(country(page)).toHaveCount(0);
    await toggle(page, "Internacional").check();

    // El genérico se propone y se verifica solo.
    await expect(input(page, "rfc")).toHaveValue(GENERIC_RFC);
    await expect(input(page, "rfc")).toBeDisabled();
    expect(await verifiedRfcs(page)).toEqual([GENERIC_RFC]);

    // Falta el país y qué se le compra: cada aviso en su campo.
    await save(page);
    await expect(page.getByText("Indica el país del proveedor internacional.")).toBeVisible();
    await expect(page.getByText("Indica qué se le compra: telas, avíos o prendas.")).toBeVisible();
    expect(await writes(page)).toEqual([]);

    await toggle(page, "Avíos").check();
    await expect(page.getByText("Indica qué se le compra: telas, avíos o prendas.")).toHaveCount(0);
    await pickCountry(page, "peru", "Perú");
    await expect(page.getByText("Indica el país del proveedor internacional.")).toHaveCount(0);
    await save(page);

    await expect.poll(async () => (await writes(page)).length).toBe(1);
    const [{ method, body }] = await writes(page);
    expect(method).toBe("post");
    expect(body).toMatchObject({
      es_proveedor_mp: true,
      es_proveedor_pt: false,
      es_bordador: true,
      es_maquilero: false,
      es_internacional: true,
      internacional_telas: false,
      internacional_avios: true,
      internacional_prendas: false,
      pais: "Perú",
      tax_id: "",
      rfc: GENERIC_RFC,
      email: "",
      telefono: "",
      contacto_principal: "",
      moneda: 4,
    });
    expect(Object.values(body)).not.toContain(null);
  });

  test("no reemplaza un RFC escrito ni lo da por verificado", async ({ page }) => {
    await openCreate(page);
    await input(page, "rfc").fill("EKU9003173C9");
    await toggle(page, "Internacional").check();
    await expect(input(page, "rfc")).toHaveValue("EKU9003173C9");
    await expect(input(page, "rfc")).toBeEnabled();
    expect(await verifiedRfcs(page)).toEqual([]);
  });

  test("si el genérico no pasa la verificación, no queda verificado", async ({ page }) => {
    await openCreate(page, { rfcValid: false });
    await toggle(page, "Internacional").check();
    await expect(page.getByText("El RFC no es válido.")).toBeVisible();
    await expect(input(page, "rfc")).toBeEnabled();
    await expect(page.getByRole("button", { name: "Verificar RFC" })).toBeVisible();
  });

  test("desmarcar conserva lo escrito hasta guardar", async ({ page }) => {
    await openCreate(page);
    await toggle(page, "Internacional").check();
    await toggle(page, "Telas").check();
    await input(page, "tax_id").fill("US-55");
    await pickCountry(page, "china", "China");
    await toggle(page, "Internacional").uncheck();
    await expect(input(page, "rfc")).toHaveValue("");
    await expect(country(page)).toHaveCount(0);

    await toggle(page, "Internacional").check();
    await expect(toggle(page, "Telas")).toBeChecked();
    await expect(input(page, "tax_id")).toHaveValue("US-55");
    await expect(country(page)).toContainText("China");
    await expect(input(page, "rfc")).toHaveValue(GENERIC_RFC);
  });
});

test.describe("edición", () => {
  test("cambiar solo el teléfono envía solo el teléfono", async ({ page }) => {
    await openEdit(page, { suppliers: [supplier({ es_maquilero: true, es_bordador: true })] });
    await expect(toggle(page, "Maquilero")).toBeChecked();
    await expect(toggle(page, "Bordador")).toBeChecked();
    await input(page, "telefono").fill("5555555555");
    await save(page);
    await expect.poll(() => bodies(page)).toEqual([{ method: "patch", body: { telefono: "5555555555" } }]);
  });

  test("volver a elegir lo mismo en los catálogos no cuenta como cambio", async ({ page }) => {
    await openEdit(page, { suppliers: [supplier()] });
    await input(page, "moneda").selectOption("4");
    await input(page, "sat_forma_pago").selectOption("2");
    await save(page);
    await expect(page.getByText("No hay cambios que guardar.")).toBeVisible();
    await expect(input(page, "nombre")).toHaveCount(0);
    expect(await writes(page)).toEqual([]);
  });

  test("sin contacto se puede guardar, y también vaciarlo", async ({ page }) => {
    await openEdit(page, { suppliers: [supplier()] });
    await input(page, "email").fill("");
    await input(page, "telefono").fill("");
    await input(page, "contacto_principal").fill("");
    await save(page);
    await expect
      .poll(() => bodies(page))
      .toEqual([{ method: "patch", body: { email: "", telefono: "", contacto_principal: "" } }]);
  });

  test("desmarcar internacional pide el RFC real y apaga lo demás", async ({ page }) => {
    await openEdit(page, { suppliers: [internationalSupplier()] });
    await toggle(page, "Internacional").uncheck();
    await expect(input(page, "rfc")).toHaveValue("");
    await expect(input(page, "rfc")).toBeEnabled();
    await save(page);
    await expect(page.getByText("El RFC es requerido")).toBeVisible();
    expect(await writes(page)).toEqual([]);

    await input(page, "rfc").fill("EKU9003173C9");
    await page.getByRole("button", { name: "Verificar RFC" }).click();
    await expect(input(page, "rfc")).toBeDisabled();
    await save(page);
    await expect.poll(() => bodies(page)).toEqual([
      {
        method: "patch",
        body: {
          rfc: "EKU9003173C9",
          es_internacional: false,
          internacional_telas: false,
          pais: "",
          tax_id: "",
        },
      },
    ]);
  });

  test("un país que no está en la lista sigue elegido y a la vista", async ({ page }) => {
    await openEdit(page, { suppliers: [internationalSupplier({ pais: "R.P. CHINA" })] });
    await expect(country(page)).toContainText("R.P. CHINA");
    await country(page).click();
    await page.getByPlaceholder("Buscar país...").fill("japon");
    await expect(page.getByRole("dialog").last().getByText("R.P. CHINA")).toBeVisible();
    await expect(page.getByRole("button", { name: "Japón", exact: true })).toBeVisible();
    await page.getByRole("dialog").last().getByRole("button", { name: "Cancelar" }).click();
    await input(page, "telefono").fill("55");
    await save(page);
    await expect.poll(() => bodies(page)).toEqual([{ method: "patch", body: { telefono: "55" } }]);
  });

  test("los 400 de país y de internacional salen en su campo", async ({ page }) => {
    await openEdit(page, {
      suppliers: [internationalSupplier()],
      writeError: { pais: ["País del servidor"], es_internacional: ["Tipo del servidor"] },
    });
    await input(page, "telefono").fill("55");
    await save(page);
    await expect(page.locator('[data-field="pais"]')).toContainText("País del servidor");
    await expect(page.getByText("Tipo del servidor")).toBeVisible();
    // El formulario sigue abierto con lo capturado.
    await expect(input(page, "telefono")).toHaveValue("55");
  });

  test("un catálogo que ya no trae el valor guardado pide elegir otro", async ({ page }) => {
    await openEdit(page, { suppliers: [supplier()], currencies: [9] });
    await input(page, "telefono").fill("55");
    await save(page);
    await expect(page.getByText("Selecciona una moneda")).toBeVisible();
    expect(await writes(page)).toEqual([]);
  });
});

test.describe("detalle", () => {
  test("muestra todos los tipos y los datos internacionales, sin interruptor", async ({ page }) => {
    await openSuppliers(page, {
      screen: { name: "detail", id: 7 },
      suppliers: [internationalSupplier({ es_proveedor_mp: true, internacional_prendas: true, email: "", telefono: "" })],
    });
    await expect(page.getByText("Materia prima", { exact: true })).toBeVisible();
    await expect(page.getByText("Telas, Prendas")).toBeVisible();
    await expect(page.getByText("China", { exact: true })).toBeVisible();
    await expect(page.getByText("CN-1")).toBeVisible();
    await expect(page.getByRole("checkbox")).toHaveCount(0);
  });

  test("un nacional sin tipos no muestra el panel internacional", async ({ page }) => {
    await openSuppliers(page, { screen: { name: "detail", id: 7 }, suppliers: [supplier()] });
    await expect(page.getByText("Contacto principal")).toBeVisible();
    await expect(page.getByText("Internacional")).toHaveCount(0);
  });
});

test.describe("detalle mientras llega la respuesta", () => {
  const OLD = supplier({ telefono: "1111" });
  const SAVED = supplier({ telefono: "2222" });
  const LIST_PAGE: [(string | number)[], unknown] = [
    ["suppliers", "list", "otra-pagina"],
    { count: 1, next: null, previous: null, results: [SAVED] },
  ];
  const edit = (page: Page) => page.getByRole("button", { name: "Editar", exact: true });
  const openHeld = (page: Page, cache: SupplierSetup["cache"]) =>
    openSuppliers(page, {
      screen: { name: "detail", id: 7 },
      suppliers: [supplier({ telefono: "3333" })],
      holdDetail: true,
      cache,
    });

  test("con el catálogo viejo, muestra la fila de la tabla", async ({ page }) => {
    await openHeld(page, [[["suppliers"], [OLD]], LIST_PAGE]);
    await expect(page.getByText("2222")).toBeVisible();
    await expect(page.getByText("1111")).toHaveCount(0);
  });

  test("sin fila en la tabla, usa el catálogo", async ({ page }) => {
    await openHeld(page, [[["suppliers"], [OLD]]]);
    await expect(page.getByText("1111")).toBeVisible();
  });

  test("abrir «Editar» antes de la respuesta la espera y abre con los datos del servidor", async ({ page }) => {
    await openHeld(page, [LIST_PAGE]);
    await edit(page).click();
    await expect(page.getByText("Cargando proveedor")).toBeVisible();
    await expect(input(page, "telefono")).toHaveCount(0);
    await settleDetail(page, true);
    await expect(input(page, "telefono")).toHaveValue("3333");
  });

  test("si la carga inicial falla con «Editar» abierto, solo queda el error de la página", async ({ page }) => {
    await openHeld(page, [LIST_PAGE]);
    await edit(page).click();
    await settleDetail(page, false);
    await expect(page.getByText("No se pudo cargar el proveedor")).toHaveCount(1);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expectNoToast(page);
  });
});

test.describe("la edición parte de lo que hay ahora en el servidor", () => {
  const A = supplier({ telefono: "1111" });
  const B = supplier({ telefono: "2222" });

  /** Abre "Editar" con la copia vieja (A) a la vista: el detalle en caché o la fila de la tabla. */
  const openStale = async (page: Page, from: "detail" | "list", detail: SupplierSetup["detail"]) => {
    if (from === "detail") {
      await openSuppliers(page, {
        screen: { name: "detail", id: 7 },
        suppliers: [A],
        cache: [[["suppliers", 7], A]],
        detail,
      });
    } else {
      await openSuppliers(page, { screen: { name: "list" }, suppliers: [A], detail });
    }
    await expect(page.getByText("1111")).toBeVisible();
    expect(await detailReads(page)).toBe(0);
    if (from === "detail") await page.getByRole("button", { name: "Editar", exact: true }).click();
    else await rowMenu(page, "Editar");
  };

  for (const from of ["detail", "list"] as const) {
    const origin = from === "detail" ? "desde el detalle" : "desde la lista";

    test(`${origin}: muestra lo del servidor y corregirlo sí se envía`, async ({ page }) => {
      await openStale(page, from, B);
      await expect(input(page, "telefono")).toHaveValue("2222");
      await input(page, "telefono").fill("1111");
      await save(page);
      await expect.poll(() => bodies(page)).toEqual([{ method: "patch", body: { telefono: "1111" } }]);
    });

    test(`${origin}: una lectura fallida ofrece reintentar, nunca los datos viejos`, async ({ page }) => {
      await openStale(page, from, 500);
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByText("No se pudo cargar el proveedor", { exact: true })).toBeVisible();
      await expect(input(page, "telefono")).toHaveCount(0);
      await expectNoToast(page);
      await setDetail(page, B);
      await dialog.getByRole("button", { name: "Reintentar" }).click();
      await expect(input(page, "telefono")).toHaveValue("2222");
    });

    test(`${origin}: un proveedor que ya no está se dice una sola vez`, async ({ page }) => {
      await openStale(page, from, 404);
      await expect(page.getByText("Proveedor no disponible")).toHaveCount(1);
      await expect(input(page, "telefono")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
      await expectNoToast(page);
    });
  }

  test("cerrar tras una lectura fallida no repite el error en un toast", async ({ page }) => {
    await openStale(page, "detail", 500);
    await expect(page.getByRole("dialog").getByRole("button", { name: "Reintentar" })).toBeVisible();
    await page.getByRole("button", { name: "Cerrar diálogo" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText("1111")).toBeVisible();
    await expectNoToast(page);
  });

  test("una relectura con el formulario abierto conserva lo escrito y la base", async ({ page }) => {
    await openEdit(page, { suppliers: [A] });
    await input(page, "contacto_principal").fill("LUIS");
    await setDetail(page, supplier({ telefono: "2222", nombre: "OTRO NOMBRE" }));
    await refetchDetail(page);
    await expect(page.getByRole("heading", { name: "OTRO NOMBRE", includeHidden: true })).toHaveCount(1);
    await expect(input(page, "contacto_principal")).toHaveValue("LUIS");
    await expect(input(page, "telefono")).toHaveValue("1111");
    await save(page);
    await expect.poll(() => bodies(page)).toEqual([{ method: "patch", body: { contacto_principal: "LUIS" } }]);
  });

  test("si desaparece con el formulario abierto, avisa que lo capturado no se guardó", async ({ page }) => {
    await openEdit(page, { suppliers: [A] });
    await input(page, "telefono").fill("3333");
    await setDetail(page, 404);
    await refetchDetail(page);
    await expect(page.getByText("Proveedor no disponible")).toBeVisible();
    await expect(toasts(page)).toHaveText("El proveedor ya no está disponible; los cambios no se guardaron.");
  });

  test("reabrir tras guardar vuelve a leer y muestra lo guardado", async ({ page }) => {
    await openStale(page, "list", B);
    await input(page, "telefono").fill("3333");
    await save(page);
    await expect(input(page, "telefono")).toHaveCount(0);
    const reads = await detailReads(page);
    await rowMenu(page, "Editar");
    await expect(input(page, "telefono")).toHaveValue("3333");
    expect(await detailReads(page)).toBe(reads + 1);
  });

  test("el alta no lee ningún proveedor", async ({ page }) => {
    await openCreate(page, { suppliers: [A] });
    expect(await detailReads(page)).toBe(0);
  });
});

test.describe("lista", () => {
  const SUPPLIERS = [
    supplier({ es_bordador: true, es_maquilero: true }),
    supplier({ id: 8, codigo: "PROV00008", nombre: "SIN TIPO", email: "", telefono: "" }),
  ];

  test("una etiqueta por tipo y — sin ninguno", async ({ page }) => {
    await openSuppliers(page, { screen: { name: "list" }, suppliers: SUPPLIERS });
    const row = page.locator("tbody tr").filter({ hasText: "TELAS DEL NORTE SA" }).first();
    await expect(row.getByText("Bordador", { exact: true })).toBeVisible();
    await expect(row.getByText("Maquilero", { exact: true })).toBeVisible();
    const typeCell = page.locator("tbody tr").filter({ hasText: "SIN TIPO" }).locator("td").nth(3);
    await expect(typeCell).toHaveText("—");
  });

  test("el nombre completo se lee en el tooltip, con y sin acceso al detalle", async ({ page }) => {
    const nombre = "COMERCIALIZADORA DE TELAS Y AVÍOS DEL BAJÍO Y OCCIDENTE";
    const setup = { screen: { name: "list" as const }, suppliers: [supplier({ nombre })] };
    await openSuppliers(page, setup);
    // El nombre accesible del enlace sigue siendo solo el del proveedor.
    await expect(page.getByRole("link", { name: nombre, exact: true })).toHaveAttribute(
      "title",
      `Ver detalle de ${nombre}`,
    );

    await openSuppliers(page, { ...setup, permissions: ["E-COMPRAS-PROV"] });
    await expect(page.locator("tbody").getByText(nombre, { exact: true })).toHaveAttribute("title", nombre);
    await expect(page.locator("tbody").getByRole("link")).toHaveCount(0);
  });

  test("el filtro vive en la URL y la exportación lo respeta", async ({ page }) => {
    await openSuppliers(page, { screen: { name: "list" }, suppliers: SUPPLIERS });
    await expect(page.getByText("SIN TIPO")).toBeVisible();
    await page.getByRole("button", { name: /Filtrar por tipo/i }).click();
    await page.getByRole("menuitemradio", { name: "Bordador", exact: true }).click();
    await expect(page.getByText("SIN TIPO")).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get("clasificacion")).toBe("es_bordador");

    await page.getByRole("button", { name: "Exportar proveedores a Excel" }).click();
    await expect.poll(async () => (await files(page)).length).toBe(1);
    const [csv] = await files(page);
    expect(csv).toContain("Tipo");
    expect(csv).toContain('"Bordador, Maquilero"');
    expect(csv).not.toContain("SIN TIPO");
    await page.getByRole("button", { name: "Exportar proveedores a PDF" }).click();
    await expect.poll(async () => (await files(page)).length).toBe(2);
    const pdf = (await files(page))[1];
    expect(pdf).toContain('"Bordador, Maquilero"');
    expect(pdf).not.toContain("SIN TIPO");
    expect((await supplierReads(page)).at(-1)).toMatchObject({ clasificacion: "es_bordador" });
  });

  test("un tipo desconocido en la URL no se envía", async ({ page }) => {
    await openSuppliers(page, {
      screen: { name: "list" },
      suppliers: SUPPLIERS,
      url: "/procurement/suppliers?clasificacion=es_otro",
    });
    await expect(page.getByText("SIN TIPO")).toBeVisible();
    expect((await supplierReads(page)).every((params) => !("clasificacion" in params))).toBe(true);
  });
});

test.describe("alta, edición y baja refrescan los selectores de maquila", () => {
  test("alta", async ({ page }) => {
    await openCreate(page);
    await seedMaquilaLists(page);
    await fillRequired(page);
    await input(page, "rfc").fill("EKU9003173C9");
    await page.getByRole("button", { name: "Verificar RFC" }).click();
    await toggle(page, "Bordador").check();
    await expect(input(page, "rfc")).toBeDisabled();
    await save(page);
    await expect.poll(() => maquilaListsInvalidated(page)).toEqual([true, true]);
  });

  test("edición: además, reabrir muestra lo guardado", async ({ page }) => {
    await openSuppliers(page, { screen: { name: "list" }, suppliers: [supplier()] });
    await rowMenu(page, "Editar");
    await seedMaquilaLists(page);
    await toggle(page, "Bordador").check();
    await save(page);
    await expect.poll(() => maquilaListsInvalidated(page)).toEqual([true, true]);
    await expect(page.locator("tbody").getByText("Bordador", { exact: true })).toBeVisible();
    await rowMenu(page, "Editar");
    await expect(toggle(page, "Bordador")).toBeChecked();
  });

  test("edición: escribe la tabla y el detalle; el catálogo solo se invalida", async ({ page }) => {
    const other = supplier({ id: 8, nombre: "OTRO" });
    await openSuppliers(page, { screen: { name: "list" }, suppliers: [supplier()] });
    await rowMenu(page, "Editar");
    await expect(input(page, "telefono")).toBeVisible();
    // Sin nadie observándolas, no se vuelven a pedir: queda a la vista lo escrito.
    // El detalle sí lo observa el diálogo: su relectura falla, para lo mismo.
    await setDetail(page, 500);
    const listKey = ["suppliers", "list", "otra-pagina"];
    const listPage = (row: unknown) => ({ count: 2, next: null, previous: null, results: [row, other] });
    await seedCache(page, listKey, listPage(supplier()));
    await seedCache(page, ["suppliers", 7], supplier());
    await seedCache(page, ["suppliers", 8], other);
    await seedCache(page, ["suppliers"], [supplier(), other]);
    await input(page, "telefono").fill("5555");
    await save(page);

    const saved = supplier({ telefono: "5555" });
    await expect.poll(() => cached(page, ["suppliers"])).toEqual({ data: [supplier(), other], isInvalidated: true });
    expect(await cached(page, listKey)).toEqual({ data: listPage(saved), isInvalidated: true });
    expect((await cached(page, ["suppliers", 7])).data).toEqual(saved);
    expect((await cached(page, ["suppliers", 8])).data).toEqual(other);
  });

  test("baja", async ({ page }) => {
    await openSuppliers(page, { screen: { name: "list" }, suppliers: [supplier()] });
    await seedMaquilaLists(page);
    await rowMenu(page, "Desactivar");
    await page.getByRole("button", { name: "Desactivar", exact: true }).click();
    await expect.poll(() => maquilaListsInvalidated(page)).toEqual([true, true]);
  });
});
