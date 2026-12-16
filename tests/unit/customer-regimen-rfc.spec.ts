import { expect, test } from "@playwright/test";
import {
  isRegimenOptionDisabled,
  REGIMEN_RFC_BLOCKING_HINT,
  REGIMEN_RFC_SAVED_HINT,
  regimenRfcFormState,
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

test.describe("regimenRfcFormState (EC-1119, revisión)", () => {
  // Cliente con una combinación vieja inválida: RFC de física y régimen solo moral.
  const LEGACY = { rfc: RFC_FISICA, sat_regimen_fiscal: R601.id_sat_regimen_fiscal };

  test("edición sin cambios: no bloquea y el aviso no pide cambiar el régimen", () => {
    const state = regimenRfcFormState({ isEditing: true, values: LEGACY, editValues: LEGACY, regimenes: REGIMENES });
    expect(state.error).toBeNull();
    expect(state.notice).toBe(
      `El régimen 601 solo aplica a personas morales; el RFC es de persona física (13 caracteres). ${REGIMEN_RFC_SAVED_HINT}`,
    );
    expect(state.notice).not.toContain(REGIMEN_RFC_BLOCKING_HINT);
  });

  test("la edición usa la base de apertura: si se perdiera (alta), la misma combinación bloquearía", () => {
    // Falla si la validación de la edición deja de recibir `editValues` como base.
    const asCreate = regimenRfcFormState({ isEditing: false, values: LEGACY, editValues: LEGACY, regimenes: REGIMENES });
    expect(asCreate.error).toMatch(/^El régimen 601/);
    expect(asCreate.notice).toContain(REGIMEN_RFC_BLOCKING_HINT);
    const asEdit = regimenRfcFormState({ isEditing: true, values: LEGACY, editValues: LEGACY, regimenes: REGIMENES });
    expect(asEdit.error).toBeNull();
  });

  test("con el RFC cambiado, el aviso pide otro régimen y bloquea", () => {
    const opened = { rfc: RFC_MORAL, sat_regimen_fiscal: R601.id_sat_regimen_fiscal };
    const state = regimenRfcFormState({ isEditing: true, values: LEGACY, editValues: opened, regimenes: REGIMENES });
    expect(state.error).not.toBeNull();
    expect(state.notice).toContain(REGIMEN_RFC_BLOCKING_HINT);
    expect(state.notice).not.toContain(REGIMEN_RFC_SAVED_HINT);
  });

  test("tras elegir otro régimen se puede volver al guardado mientras el RFC no cambie", () => {
    const values = { rfc: RFC_FISICA, sat_regimen_fiscal: R612.id_sat_regimen_fiscal };
    const state = regimenRfcFormState({ isEditing: true, values, editValues: LEGACY, regimenes: REGIMENES });
    expect(state.savedRegimenId).toBe(R601.id_sat_regimen_fiscal);
    expect(
      isRegimenOptionDisabled(R601, { rfc: values.rfc, selectedId: values.sat_regimen_fiscal, savedRegimenId: state.savedRegimenId }),
    ).toBe(false);
    // Volver a él deja la combinación como se abrió: no bloquea.
    expect(regimenRfcFormState({ isEditing: true, values: LEGACY, editValues: LEGACY, regimenes: REGIMENES }).error).toBeNull();
  });

  test("con el RFC cambiado, el guardado ya no se ofrece y en el alta no hay guardado", () => {
    const changedRfc = { rfc: ` ${RFC_FISICA.slice(0, 12)}X `, sat_regimen_fiscal: R612.id_sat_regimen_fiscal };
    expect(
      regimenRfcFormState({ isEditing: true, values: changedRfc, editValues: LEGACY, regimenes: REGIMENES }).savedRegimenId,
    ).toBeNull();
    expect(
      regimenRfcFormState({ isEditing: false, values: LEGACY, editValues: LEGACY, regimenes: REGIMENES }).savedRegimenId,
    ).toBeNull();
    // El mismo RFC con otro formato (minúsculas, espacios) cuenta como sin cambio.
    const sameRfc = { rfc: ` ${RFC_FISICA.toLowerCase()} `, sat_regimen_fiscal: R612.id_sat_regimen_fiscal };
    expect(
      regimenRfcFormState({ isEditing: true, values: sameRfc, editValues: LEGACY, regimenes: REGIMENES }).savedRegimenId,
    ).toBe(R601.id_sat_regimen_fiscal);
  });

  test("isRegimenOptionDisabled: la que no aplica se deshabilita salvo la elegida o la guardada", () => {
    const base = { rfc: RFC_FISICA, selectedId: R612.id_sat_regimen_fiscal, savedRegimenId: null };
    expect(isRegimenOptionDisabled(R601, base)).toBe(true);
    expect(isRegimenOptionDisabled(R601, { ...base, selectedId: R601.id_sat_regimen_fiscal })).toBe(false);
    expect(isRegimenOptionDisabled(R626, base)).toBe(false);
  });
});
