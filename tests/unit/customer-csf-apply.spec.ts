import { expect, test } from "@playwright/test";
import { applyCustomerCsf, csfRegimenHintMessage } from "@/src/features/customers/utils/applyCustomerCsf";
import { customerFiscalExtrasPayload } from "@/src/features/customers/utils/customerFiscalExtras";
import { validateCustomerCsfFile } from "@/src/features/customers/constants/customerCsf";
import type { CustomerFormValues } from "@/src/features/customers/schemas/customer.schema";
import type {
  CsfRegimenFiscal,
  CustomerCsfDatos,
} from "@/src/features/customers/interfaces/customer-csf.interface";

// Datos ficticios: RFC genéricos de prueba del SAT y domicilio inventado.
const EMPTY: CustomerFormValues = {
  razon_social: "",
  nombre: "",
  telefono: "",
  correo: "",
  rfc: "",
  direccion_fiscal: "",
  colonia: "",
  codigo_postal: "",
  ciudad: "",
  estado: "",
  numero_exterior: "",
  numero_interior: "",
  delegacion: "",
  curp: "",
  sat_regimen_fiscal: 0,
  sat_uso_cfdi: 0,
  dias_credito: "",
  limite_credito: "",
};

const R601: CsfRegimenFiscal = {
  id: 1,
  codigo: "601",
  descripcion: "General de Ley Personas Morales",
  fecha_inicio: "2020-01-01",
};
const R612: CsfRegimenFiscal = {
  id: 7,
  codigo: "612",
  descripcion: "Personas Físicas con Actividades Empresariales y Profesionales",
  fecha_inicio: "2021-03-01",
};
const UNKNOWN: CsfRegimenFiscal = {
  id: null,
  codigo: null,
  descripcion: "Régimen que no está en el catálogo",
  fecha_inicio: "2022-05-01",
};
const CATALOG = new Set([1, 7]);

const datos = (overrides: Partial<CustomerCsfDatos> = {}): CustomerCsfDatos => ({
  rfc: "AAA010101AAA",
  curp: null,
  razon_social: "Empresa Ficticia",
  nombre: "Empresa Ficticia",
  sat_regimen_fiscal: 1,
  sat_regimen_fiscal_codigo: "601",
  regimenes_fiscales: [R601],
  direccion_fiscal: "Calle Uno",
  numero_exterior: "10",
  numero_interior: null,
  colonia: "Centro",
  codigo_postal: "06000",
  delegacion: "Cuauhtémoc",
  ciudad: "Ciudad de México",
  estado: "Ciudad de México",
  correo: "contacto@ejemplo.test",
  pais: "MEX",
  ...overrides,
});

const applied = (result: ReturnType<typeof applyCustomerCsf>) => {
  if (result.kind !== "applied") throw new Error(`esperaba "applied", llegó "${result.kind}"`);
  return result;
};

