import { expect, test } from "@playwright/test";
import {
  buildCustomerUpdatePayload,
  customerToFormValues,
  toCustomerWriteFields,
} from "@/src/features/customers/utils/customerWritePayload";
import {
  CUSTOMER_EDIT_READ,
  customerEditErrorMessage,
  customerEditReadState,
} from "@/src/features/customers/utils/customerEditRead";
import { detailLoadErrorMessage } from "@/src/utils/detailLoadError";
import { applyCustomerCsf } from "@/src/features/customers/utils/applyCustomerCsf";
import type { Customer } from "@/src/features/customers/interfaces/customer.interface";
import type { CustomerCsfDatos } from "@/src/features/customers/interfaces/customer-csf.interface";

// Datos ficticios: RFC genérico de prueba del SAT y domicilio inventado.
const SAVED: Customer = {
  id: "41",
  empresa: 1,
  razon_social: "EMPRESA DE PRUEBA",
  nombre: "CONTACTO",
  telefono: "3312345678",
  correo: "pagos@prueba.test",
  rfc: "EKU9003173C9",
  direccion_fiscal: "AV. SIEMPRE VIVA",
  colonia: "CENTRO",
  codigo_postal: "44100",
  ciudad: "GUADALAJARA",
  estado: "JALISCO",
  numero_exterior: "10",
  numero_interior: null,
  delegacion: "GUADALAJARA",
  curp: null,
  activo: true,
  sat_regimen_fiscal: 1,
  sat_uso_cfdi: 3,
  dias_credito: 30,
  limite_credito: "15000.00",
  facturama_verificado: true,
  facturama_faltantes: [],
};

const CATALOGS = { regimenes: new Set([1, 7]), usosCfdi: new Set([3, 4]) };
const initial = customerToFormValues(SAVED, CATALOGS);

const REQUIRED_TEXT = [
  "razon_social",
  "nombre",
  "direccion_fiscal",
  "colonia",
  "codigo_postal",
  "ciudad",
  "estado",
] as const;

test.describe("buildCustomerUpdatePayload", () => {
  test("sin cambios es un PATCH vacío", () => {
    expect(buildCustomerUpdatePayload(initial, initial, { includeCredit: true })).toEqual({});
  });

  test("solo viajan los campos que cambiaron, nunca la empresa", () => {
    const payload = buildCustomerUpdatePayload(
      { ...initial, telefono: "3398765432", numero_interior: " B ", sat_uso_cfdi: 4 },
      initial,
      { includeCredit: true },
    );
    expect(payload).toEqual({ telefono: "3398765432", numero_interior: "B", sat_uso_cfdi: 4 });
    expect(payload).not.toHaveProperty("empresa");
  });

  test("vaciar un campo opcional lo manda como null", () => {
    expect(buildCustomerUpdatePayload({ ...initial, numero_exterior: "" }, initial, { includeCredit: true })).toEqual({
      numero_exterior: null,
    });
  });

  test("espacios sobrantes en un extra fiscal no cuentan como cambio", () => {
    expect(buildCustomerUpdatePayload({ ...initial, delegacion: " GUADALAJARA " }, initial, { includeCredit: true })).toEqual({});
  });

  // Todos los textos obligatorios que el usuario captura sin normalizar (EC-1166).
  for (const field of REQUIRED_TEXT) {
    test(`${field}: un valor guardado con espacios no viaja al editar otro campo`, () => {
      const stored = { ...initial, [field]: ` ${initial[field]}  ` };
      expect(buildCustomerUpdatePayload({ ...stored, telefono: "3398765432" }, stored, { includeCredit: true })).toEqual({
        telefono: "3398765432",
      });
    });

    test(`${field}: agregar solo espacios no manda nada y un cambio real va recortado`, () => {
      expect(
        buildCustomerUpdatePayload({ ...initial, [field]: ` ${initial[field]} ` }, initial, { includeCredit: true }),
      ).toEqual({});
      expect(buildCustomerUpdatePayload({ ...initial, [field]: "  OTRO " }, initial, { includeCredit: true })).toEqual({
        [field]: "OTRO",
      });
    });
  }

  test("con el RFC va también el código postal, aunque no cambie", () => {
    expect(buildCustomerUpdatePayload({ ...initial, rfc: "XAXX010101000" }, initial, { includeCredit: true })).toEqual({
      rfc: "XAXX010101000",
      codigo_postal: "44100",
    });
  });

  test("el RFC solo con otra capitalización o espacios no cambia", () => {
    expect(buildCustomerUpdatePayload({ ...initial, rfc: " eku9003173c9" }, initial, { includeCredit: true })).toEqual({});
  });

  test("el CP solo, sin RFC, viaja solo", () => {
    expect(buildCustomerUpdatePayload({ ...initial, codigo_postal: "44200" }, initial, { includeCredit: true })).toEqual({
      codigo_postal: "44200",
    });
  });

  test("el crédito viaja solo si cambió, comparando el límite como número", () => {
    expect(
      buildCustomerUpdatePayload({ ...initial, limite_credito: "15000", dias_credito: "30" }, initial, { includeCredit: true }),
    ).toEqual({});
    expect(buildCustomerUpdatePayload({ ...initial, dias_credito: "45" }, initial, { includeCredit: true })).toEqual({
      dias_credito: 45,
    });
    expect(buildCustomerUpdatePayload({ ...initial, limite_credito: "20000.50" }, initial, { includeCredit: true })).toEqual({
      limite_credito: "20000.50",
    });
  });

  test("sin permiso de crédito nunca viaja el crédito", () => {
    expect(
      buildCustomerUpdatePayload({ ...initial, dias_credito: "45", limite_credito: "1" }, initial, { includeCredit: false }),
    ).toEqual({});
  });

  test("lo que llenó la constancia cuenta como cambio", () => {
    const datos: CustomerCsfDatos = {
      rfc: "EKU9003173C9",
      curp: null,
      razon_social: "EMPRESA DE PRUEBA",
      nombre: "EMPRESA DE PRUEBA",
      sat_regimen_fiscal: null,
      sat_regimen_fiscal_codigo: "",
      regimenes_fiscales: [],
      direccion_fiscal: "AV. SIEMPRE VIVA",
      numero_exterior: "200",
      numero_interior: null,
      colonia: "AMERICANA",
      codigo_postal: "44600",
      delegacion: "GUADALAJARA",
      ciudad: "GUADALAJARA",
      estado: "JALISCO",
      correo: "",
      pais: "MEX",
    };
    const result = applyCustomerCsf({ mode: "edit", current: initial, datos, catalogRegimenIds: CATALOGS.regimenes });
    if (result.kind !== "applied") throw new Error(`se esperaba applied, llegó ${result.kind}`);
    const payload = buildCustomerUpdatePayload(result.values, initial, { includeCredit: true });
    expect(payload).toMatchObject({ codigo_postal: "44600", numero_exterior: "200", colonia: "AMERICANA" });
    expect(payload).not.toHaveProperty("rfc");
    expect(payload).not.toHaveProperty("telefono");
  });
});

