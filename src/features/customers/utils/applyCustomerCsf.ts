import type { CustomerFormValues } from "../schemas/customer.schema";
import type { CsfRegimenFiscal, CustomerCsfDatos } from "../interfaces/customer-csf.interface";

/**
 * Cómo se vuelca una Constancia de Situación Fiscal sobre el formulario del
 * cliente (EC-1113). Puro: el componente solo pinta el resultado.
 *
 * - Sobrescribe SOLO campos fiscales, y solo con lo que la constancia trae: un
 *   valor vacío, `null` o ausente nunca borra lo que ya hay.
 * - Nunca toca teléfono ni uso de CFDI. `nombre` y `correo` solo se llenan en
 *   el alta y solo si siguen vacíos.
 * - En la edición el RFC de referencia es el que el formulario tiene AHORA:
 *   una constancia de otro RFC se rechaza sin tocar nada; si el formulario no
 *   tiene RFC, se acepta y el RFC se toma de la constancia.
 * - El régimen se preselecciona solo si la constancia trae exactamente uno
 *   vigente y el backend lo reconoció (trae `id`); con varios elige el
 *   usuario; sin ninguno elegible se deja el valor actual.
 * - `id: null` no dice por qué (nucleo-erp#1903): puede faltar en el catálogo,
 *   coincidir solo en parte o ser del otro tipo de persona que el RFC. Por eso
 *   los avisos dicen "no se pudo reconocer" y no "no está en el catálogo".
 */

/** Motivo de un régimen de la constancia que no se puede elegir (`id: null`). */
export const CSF_REGIMEN_UNRECOGNIZED = "No se pudo reconocer en el catálogo del ERP";

export type CsfApplyMode = "create" | "edit";

/** Campos del formulario que la constancia puede llenar. */
export type CsfAppliedField =
  | "rfc"
  | "razon_social"
  | "nombre"
  | "correo"
  | "curp"
  | "sat_regimen_fiscal"
  | "direccion_fiscal"
  | "numero_exterior"
  | "numero_interior"
  | "colonia"
  | "codigo_postal"
  | "delegacion"
  | "ciudad"
  | "estado";

/** Etiqueta de cada campo, como la pinta el formulario, y en su orden. */
export const CSF_FIELD_LABELS: Record<CsfAppliedField, string> = {
  razon_social: "Razón social",
  nombre: "Nombre de contacto",
  correo: "Correo",
  rfc: "RFC",
  sat_regimen_fiscal: "Régimen fiscal",
  curp: "CURP",
  direccion_fiscal: "Dirección fiscal",
  numero_exterior: "Número exterior",
  numero_interior: "Número interior",
  colonia: "Colonia",
  codigo_postal: "Código postal",
  delegacion: "Municipio o delegación",
  ciudad: "Ciudad",
  estado: "Estado",
};

type CsfTextField = Exclude<CsfAppliedField, "sat_regimen_fiscal" | "rfc" | "nombre" | "correo">;

/** Fiscales que la constancia sobrescribe siempre que traiga un valor, en el orden del formulario. */
const OVERWRITTEN_TEXT_FIELDS: readonly CsfTextField[] = [
  "razon_social",
  "curp",
  "direccion_fiscal",
  "numero_exterior",
  "numero_interior",
  "colonia",
  "codigo_postal",
  "delegacion",
  "ciudad",
  "estado",
];

/** Un régimen de la constancia y si se puede elegir en el formulario. */
export interface CsfRegimenOption {
  regimen: CsfRegimenFiscal;
  /** `false`: no se reconoció (se muestra deshabilitado, con `CSF_REGIMEN_UNRECOGNIZED`). */
  selectable: boolean;
}

export type CsfRegimenOutcome =
  /** Un único régimen vigente y reconocido: quedó seleccionado. */
  | { kind: "preselected"; regimen: CsfRegimenFiscal }
  /** Varios vigentes: el usuario elige uno; el valor actual no se tocó. */
  | { kind: "choose"; options: CsfRegimenOption[] }
  /** Ninguno, o ninguno reconocido: el valor actual no se tocó. */
  | { kind: "manual"; options: CsfRegimenOption[] };

export type CsfApplyResult =
  | { kind: "rfc-mismatch"; csfRfc: string; formRfc: string }
  | {
      kind: "applied";
      values: CustomerFormValues;
      /** Campos cuyo valor cambió, en el orden del formulario. */
      changedFields: CsfAppliedField[];
      regimen: CsfRegimenOutcome;
    };