test.describe("applyCustomerCsf: campos", () => {
  test("el alta llena RFC, fiscales, nombre y correo, en mayúsculas salvo el correo", () => {
    const r = applied(applyCustomerCsf({ mode: "create", current: EMPTY, datos: datos(), catalogRegimenIds: CATALOG }));
    expect(r.values).toMatchObject({
      rfc: "AAA010101AAA",
      razon_social: "EMPRESA FICTICIA",
      nombre: "EMPRESA FICTICIA",
      correo: "contacto@ejemplo.test",
      direccion_fiscal: "CALLE UNO",
      numero_exterior: "10",
      colonia: "CENTRO",
      codigo_postal: "06000",
      delegacion: "CUAUHTÉMOC",
      ciudad: "CIUDAD DE MÉXICO",
      estado: "CIUDAD DE MÉXICO",
      sat_regimen_fiscal: 1,
    });
    expect(r.changedFields).toEqual([
      "razon_social",
      "nombre",
      "correo",
      "rfc",
      "sat_regimen_fiscal",
      "direccion_fiscal",
      "numero_exterior",
      "colonia",
      "codigo_postal",
      "delegacion",
      "ciudad",
      "estado",
    ]);
  });

  test("sobrescribe los fiscales que la constancia trae", () => {
    const current = { ...EMPTY, colonia: "VIEJA", codigo_postal: "01000", curp: "XXXX" };
    const r = applied(
      applyCustomerCsf({
        mode: "create",
        current,
        datos: datos({ curp: "AAAA000101HDFAAA09" }),
        catalogRegimenIds: CATALOG,
      }),
    );
    expect(r.values.colonia).toBe("CENTRO");
    expect(r.values.codigo_postal).toBe("06000");
    expect(r.values.curp).toBe("AAAA000101HDFAAA09");
  });

  test("un valor vacío, null o ausente nunca borra lo que hay", () => {
    const current = {
      ...EMPTY,
      razon_social: "GUARDADA",
      curp: "AAAA000101HDFAAA09",
      numero_interior: "4",
      delegacion: "BENITO JUÁREZ",
      colonia: "NÁPOLES",
      direccion_fiscal: "AV. DOS",
    };
    const r = applied(
      applyCustomerCsf({
        mode: "create",
        current,
        datos: datos({
          razon_social: "  ",
          curp: null,
          numero_interior: null,
          delegacion: null,
          colonia: "",
          direccion_fiscal: undefined as unknown as string,
        }),
        catalogRegimenIds: CATALOG,
      }),
    );
    expect(r.values).toMatchObject({
      razon_social: "GUARDADA",
      curp: "AAAA000101HDFAAA09",
      numero_interior: "4",
      delegacion: "BENITO JUÁREZ",
      colonia: "NÁPOLES",
      direccion_fiscal: "AV. DOS",
    });
    for (const field of ["razon_social", "curp", "numero_interior", "delegacion", "colonia", "direccion_fiscal"]) {
      expect(r.changedFields).not.toContain(field);
    }
  });

  test("un campo que ya tiene el mismo valor no se reporta como cambiado", () => {
    const current = { ...EMPTY, colonia: "CENTRO", estado: "CIUDAD DE MÉXICO" };
    const r = applied(applyCustomerCsf({ mode: "create", current, datos: datos(), catalogRegimenIds: CATALOG }));
    expect(r.changedFields).not.toContain("colonia");
    expect(r.changedFields).not.toContain("estado");
  });

  test("nunca toca teléfono, uso de CFDI ni crédito", () => {
    const current = { ...EMPTY, telefono: "5512345678", sat_uso_cfdi: 3, dias_credito: "30", limite_credito: "1000" };
    const r = applied(applyCustomerCsf({ mode: "create", current, datos: datos(), catalogRegimenIds: CATALOG }));
    expect(r.values).toMatchObject({ telefono: "5512345678", sat_uso_cfdi: 3, dias_credito: "30", limite_credito: "1000" });
  });

  test("en el alta, nombre y correo solo se llenan si están vacíos", () => {
    const current = { ...EMPTY, nombre: "JUAN CONTACTO", correo: "ventas@ejemplo.test" };
    const r = applied(applyCustomerCsf({ mode: "create", current, datos: datos(), catalogRegimenIds: CATALOG }));
    expect(r.values.nombre).toBe("JUAN CONTACTO");
    expect(r.values.correo).toBe("ventas@ejemplo.test");
    expect(r.changedFields).not.toContain("nombre");
    expect(r.changedFields).not.toContain("correo");
  });

  test("en la edición no toca RFC, nombre ni correo aunque estén vacíos", () => {
    const current = { ...EMPTY, rfc: "AAA010101AAA", nombre: "", correo: "" };
    const r = applied(
      applyCustomerCsf({ mode: "edit", current, datos: datos(), catalogRegimenIds: CATALOG }),
    );
    expect(r.values.nombre).toBe("");
    expect(r.values.correo).toBe("");
    expect(r.changedFields).not.toContain("rfc");
    expect(r.values.razon_social).toBe("EMPRESA FICTICIA");
  });
});

