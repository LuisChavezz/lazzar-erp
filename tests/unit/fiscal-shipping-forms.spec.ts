import { expect, test, type Page } from "@playwright/test";
import {
  createCustomer,
  CUSTOMER_IDS,
  expectShipping,
  expectShippingEditable,
  fiscalBox,
  fiscalShipping,
  openForm,
  pickCustomer,
  SAVED,
  savedAddressSelect,
  saveAndReadShipping,
  shippingInput,
  typeShipping,
  type FormKind,
  type Shipping,
} from "./support/quoteFormHarness";

/**
 * EC-1164 (issue #721): "Enviar al domicilio fiscal" no vacía ni pierde la
 * dirección de envío. Monta los formularios reales de alta, edición y Mesa de
 * Control. Corre con `npm run test:unit`.
 */

const NO_ADDRESS = {
  direccionEnvio: "",
  coloniaEnvio: "",
  codigoPostalEnvio: "",
  ciudadEnvio: "",
  estadoEnvio: "",
};

/** Sin domicilio que copiar: solo se rellenan los nombres del cliente. */
const namesOnly = (name: string): Shipping => ({
  destinatario: `CONTACTO ${name}`,
  empresaEnvio: `${name} SA`,
  ...NO_ADDRESS,
});

const TYPED: Shipping = {
  destinatario: "OTRO DESTINATARIO",
  empresaEnvio: "OTRA EMPRESA",
  direccionEnvio: "CALLE ESCRITA 1",
  coloniaEnvio: "COLONIA ESCRITA",
  codigoPostalEnvio: "44200",
  ciudadEnvio: "TLAQ",
  estadoEnvio: "NAY",
};

const EDITS: FormKind[] = ["edit", "mesa"];
const ALL_FORMS: FormKind[] = ["create", ...EDITS];

/** El cliente guardado va con los nombres del documento, no con los del catálogo. */
const savedCustomerFiscal: Shipping = {
  ...fiscalShipping("ALFA"),
  destinatario: "CONTACTO GUARDADO",
  empresaEnvio: "GUARDADO SA",
};

for (const form of EDITS) {
  test.describe(`A (${form}): el cliente guardado no está en el catálogo`, () => {
    test("la casilla sale deshabilitada con su motivo y guardar conserva la dirección", async ({
      page,
    }) => {
      await openForm(page, form, { cliente: CUSTOMER_IDS.AUSENTE });

      await expect(fiscalBox(page)).toBeDisabled();
      await expect(fiscalBox(page)).not.toBeChecked();
      await expect(fiscalBox(page)).toHaveAccessibleDescription(/incompleto o no está disponible/);
      await expectShippingEditable(page, true);
      expect(await saveAndReadShipping(page)).toEqual(SAVED);
    });
  });

  test.describe(`C (${form}): marcar y desmarcar con un cliente conocido`, () => {
    test("devuelve la dirección guardada, también a la segunda vez", async ({ page }) => {
      await openForm(page, form);

      for (let round = 0; round < 2; round += 1) {
        await fiscalBox(page).check();
        await expectShipping(page, savedCustomerFiscal);
        await expectShippingEditable(page, false);
        await fiscalBox(page).uncheck();
        await expectShipping(page, SAVED);
        await expectShippingEditable(page, true);
      }
      expect(await saveAndReadShipping(page)).toEqual(SAVED);
    });

    test("devuelve lo recién escrito", async ({ page }) => {
      await openForm(page, form);
      await typeShipping(page, TYPED);
      await fiscalBox(page).check();
      await expectShipping(page, savedCustomerFiscal);
      await fiscalBox(page).uncheck();
      await expectShipping(page, TYPED);
    });

    test("devuelve la dirección elegida en el selector de guardadas", async ({ page }) => {
      await openForm(page, form);
      await savedAddressSelect(page).selectOption("1");
      await expect(shippingInput(page, "direccionEnvio")).toHaveValue("CALLE GUARDADA 5");
      await fiscalBox(page).check();
      await fiscalBox(page).uncheck();
      await expect(shippingInput(page, "direccionEnvio")).toHaveValue("CALLE GUARDADA 5");
      await expect(shippingInput(page, "destinatario")).toHaveValue("DIR GUARDADA");
    });
  });

  test.describe(`Cambios de cliente (${form})`, () => {
    test("la dirección del cliente anterior no regresa al desmarcar", async ({ page }) => {
      await openForm(page, form);
      await fiscalBox(page).check();
      await pickCustomer(page, "BETA");
      await expect(fiscalBox(page)).toBeChecked();
      await expectShipping(page, fiscalShipping("BETA"));

      await fiscalBox(page).uncheck();
      await expectShipping(page, fiscalShipping("BETA"));
      await expectShippingEditable(page, true);
    });

    test("volver a elegir el mismo cliente deja recuperar la dirección", async ({ page }) => {
      await openForm(page, form);
      await typeShipping(page, { direccionEnvio: "CALLE ESCRITA 1" });
      await pickCustomer(page, "ALFA");
      await expect(fiscalBox(page)).toBeChecked();
      await expectShipping(page, fiscalShipping("ALFA"));
      // Otra vez, ya marcada: la copia sigue siendo la primera.
      await pickCustomer(page, "ALFA");
      await fiscalBox(page).uncheck();
      await expectShipping(page, { ...SAVED, direccionEnvio: "CALLE ESCRITA 1" });
    });

    test("volver a elegir el mismo cliente sin domicilio completo no toca el envío", async ({
      page,
    }) => {
      await openForm(page, form, { cliente: CUSTOMER_IDS.VACIO });
      await pickCustomer(page, "VACIO");
      await expect(fiscalBox(page)).not.toBeChecked();
      await expectShipping(page, SAVED);
    });
  });

  test(`Limpiar (${form}): vuelve a lo guardado y no deja una copia vieja`, async ({ page }) => {
    await openForm(page, form);
    await typeShipping(page, TYPED);
    await fiscalBox(page).check();
    await page.getByRole("button", { name: "Limpiar", exact: true }).click();
    await expect(fiscalBox(page)).not.toBeChecked();
    await expectShipping(page, SAVED);

    await fiscalBox(page).check();
    await expectShipping(page, savedCustomerFiscal);
    await fiscalBox(page).uncheck();
    await expectShipping(page, SAVED);
  });
}

