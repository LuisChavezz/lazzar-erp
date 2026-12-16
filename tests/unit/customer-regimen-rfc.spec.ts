import { expect, test } from "@playwright/test";
import {
  regimenRfcMismatchMessage,
  regimenRfcMismatchReason,
  regimenRfcValidationError,
  rfcPersonType,
} from "@/src/features/customers/utils/regimenAppliesToRfc";
import type { RegimenFiscal } from "@/src/features/sat/interfaces/sat-info.interface";

// RFC de prueba del SAT: moral (12) y física (13); no son de personas reales.
const RFC_MORAL = "EKU9003173C9";
const RFC_FISICA = "XIQB891116QE4";

const regimen = (
  id: number,
  codigo: string,
  aplica_fisica: boolean,
  aplica_moral: boolean,
): RegimenFiscal => ({ id_sat_regimen_fiscal: id, codigo, descripcion: codigo, aplica_fisica, aplica_moral });

const R601 = regimen(1, "601", false, true); // solo moral
const R612 = regimen(2, "612", true, false); // solo física
const R626 = regimen(3, "626", true, true); // ambas
const SIN_BANDERAS = regimen(4, "999", false, false);
const REGIMENES = [R601, R612, R626, SIN_BANDERAS];

test.describe("rfcPersonType", () => {
  test("12 es moral, 13 es física, sin espacios a los lados", () => {
    expect(rfcPersonType(RFC_MORAL)).toBe("moral");
    expect(rfcPersonType(RFC_FISICA)).toBe("fisica");
    expect(rfcPersonType(`  ${RFC_MORAL} `)).toBe("moral");
  });

  test("otro largo, vacío o nulo no dice nada", () => {
    for (const rfc of ["", "EKU9003", "EKU9003173C9XX", null, undefined]) {
      expect(rfcPersonType(rfc)).toBeNull();
    }
  });

  test("los RFC genéricos tienen 13 y cuentan como física", () => {
    expect(rfcPersonType("XAXX010101000")).toBe("fisica");
    expect(rfcPersonType("XEXX010101000")).toBe("fisica");
  });
});

test.describe("regimenRfcMismatchReason", () => {
  test("régimen solo moral con RFC físico, y al revés", () => {
    expect(regimenRfcMismatchReason(R601, RFC_FISICA)).toBe("solo personas morales");
    expect(regimenRfcMismatchReason(R612, RFC_MORAL)).toBe("solo personas físicas");
  });

  test("aplica con su tipo de persona", () => {
    expect(regimenRfcMismatchReason(R601, RFC_MORAL)).toBeNull();
    expect(regimenRfcMismatchReason(R612, RFC_FISICA)).toBeNull();
  });

  test("con las dos banderas o con ninguna aplica a todos", () => {
    for (const rfc of [RFC_MORAL, RFC_FISICA]) {
      expect(regimenRfcMismatchReason(R626, rfc)).toBeNull();
      expect(regimenRfcMismatchReason(SIN_BANDERAS, rfc)).toBeNull();
    }
  });

  test("un RFC de otro largo no deshabilita nada", () => {
    for (const rfc of ["", "EKU9003", "EKU9003173C9XX"]) {
      expect(regimenRfcMismatchReason(R601, rfc)).toBeNull();
      expect(regimenRfcMismatchReason(R612, rfc)).toBeNull();
    }
  });

  test("RFC genérico: el régimen solo moral no aplica", () => {
    expect(regimenRfcMismatchReason(R601, "XAXX010101000")).toBe("solo personas morales");
    expect(regimenRfcMismatchReason(regimen(5, "616", true, false), "XEXX010101000")).toBeNull();
  });
});

test.describe("regimenRfcMismatchMessage", () => {
  test("dice el régimen, a quién aplica y el tipo y largo del RFC, como el backend", () => {
    expect(regimenRfcMismatchMessage(R601, RFC_FISICA)).toBe(
      "El régimen 601 solo aplica a personas morales; el RFC es de persona física (13 caracteres).",
    );
    expect(regimenRfcMismatchMessage(R612, RFC_MORAL)).toBe(
      "El régimen 612 solo aplica a personas físicas; el RFC es de persona moral (12 caracteres).",
    );
    expect(regimenRfcMismatchMessage(R626, RFC_MORAL)).toBeNull();
  });
});

test.describe("regimenRfcValidationError", () => {
  test("alta: siempre revisa", () => {
    expect(
      regimenRfcValidationError({
        values: { rfc: RFC_FISICA, sat_regimen_fiscal: R601.id_sat_regimen_fiscal },
        opened: null,
        regimenes: REGIMENES,
      }),
    ).toMatch(/^El régimen 601 solo aplica a personas morales/);
    expect(
      regimenRfcValidationError({
        values: { rfc: RFC_MORAL, sat_regimen_fiscal: R601.id_sat_regimen_fiscal },
        opened: null,
        regimenes: REGIMENES,
      }),
    ).toBeNull();
  });

  test("edición sin cambiar RFC ni régimen: una combinación vieja inválida no bloquea", () => {
    const opened = { rfc: RFC_FISICA, sat_regimen_fiscal: R601.id_sat_regimen_fiscal };
    expect(
      regimenRfcValidationError({ values: { ...opened, rfc: ` ${RFC_FISICA.toLowerCase()} ` }, opened, regimenes: REGIMENES }),
    ).toBeNull();
  });

  test("edición que cambia el RFC: revisa contra el régimen que se queda", () => {
    const opened = { rfc: RFC_MORAL, sat_regimen_fiscal: R601.id_sat_regimen_fiscal };
    expect(
      regimenRfcValidationError({
        values: { rfc: RFC_FISICA, sat_regimen_fiscal: R601.id_sat_regimen_fiscal },
        opened,
        regimenes: REGIMENES,
      }),
    ).toMatch(/^El régimen 601/);
  });

  test("edición que cambia el régimen: revisa contra el RFC que se queda", () => {
    const opened = { rfc: RFC_MORAL, sat_regimen_fiscal: R601.id_sat_regimen_fiscal };
    expect(
      regimenRfcValidationError({
        values: { rfc: RFC_MORAL, sat_regimen_fiscal: R612.id_sat_regimen_fiscal },
        opened,
        regimenes: REGIMENES,
      }),
    ).toMatch(/^El régimen 612 solo aplica a personas físicas/);
    expect(
      regimenRfcValidationError({
        values: { rfc: RFC_MORAL, sat_regimen_fiscal: R626.id_sat_regimen_fiscal },
        opened,
        regimenes: REGIMENES,
      }),
    ).toBeNull();
  });

  test("sin régimen elegido o fuera del catálogo no hay error de este tipo", () => {
    for (const id of [0, 999]) {
      expect(
        regimenRfcValidationError({ values: { rfc: RFC_FISICA, sat_regimen_fiscal: id }, opened: null, regimenes: REGIMENES }),
      ).toBeNull();
    }
  });
});