test.describe("applyCustomerCsf: RFC en la edición", () => {
  test("otro RFC se rechaza sin prellenar", () => {
    const current = { ...EMPTY, rfc: "BBB010101BBB" };
    const r = applyCustomerCsf({ mode: "edit", current, datos: datos(), catalogRegimenIds: CATALOG });
    expect(r).toEqual({ kind: "rfc-mismatch", csfRfc: "AAA010101AAA", formRfc: "BBB010101BBB" });
  });

  test("el usuario cambió el RFC en el formulario: la constancia del RFC anterior se rechaza", () => {
    // Cliente guardado con AAA…; el formulario ya dice BBB… y se carga la constancia de AAA….
    const current = { ...EMPTY, rfc: "BBB010101BBB", colonia: "SIN TOCAR" };
    const r = applyCustomerCsf({ mode: "edit", current, datos: datos({ rfc: "AAA010101AAA" }), catalogRegimenIds: CATALOG });
    expect(r).toEqual({ kind: "rfc-mismatch", csfRfc: "AAA010101AAA", formRfc: "BBB010101BBB" });
  });

  test("el RFC del formulario coincide (sin espacios ni minúsculas): se acepta sin tocar el RFC", () => {
    const r = applied(
      applyCustomerCsf({
        mode: "edit",
        current: { ...EMPTY, rfc: " aaa010101aaa" },
        datos: datos({ rfc: "AAA010101AAA " }),
        catalogRegimenIds: CATALOG,
      }),
    );
    expect(r.values.rfc).toBe(" aaa010101aaa");
    expect(r.changedFields).not.toContain("rfc");
    expect(r.values.razon_social).toBe("EMPRESA FICTICIA");
  });

  test("cliente sin RFC: se acepta y el RFC se toma de la constancia", () => {
    const r = applied(
      applyCustomerCsf({ mode: "edit", current: { ...EMPTY, rfc: "  " }, datos: datos(), catalogRegimenIds: CATALOG }),
    );
    expect(r.values.rfc).toBe("AAA010101AAA");
    expect(r.changedFields).toContain("rfc");
    expect(r.values.colonia).toBe("CENTRO");
    // Nombre y correo siguen siendo solo del alta.
    expect(r.changedFields).not.toContain("nombre");
    expect(r.changedFields).not.toContain("correo");
  });
});

test.describe("applyCustomerCsf: régimen", () => {
  test("uno vigente y del catálogo: se preselecciona", () => {
    const r = applied(applyCustomerCsf({ mode: "create", current: EMPTY, datos: datos(), catalogRegimenIds: CATALOG }));
    expect(r.regimen).toEqual({ kind: "preselected", regimen: R601 });
    expect(r.values.sat_regimen_fiscal).toBe(1);
    expect(r.changedFields).toContain("sat_regimen_fiscal");
  });

  test("varios: elige el usuario, el de fuera del catálogo va deshabilitado y el valor actual no cambia", () => {
    const current = { ...EMPTY, sat_regimen_fiscal: 7 };
    const r = applied(
      applyCustomerCsf({
        mode: "create",
        current,
        datos: datos({ sat_regimen_fiscal: null, sat_regimen_fiscal_codigo: "", regimenes_fiscales: [R601, R612, UNKNOWN] }),
        catalogRegimenIds: CATALOG,
      }),
    );
    expect(r.regimen).toEqual({
      kind: "choose",
      options: [
        { regimen: R601, selectable: true },
        { regimen: R612, selectable: true },
        { regimen: UNKNOWN, selectable: false },
      ],
    });
    expect(r.values.sat_regimen_fiscal).toBe(7);
    expect(r.changedFields).not.toContain("sat_regimen_fiscal");
  });

  test("solo regímenes fuera del catálogo: captura manual, sin tocar el actual", () => {
    const current = { ...EMPTY, sat_regimen_fiscal: 7 };
    const r = applied(
      applyCustomerCsf({
        mode: "create",
        current,
        datos: datos({ sat_regimen_fiscal: null, sat_regimen_fiscal_codigo: "", regimenes_fiscales: [UNKNOWN] }),
        catalogRegimenIds: CATALOG,
      }),
    );
    expect(r.regimen).toEqual({ kind: "manual", options: [{ regimen: UNKNOWN, selectable: false }] });
    expect(r.values.sat_regimen_fiscal).toBe(7);
  });

  test("sin regímenes vigentes: captura manual y nunca se manda null sobre el guardado", () => {
    const current = { ...EMPTY, rfc: "AAA010101AAA", sat_regimen_fiscal: 7 };
    const r = applied(
      applyCustomerCsf({
        mode: "edit",
        current,
        datos: datos({ sat_regimen_fiscal: null, sat_regimen_fiscal_codigo: "", regimenes_fiscales: [] }),
        catalogRegimenIds: CATALOG,
      }),
    );
    expect(r.regimen).toEqual({ kind: "manual", options: [] });
    expect(r.values.sat_regimen_fiscal).toBe(7);
  });

  test("un id que el catálogo cargado no tiene cuenta como fuera del catálogo", () => {
    const r = applied(
      applyCustomerCsf({ mode: "create", current: EMPTY, datos: datos(), catalogRegimenIds: new Set([7]) }),
    );
    expect(r.regimen.kind).toBe("manual");
    expect(r.values.sat_regimen_fiscal).toBe(0);
  });

  test("el mismo régimen ya seleccionado no se reporta como cambio", () => {
    const current = { ...EMPTY, sat_regimen_fiscal: 1 };
    const r = applied(applyCustomerCsf({ mode: "create", current, datos: datos(), catalogRegimenIds: CATALOG }));
    expect(r.regimen.kind).toBe("preselected");
    expect(r.changedFields).not.toContain("sat_regimen_fiscal");
  });
});