export interface ApplyCustomerCsfParams {
  mode: CsfApplyMode;
  /** Valores actuales del formulario; su `rfc` es la referencia en la edición. */
  current: CustomerFormValues;
  datos: CustomerCsfDatos;
  /** Ids del catálogo de regímenes que el formulario puede seleccionar. */
  catalogRegimenIds: ReadonlySet<number>;
}

/** Igual que el formulario y el backend comparan un RFC: sin espacios y en mayúsculas. */
const normalizeRfc = (value: string | null | undefined) => (value ?? "").trim().toUpperCase();

/** Texto de la constancia listo para el formulario, o `null` si no trae nada. */
const csfText = (value: string | null | undefined, uppercase: boolean): string | null => {
  const text = (value ?? "").trim();
  if (!text) return null;
  return uppercase ? text.toUpperCase() : text;
};

export const isCsfRegimenSelectable = (
  regimen: CsfRegimenFiscal,
  catalogRegimenIds: ReadonlySet<number>,
): boolean => regimen.id !== null && catalogRegimenIds.has(regimen.id);

const regimenOutcome = (
  regimenes: readonly CsfRegimenFiscal[],
  catalogRegimenIds: ReadonlySet<number>,
): CsfRegimenOutcome => {
  const options = regimenes.map((regimen) => ({
    regimen,
    selectable: isCsfRegimenSelectable(regimen, catalogRegimenIds),
  }));
  if (!options.some((option) => option.selectable)) return { kind: "manual", options };
  if (options.length === 1) return { kind: "preselected", regimen: options[0].regimen };
  return { kind: "choose", options };
};

/**
 * Texto del aviso de régimen bajo el select, o `null` si no hay aviso (sin
 * constancia, o el régimen quedó preseleccionado). `selectedId` es el régimen
 * del formulario: en captura manual, si ya hay uno, se dice que se conservó.
 */
export const csfRegimenHintMessage = (
  outcome: CsfRegimenOutcome | null,
  selectedId: number,
): string | null => {
  if (!outcome || outcome.kind === "preselected") return null;
  if (outcome.kind === "choose") {
    return `La constancia trae ${outcome.options.length} regímenes vigentes: elige uno.`;
  }
  const reason =
    outcome.options.length > 0
      ? "No se pudo reconocer ningún régimen vigente de la constancia en el catálogo del ERP"
      : "La constancia no trae un régimen vigente";
  return selectedId
    ? `${reason}: se conservó el régimen actual; puedes cambiarlo en la lista.`
    : `${reason}: elígelo en la lista.`;
};

export const applyCustomerCsf = ({
  mode,
  current,
  datos,
  catalogRegimenIds,
}: ApplyCustomerCsfParams): CsfApplyResult => {
  const csfRfc = normalizeRfc(datos.rfc);
  const formRfc = normalizeRfc(current.rfc);
  if (mode === "edit" && formRfc && csfRfc !== formRfc) {
    return { kind: "rfc-mismatch", csfRfc, formRfc };
  }

  const values: CustomerFormValues = { ...current };
  const changedFields: CsfAppliedField[] = [];
  const setText = (field: CsfTextField | "rfc" | "nombre" | "correo", next: string | null) => {
    if (next === null || values[field] === next) return;
    values[field] = next;
    changedFields.push(field);
  };

  // Edición sin RFC en el formulario: el de la constancia (igual que el alta).
  if (mode === "create" || !formRfc) setText("rfc", csfRfc || null);
  if (mode === "create") {
    if (!(current.nombre ?? "").trim()) setText("nombre", csfText(datos.nombre, true));
    if (!(current.correo ?? "").trim()) setText("correo", csfText(datos.correo, false));
  }

  for (const field of OVERWRITTEN_TEXT_FIELDS) {
    setText(field, csfText(datos[field], true));
  }

  const regimen = regimenOutcome(datos.regimenes_fiscales ?? [], catalogRegimenIds);
  if (regimen.kind === "preselected" && regimen.regimen.id !== null) {
    if (values.sat_regimen_fiscal !== regimen.regimen.id) {
      values.sat_regimen_fiscal = regimen.regimen.id;
      changedFields.push("sat_regimen_fiscal");
    }
  }

  const order = Object.keys(CSF_FIELD_LABELS);
  changedFields.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return { kind: "applied", values, changedFields, regimen };
};