for (const form of ALL_FORMS) {
  test.describe(`B (${form}): cliente sin domicilio fiscal completo`, () => {
    for (const name of ["PARCIAL", "VACIO", "ESPACIOS"]) {
      test(`${name}: sin marcar, sin copiar y con el envío editable`, async ({ page }) => {
        await openForm(page, form);
        await pickCustomer(page, name);

        await expect(fiscalBox(page)).not.toBeChecked();
        await expect(fiscalBox(page)).toBeDisabled();
        await expect(fiscalBox(page)).toHaveAccessibleDescription(
          /incompleto o no está disponible/,
        );
        await expectShippingEditable(page, true);
        // En edición había otro cliente con dirección: la suya se vacía.
        await expectShipping(page, namesOnly(name));
      });
    }

    test("de un cliente completo a uno sin domicilio no queda la dirección anterior", async ({
      page,
    }) => {
      await openForm(page, form);
      await pickCustomer(page, "BETA");
      await expectShipping(page, fiscalShipping("BETA"));
      await pickCustomer(page, "VACIO");
      await expect(fiscalBox(page)).not.toBeChecked();
      await expectShipping(page, namesOnly("VACIO"));
      await expectShippingEditable(page, true);
      expect(await saveAndReadShipping(page)).toEqual(namesOnly("VACIO"));
    });
  });

  test(`Cliente completo (${form}): se marca y se copia solo`, async ({ page }) => {
    await openForm(page, form);
    await pickCustomer(page, "BETA");
    await expect(fiscalBox(page)).toBeChecked();
    await expect(fiscalBox(page)).toBeEnabled();
    await expect(fiscalBox(page)).toHaveAccessibleDescription("");
    await expectShipping(page, fiscalShipping("BETA"));
    await expectShippingEditable(page, false);
    expect(await saveAndReadShipping(page)).toEqual(fiscalShipping("BETA"));
  });

  test(`Cliente recién creado (${form}): misma regla que uno elegido`, async ({ page }) => {
    await openForm(page, form);
    await createCustomer(page);
    await expect(fiscalBox(page)).toBeChecked();
    await expectShipping(page, fiscalShipping("NUEVO"));
    await fiscalBox(page).uncheck();
    await expectShipping(page, fiscalShipping("NUEVO"));
  });
}