test.describe("csfRegimenHintMessage", () => {
  test("sin régimen seleccionado pide elegirlo", () => {
    expect(csfRegimenHintMessage({ kind: "manual", options: [] }, 0)).toBe(
      "La constancia no trae un régimen vigente: elígelo en la lista.",
    );
    expect(csfRegimenHintMessage({ kind: "manual", options: [{ regimen: UNKNOWN, selectable: false }] }, 0)).toBe(
      "Ningún régimen vigente de la constancia está en el catálogo del ERP: elígelo en la lista.",
    );
  });

  test("con un régimen ya seleccionado dice que se conservó", () => {
    expect(csfRegimenHintMessage({ kind: "manual", options: [] }, 7)).toBe(
      "La constancia no trae un régimen vigente: se conservó el régimen actual; puedes cambiarlo en la lista.",
    );
    expect(csfRegimenHintMessage({ kind: "manual", options: [{ regimen: UNKNOWN, selectable: false }] }, 7)).toMatch(
      /se conservó el régimen actual/,
    );
  });

  test("varios regímenes piden elegir uno; preseleccionado o sin constancia, sin aviso", () => {
    const choose = { kind: "choose" as const, options: [{ regimen: R601, selectable: true }, { regimen: R612, selectable: true }] };
    expect(csfRegimenHintMessage(choose, 7)).toBe("La constancia trae 2 regímenes vigentes: elige uno.");
    expect(csfRegimenHintMessage({ kind: "preselected", regimen: R601 }, 1)).toBeNull();
    expect(csfRegimenHintMessage(null, 0)).toBeNull();
  });
});

test.describe("customerFiscalExtrasPayload", () => {
  const values = { numero_exterior: " 10 ", numero_interior: "", delegacion: "CENTRO", curp: "" };

  test("el alta manda el texto o null", () => {
    expect(customerFiscalExtrasPayload(values)).toEqual({
      numero_exterior: "10",
      numero_interior: null,
      delegacion: "CENTRO",
      curp: null,
    });
  });

  test("la edición omite lo que la lectura no traía y quedó vacío", () => {
    expect(customerFiscalExtrasPayload(values, { numero_exterior: "9", delegacion: null })).toEqual({
      numero_exterior: "10",
      delegacion: "CENTRO",
    });
  });

  test("la edición sí borra lo que el usuario vació", () => {
    expect(customerFiscalExtrasPayload(values, { numero_interior: "4", curp: "AAAA000101HDFAAA09" })).toMatchObject({
      numero_interior: null,
      curp: null,
    });
  });
});

test.describe("validateCustomerCsfFile", () => {
  test("rechaza más de 4 MB y deja pasar el resto (el backend decide si es PDF)", () => {
    expect(validateCustomerCsfFile({ size: 4 * 1024 * 1024 + 1 })).toMatch(/4 MB/);
    expect(validateCustomerCsfFile({ size: 120_000 })).toBeNull();
  });
});