test.describe("customerToFormValues", () => {
  test("siembra con el cliente: nulos como texto vacío y crédito como texto", () => {
    expect(initial).toMatchObject({
      numero_interior: "",
      curp: "",
      delegacion: "GUADALAJARA",
      dias_credito: "30",
      limite_credito: "15000.00",
      sat_regimen_fiscal: 1,
      sat_uso_cfdi: 3,
    });
  });

  test("un id SAT que el catálogo no tiene queda sin selección", () => {
    expect(customerToFormValues({ ...SAVED, sat_regimen_fiscal: 99 }, CATALOGS).sat_regimen_fiscal).toBe(0);
  });
});

test.describe("toCustomerWriteFields (alta)", () => {
  test("vacíos opcionales como null o cadena vacía, crédito vacío como 0", () => {
    const fields = toCustomerWriteFields({
      ...initial,
      telefono: undefined,
      correo: undefined,
      numero_exterior: " ",
      dias_credito: "",
      limite_credito: "",
    });
    expect(fields).toMatchObject({ telefono: "", correo: "", numero_exterior: null, dias_credito: 0, limite_credito: "0" });
    expect(fields).not.toHaveProperty("empresa");
  });

  test("los textos obligatorios viajan sin espacios sobrantes", () => {
    const padded = { ...initial, rfc: ` ${initial.rfc} ` };
    for (const field of REQUIRED_TEXT) padded[field] = `  ${initial[field]} `;
    expect(toCustomerWriteFields(padded)).toEqual(toCustomerWriteFields(initial));
    expect(toCustomerWriteFields(padded)).toMatchObject({ colonia: "CENTRO", rfc: "EKU9003173C9" });
  });
});

test.describe("customerEditReadState", () => {
  const base = {
    isValidId: true,
    hasData: true,
    isPlaceholderData: false,
    isFetchedAfterMount: true,
    isInitialError: false,
    isNotFound: false,
    dataUpdatedAt: 2,
    errorUpdatedAt: 0,
  };

  test("lista con la lectura de esta apertura", () => {
    expect(customerEditReadState(base)).toBe("ready");
  });

  test("la fila del listado (placeholder) nunca siembra la edición", () => {
    expect(customerEditReadState({ ...base, isPlaceholderData: true })).toBe("loading");
    expect(customerEditReadState({ ...base, isPlaceholderData: true, isFetchedAfterMount: false })).toBe("loading");
  });

  test("un detalle en caché espera la relectura de esta apertura", () => {
    expect(customerEditReadState({ ...base, isFetchedAfterMount: false })).toBe("loading");
  });

  test("si la relectura falla no se siembra con la caché", () => {
    expect(customerEditReadState({ ...base, errorUpdatedAt: 3 })).toBe("failed");
    expect(customerEditReadState({ ...base, hasData: false, isInitialError: true })).toBe("failed");
  });

  test("404/403 es no disponible", () => {
    expect(customerEditReadState({ ...base, hasData: false, isNotFound: true })).toBe("not-found");
  });

  test("un id inválido es no disponible, no una carga sin fin", () => {
    expect(
      customerEditReadState({ ...base, isValidId: false, hasData: false, isFetchedAfterMount: false, dataUpdatedAt: 0 }),
    ).toBe("not-found");
  });
});

test.describe("lectura de la edición", () => {
  test("relee al abrir y sin toast de relectura fallida", () => {
    expect(CUSTOMER_EDIT_READ).toEqual({ refetchOnMount: "always", silent: true });
  });

  test("relectura fallida con detalle en caché (error null): invita a reintentar", () => {
    expect(customerEditErrorMessage(null, 41)).toBe("No se pudo cargar el cliente #41. Intenta de nuevo.");
  });

  test("con el error de la carga inicial, el texto estándar de detalle", () => {
    const error = new Error("boom");
    expect(customerEditErrorMessage(error, 41)).toBe(
      detailLoadErrorMessage(error, { subject: "el cliente", id: 41, forbiddenFallback: "No tienes acceso a este cliente." }),
    );
  });
});