/** El selector es no controlado: lo que muestra debe ser siempre lo que se aplicó. */
for (const form of ALL_FORMS) {
  test.describe(`Selector de direcciones guardadas (${form})`, () => {
    /** Con `ALFA`, la casilla sin marcar y su dirección 1 elegida. */
    const chooseSavedAddress = async (page: Page) => {
      if (form === "create") {
        await pickCustomer(page, "ALFA");
        await fiscalBox(page).uncheck();
      }
      await savedAddressSelect(page).selectOption("1");
      await expect(shippingInput(page, "direccionEnvio")).toHaveValue("CALLE GUARDADA 5");
      await expect(savedAddressSelect(page)).toHaveValue("1");
    };

    test("otro cliente con sus direcciones en caché: vuelve al texto inicial", async ({ page }) => {
      await openForm(page, form);
      // Deja en caché las direcciones de VACIO y vuelve a ALFA.
      await pickCustomer(page, "VACIO");
      await expect(savedAddressSelect(page).locator('option[value="2"]')).toBeAttached();
      await pickCustomer(page, "ALFA");
      await fiscalBox(page).uncheck();
      await savedAddressSelect(page).selectOption("1");
      await expect(shippingInput(page, "direccionEnvio")).toHaveValue("CALLE GUARDADA 5");

      await pickCustomer(page, "VACIO");
      await expect(savedAddressSelect(page).locator('option[value="2"]')).toBeAttached();
      await expectShipping(page, namesOnly("VACIO"));
      await expect(savedAddressSelect(page)).toHaveValue("");
      await savedAddressSelect(page).selectOption("2");
      await expect(shippingInput(page, "direccionEnvio")).toHaveValue("CALLE VACIO 8");
      await expect(savedAddressSelect(page)).toHaveValue("2");
    });

    test("marcar y desmarcar la casilla lo devuelve al texto inicial", async ({ page }) => {
      await openForm(page, form);
      await chooseSavedAddress(page);
      await fiscalBox(page).check();
      await fiscalBox(page).uncheck();
      await expect(savedAddressSelect(page)).toHaveValue("");
    });

    // En el alta, "Limpiar" quita el cliente y con él el selector.
    if (form !== "create") {
      test("Limpiar lo devuelve al texto inicial y deja elegir la misma", async ({ page }) => {
        await openForm(page, form);
        await chooseSavedAddress(page);
        await page.getByRole("button", { name: "Limpiar", exact: true }).click();
        await expectShipping(page, SAVED);
        await expect(savedAddressSelect(page)).toHaveValue("");
        await savedAddressSelect(page).selectOption("1");
        await expect(shippingInput(page, "direccionEnvio")).toHaveValue("CALLE GUARDADA 5");
      });
    }
  });
}

test.describe("Alta", () => {
  test("sin cliente, la casilla dice que falta elegirlo", async ({ page }) => {
    await openForm(page, "create");
    await expect(fiscalBox(page)).toBeDisabled();
    await expect(fiscalBox(page)).toHaveAccessibleDescription(/Selecciona un cliente/);
  });

  test("C: tras elegir cliente, desmarcar, escribir y volver a marcar, regresa lo escrito", async ({
    page,
  }) => {
    await openForm(page, "create");
    await pickCustomer(page, "ALFA");
    await fiscalBox(page).uncheck();
    await expectShipping(page, fiscalShipping("ALFA"));
    await typeShipping(page, TYPED);
    await fiscalBox(page).check();
    await expectShipping(page, fiscalShipping("ALFA"));
    await fiscalBox(page).uncheck();
    await expectShipping(page, TYPED);
  });
});

/**
 * Primer cliente: no hay uno anterior al que pertenezca la dirección capturada.
 * Mesa de Control no llega aquí: un pedido siempre tiene cliente.
 */
const WITHOUT_CUSTOMER: { form: FormKind; captured: Shipping; open: (page: Page) => Promise<void> }[] =
  [
    {
      form: "create",
      captured: TYPED,
      open: async (page) => {
        await openForm(page, "create");
        await typeShipping(page, TYPED);
      },
    },
    { form: "edit", captured: SAVED, open: (page) => openForm(page, "edit", { cliente: null }) },
  ];

