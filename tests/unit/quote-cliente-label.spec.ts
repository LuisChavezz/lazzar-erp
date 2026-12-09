import { expect, test } from "@playwright/test";
import {
  formatQuoteClienteDe,
  getQuoteClienteContacto,
  getQuoteClienteLabel,
  type QuoteClienteFields,
} from "@/src/features/quotes/utils/quoteClienteLabel";

/**
 * Convención única del nombre del cliente de una cotización (EC-810):
 * razón social cruda y contacto solo como línea secundaria. Las opciones del
 * filtro de cliente por id se prueban en `operations-quote-list-params.spec.ts`.
 */

const q = (overrides: Partial<QuoteClienteFields>): QuoteClienteFields => ({
  cliente: 10,
  cliente_razon_social: "ABARROTES ABEJA, SA DE CV",
  cliente_nombre: "GERARDO GOMEZ",
  ...overrides,
});

test.describe("getQuoteClienteLabel", () => {
  test("la razón social tal cual, sin cambiar mayúsculas", () => {
    expect(getQuoteClienteLabel(q({}))).toBe("ABARROTES ABEJA, SA DE CV");
    expect(getQuoteClienteLabel(q({ cliente_razon_social: "Somos cliente S. de R.L." }))).toBe(
      "Somos cliente S. de R.L.",
    );
  });

  test("razón social en blanco → contacto; ninguno → Cliente #id; sin cliente", () => {
    expect(getQuoteClienteLabel(q({ cliente_razon_social: "  " }))).toBe("GERARDO GOMEZ");
    expect(getQuoteClienteLabel(q({ cliente_razon_social: "", cliente_nombre: null }))).toBe(
      "Cliente #10",
    );
    expect(
      getQuoteClienteLabel({ cliente: null, cliente_nombre: null, cliente_razon_social: null }),
    ).toBe("Sin cliente");
  });
});

test.describe("getQuoteClienteContacto", () => {
  test("el contacto cuando aporta algo", () => {
    expect(getQuoteClienteContacto(q({}))).toBe("GERARDO GOMEZ");
  });

  test("nada si coincide con la razón social, si ya es la etiqueta o si no hay", () => {
    expect(
      getQuoteClienteContacto(q({ cliente_nombre: "conauto, sa de cv", cliente_razon_social: "CONAUTO, SA DE CV" })),
    ).toBeNull();
    expect(getQuoteClienteContacto(q({ cliente_razon_social: "" }))).toBeNull();
    expect(getQuoteClienteContacto(q({ cliente_nombre: " " }))).toBeNull();
    expect(
      getQuoteClienteContacto({ cliente: null, cliente_nombre: null, cliente_razon_social: null }),
    ).toBeNull();
  });
});

test("formatQuoteClienteDe no escribe «de Sin cliente»", () => {
  expect(formatQuoteClienteDe(q({}))).toBe(" de ABARROTES ABEJA, SA DE CV");
  expect(formatQuoteClienteDe({ cliente: null })).toBe("");
});
