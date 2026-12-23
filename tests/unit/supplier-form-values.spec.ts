import { expect, test } from "@playwright/test";
import {
  SUPPLIER_COUNTRIES,
  countryOptions,
  matchesCountry,
} from "@/src/features/suppliers/constants/supplierCountries";
import { SUPPLIER_TYPES, supplierTypesText } from "@/src/features/suppliers/constants/supplierTypes";
import { SupplierFormSchema, type SupplierFormValues } from "@/src/features/suppliers/schemas/supplier.schema";
import {
  buildSupplierUpdatePayload,
  rfcOnInternationalChange,
  supplierEditValues,
  toSupplierWriteFields,
} from "@/src/features/suppliers/utils/supplierFormValues";
import { suppliersTable } from "@/src/features/suppliers/utils/suppliersTableQueries";
import { readServerTableState } from "@/src/utils/serverTableParams";
import { internationalSupplier, supplier } from "./support/supplierHarness";

/** Clasificación de proveedores (EC-1173): esquema, cuerpos que se envían y listas. */

const GENERIC_RFC = "XEXX010101000";
const national = supplierEditValues(supplier({ es_maquilero: true, es_bordador: true }));
const foreign = supplierEditValues(internationalSupplier());

const errors = (values: SupplierFormValues) =>
  (SupplierFormSchema.safeParse(values).error?.issues ?? []).map((issue) => issue.path.join("."));

test.describe("esquema", () => {
  test("contacto, teléfono y correo pueden ir vacíos; un correo mal escrito no", () => {
    expect(errors({ ...national, email: "", telefono: "", contacto_principal: "" })).toEqual([]);
    expect(errors({ ...national, email: "  " })).toEqual([]);
    expect(errors({ ...national, email: "ventas@" })).toEqual(["email"]);
  });

  test("internacional exige país y al menos una casilla, cada error en su campo", () => {
    expect(errors(foreign)).toEqual([]);
    expect(errors({ ...foreign, pais: "  " })).toEqual(["pais"]);
    expect(errors({ ...foreign, internacional_telas: false })).toEqual(["es_internacional"]);
    // Junto con los errores de otros campos, no después de corregirlos.
    expect(errors({ ...foreign, nombre: "", internacional_telas: false, pais: "" }).sort()).toEqual([
      "es_internacional",
      "nombre",
      "pais",
    ]);
  });

  test("sin internacional no exige nada, aunque quede algo capturado", () => {
    expect(errors({ ...foreign, es_internacional: false, internacional_telas: false })).toEqual([]);
  });

  test("conserva `.shape`, de donde salen los campos que muestran errores del backend", () => {
    expect(Object.keys(SupplierFormSchema.shape)).toEqual(
      expect.arrayContaining([...SUPPLIER_TYPES, "pais", "tax_id", "email"]),
    );
  });
});

test.describe("lo que se envía", () => {
  test("editar solo el teléfono envía solo el teléfono", () => {
    expect(buildSupplierUpdatePayload(national, { ...national, telefono: " 55 " })).toEqual({ telefono: "55" });
    expect(buildSupplierUpdatePayload(foreign, { ...foreign, telefono: "55" })).toEqual({ telefono: "55" });
  });

  test("sin cambios, o solo con espacios de más, no hay nada que enviar", () => {
    expect(buildSupplierUpdatePayload(national, { ...national })).toEqual({});
    expect(buildSupplierUpdatePayload(national, { ...national, telefono: `${national.telefono} ` })).toEqual({});
  });

  test("vaciar contacto, teléfono y correo los envía como texto vacío", () => {
    expect(
      buildSupplierUpdatePayload(national, { ...national, email: "", telefono: " ", contacto_principal: "" }),
    ).toEqual({ email: "", telefono: "", contacto_principal: "" });
  });

  test("quitar internacional apaga lo encendido y vacía país y tax ID", () => {
    expect(buildSupplierUpdatePayload(foreign, { ...foreign, es_internacional: false })).toEqual({
      es_internacional: false,
      internacional_telas: false,
      pais: "",
      tax_id: "",
    });
  });

  test("marcar y desmarcar internacional sin haberlo sido no envía nada", () => {
    expect(
      buildSupplierUpdatePayload(national, { ...national, internacional_avios: true, pais: "China", tax_id: "X" }),
    ).toEqual({});
  });

  test("el alta de un nacional descarta lo internacional y nunca lleva null", () => {
    const body = toSupplierWriteFields({ ...foreign, es_internacional: false, es_maquilero: true });
    expect(body).toMatchObject({
      es_maquilero: true,
      internacional_telas: false,
      internacional_avios: false,
      internacional_prendas: false,
      pais: "",
      tax_id: "",
    });
    expect(Object.values(body)).not.toContain(null);
  });
});

test("el RFC genérico se propone solo si no hay otro y se quita al desmarcar", () => {
  expect(rfcOnInternationalChange("", true)).toBe(GENERIC_RFC);
  expect(rfcOnInternationalChange("  ", true)).toBe(GENERIC_RFC);
  expect(rfcOnInternationalChange("EKU9003173C9", true)).toBeNull();
  expect(rfcOnInternationalChange("EKU", true)).toBeNull();
  expect(rfcOnInternationalChange(GENERIC_RFC, false)).toBe("");
  expect(rfcOnInternationalChange("EKU9003173C9", false)).toBeNull();
});

test("países: sin México ni repetidos, búsqueda sin acentos y el valor ajeno a la lista se conserva", () => {
  expect(SUPPLIER_COUNTRIES).not.toContain("México");
  expect(new Set(SUPPLIER_COUNTRIES).size).toBe(SUPPLIER_COUNTRIES.length);
  // El orden alfabético en español.
  expect([...SUPPLIER_COUNTRIES].sort((a, b) => a.localeCompare(b, "es"))).toEqual([...SUPPLIER_COUNTRIES]);
  expect(SUPPLIER_COUNTRIES.filter((country) => matchesCountry(country, "peru"))).toEqual(["Perú"]);
  expect(countryOptions("R.P. CHINA")[0]).toBe("R.P. CHINA");
  expect(countryOptions("China")).toBe(SUPPLIER_COUNTRIES);
  expect(countryOptions("")).toBe(SUPPLIER_COUNTRIES);
});

test("la URL lee un solo tipo válido y descarta lo demás", () => {
  const read = (query: string) => {
    const params = new URLSearchParams(query);
    return readServerTableState(suppliersTable, (key) => params.get(key)).filters;
  };
  expect(read("clasificacion=es_bordador")).toEqual({ clasificacion: "es_bordador" });
  expect(read("clasificacion=es_otro")).toEqual({});
  expect(read("clasificacion=es_bordador,es_maquilero")).toEqual({});
  expect(supplierTypesText(supplier())).toBe("");
});