for (const { form, captured, open } of WITHOUT_CUSTOMER) {
  test.describe(`Primer cliente (${form}), con una dirección ya capturada`, () => {
    test("completo: se copia el fiscal y desmarcar devuelve la capturada", async ({ page }) => {
      await open(page);
      await expectShipping(page, captured);
      await expect(fiscalBox(page)).toBeDisabled();
      await pickCustomer(page, "ALFA");
      await expect(fiscalBox(page)).toBeChecked();
      await expectShipping(page, fiscalShipping("ALFA"));

      await fiscalBox(page).uncheck();
      await expectShipping(page, captured);
      expect(await saveAndReadShipping(page)).toEqual(captured);
    });

    test("elegirlo otra vez, aún marcado, no cambia lo que se recupera", async ({ page }) => {
      await open(page);
      await pickCustomer(page, "ALFA");
      await pickCustomer(page, "ALFA");
      await fiscalBox(page).uncheck();
      await expectShipping(page, captured);
    });

    test("después otro cliente: la dirección del principio no regresa", async ({ page }) => {
      await open(page);
      await pickCustomer(page, "ALFA");
      await pickCustomer(page, "BETA");
      await fiscalBox(page).uncheck();
      await expectShipping(page, fiscalShipping("BETA"));
    });

    test("recién creado: misma regla", async ({ page }) => {
      await open(page);
      await createCustomer(page);
      await expectShipping(page, fiscalShipping("NUEVO"));
      await fiscalBox(page).uncheck();
      await expectShipping(page, captured);
    });

    test("sin domicilio completo: la capturada no se toca", async ({ page }) => {
      await open(page);
      await pickCustomer(page, "PARCIAL");
      await expect(fiscalBox(page)).not.toBeChecked();
      await expect(fiscalBox(page)).toBeDisabled();
      await expectShipping(page, captured);
      await expectShippingEditable(page, true);
    });
  });
}

test("Primer cliente (create) sin domicilio: solo rellena el nombre que falta", async ({ page }) => {
  await openForm(page, "create");
  await typeShipping(page, { ...TYPED, empresaEnvio: "" });
  await pickCustomer(page, "VACIO");
  await expectShipping(page, { ...TYPED, empresaEnvio: "VACIO SA" });
});

test("Primer cliente (create) sin nada capturado: desmarcar deja el fiscal, editable", async ({
  page,
}) => {
  await openForm(page, "create");
  await pickCustomer(page, "ALFA");
  await fiscalBox(page).uncheck();
  await expectShipping(page, fiscalShipping("ALFA"));
  await expectShippingEditable(page, true);
});

test.describe("Mesa de Control: el domicilio fiscal es el guardado en el pedido", () => {
  const ORDER_ADDRESS = {
    cliente_direccion_fiscal: "FISCAL PEDIDO",
    cliente_colonia: "COL PEDIDO",
    cliente_codigo_postal: "44900",
    cliente_ciudad: "CIUDAD PEDIDO",
    cliente_estado: "ESTADO PEDIDO",
  };
  const orderShipping: Shipping = {
    destinatario: "CONTACTO GUARDADO",
    empresaEnvio: "GUARDADO SA",
    direccionEnvio: "FISCAL PEDIDO",
    coloniaEnvio: "COL PEDIDO",
    codigoPostalEnvio: "44900",
    ciudadEnvio: "CIUDAD PEDIDO",
    estadoEnvio: "ESTADO PEDIDO",
  };

  test("completo en el pedido: se usa aunque el cliente no esté en el catálogo", async ({ page }) => {
    await openForm(page, "mesa", { cliente: CUSTOMER_IDS.AUSENTE, document: ORDER_ADDRESS });
    await expect(fiscalBox(page)).toBeEnabled();
    await fiscalBox(page).check();
    await expectShipping(page, orderShipping);
    await fiscalBox(page).uncheck();
    await expectShipping(page, SAVED);
  });

  test("con un hueco que el catálogo no cubre: deshabilitada", async ({ page }) => {
    await openForm(page, "mesa", {
      cliente: CUSTOMER_IDS.AUSENTE,
      document: { ...ORDER_ADDRESS, cliente_colonia: "  " },
    });
    await expect(fiscalBox(page)).toBeDisabled();
    expect(await saveAndReadShipping(page)).toEqual(SAVED);
  });

  test("con un hueco que el catálogo sí cubre: se usa lo que muestra el formulario", async ({
    page,
  }) => {
    await openForm(page, "mesa", { document: { ...ORDER_ADDRESS, cliente_colonia: "" } });
    await fiscalBox(page).check();
    await expectShipping(page, { ...orderShipping, coloniaEnvio: "COL ALFA" });
  });
});
