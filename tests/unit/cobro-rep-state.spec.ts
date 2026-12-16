import { expect, test } from "@playwright/test";
import {
  COBRO_REP_STATE_CONFIG,
  getCobroRepState,
  getCobroRepStateLabel,
  type CobroRepState,
} from "@/src/features/collections/utils/cobroRepState";
import type { Cobro } from "@/src/features/collections/interfaces/collection.interface";
import { cobroRow } from "./support/cobroFixture";

/**
 * EC-1005: los estados del REP de un cobro y su precedencia. EC-1108: "No aplica"
 * (facturas no PPD) solo sustituye a "Sin REP"; un REP real gana.
 */

const CASES: { name: string; values: Partial<Cobro>; state: CobroRepState; label: string }[] = [
  {
    name: "con UUID y la cancelación solicitada",
    values: { rep_uuid: "UUID", rep_cancelacion_solicitada: true },
    state: "cancelacion_solicitada",
    label: "Cancelación solicitada",
  },
  { name: "con UUID", values: { rep_uuid: "UUID" }, state: "timbrado", label: "Timbrado" },
  {
    name: "vuelto a timbrar: gana el vigente",
    values: { rep_uuid: "NUEVO", rep_cancelado_uuid: "VIEJO" },
    state: "timbrado",
    label: "Timbrado",
  },
  {
    name: "con UUID, `rep_pendiente` no cuenta",
    values: { rep_uuid: "UUID", rep_pendiente: true },
    state: "timbrado",
    label: "Timbrado",
  },
  {
    name: "timbrado sin confirmar",
    values: { rep_pendiente: true },
    state: "timbrado_pendiente",
    label: "Timbrado pendiente",
  },
  {
    name: "sin confirmar tras cancelar otro",
    values: { rep_pendiente: true, rep_cancelado_uuid: "VIEJO" },
    state: "timbrado_pendiente",
    label: "Timbrado pendiente",
  },
  {
    name: "cancelado ante el SAT",
    values: { rep_cancelado_uuid: "VIEJO", rep_fecha_cancelacion: "2026-11-01T10:00:00-06:00" },
    state: "cancelado_sat",
    label: "Cancelado ante el SAT",
  },
  {
    name: "de facturas no PPD, con UUID: gana el REP",
    values: { rep_uuid: "UUID", facturas_ppd: false },
    state: "timbrado",
    label: "Timbrado",
  },
  {
    name: "de facturas no PPD, sin confirmar: gana el REP",
    values: { rep_pendiente: true, facturas_ppd: false },
    state: "timbrado_pendiente",
    label: "Timbrado pendiente",
  },
  {
    name: "de facturas no PPD, cancelado ante el SAT: gana el REP",
    values: { rep_cancelado_uuid: "VIEJO", facturas_ppd: false },
    state: "cancelado_sat",
    label: "Cancelado ante el SAT",
  },
  {
    name: "de facturas no PPD y sin REP",
    values: { facturas_ppd: false },
    state: "no_aplica",
    label: "No aplica",
  },
  {
    name: "sin líneas (el backend manda `facturas_ppd: false`)",
    values: { facturas_ppd: false, cobro_detalles: [] },
    state: "sin_rep",
    label: "Sin REP",
  },
  {
    name: "sin líneas y con UUID: gana el REP",
    values: { facturas_ppd: false, cobro_detalles: [], rep_uuid: "UUID" },
    state: "timbrado",
    label: "Timbrado",
  },
  {
    name: "sin líneas y cancelado ante el SAT: gana el REP",
    values: { facturas_ppd: false, cobro_detalles: [], rep_cancelado_uuid: "VIEJO" },
    state: "cancelado_sat",
    label: "Cancelado ante el SAT",
  },
  { name: "nunca timbrado", values: {}, state: "sin_rep", label: "Sin REP" },
  {
    name: "sin `facturas_ppd` (una forma que no lo trae)",
    values: { facturas_ppd: undefined },
    state: "sin_rep",
    label: "Sin REP",
  },
  {
    name: "una solicitud sin UUID no cuenta",
    values: { rep_cancelacion_solicitada: true },
    state: "sin_rep",
    label: "Sin REP",
  },
];

for (const { name, values, state, label } of CASES) {
  test(`${name} → ${label}, aunque haya un intento de cancelación en curso`, () => {
    for (const desde of [null, "2026-12-01T10:00:00-06:00"]) {
      const cobro = cobroRow({ ...values, rep_cancelacion_en_curso_desde: desde });
      expect(getCobroRepState(cobro)).toBe(state);
      expect(getCobroRepStateLabel(cobro)).toBe(label);
    }
  });
}

test("«No aplica» no es un aviso ni repite el tono de otro estado", () => {
  const { cls, dot } = COBRO_REP_STATE_CONFIG.no_aplica;
  expect(`${cls} ${dot}`).toContain("purple");
  expect(`${cls} ${dot}`).not.toMatch(/amber|red|rose|orange|yellow|sky|blue|indigo|cyan/);
  for (const [state, entry] of Object.entries(COBRO_REP_STATE_CONFIG)) {
    if (state !== "no_aplica") expect(`${entry.cls} ${entry.dot}`, state).not.toContain("purple");
  }
});

test("«Sin REP» va en gris, no como aviso", () => {
  const { cls, dot } = COBRO_REP_STATE_CONFIG.sin_rep;
  expect(`${cls} ${dot}`).toContain("slate");
  expect(`${cls} ${dot}`).not.toMatch(/amber|red|rose|orange|yellow/);
});
