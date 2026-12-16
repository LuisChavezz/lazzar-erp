import type { RegimenFiscal } from "@/src/features/sat/interfaces/sat-info.interface";

/**
 * Régimen fiscal vs. tipo de persona del RFC (EC-1119), espejo de
 * `SatRegimenFiscal.aplica_a_rfc` del backend (nucleo-erp#1903):
 *
 * - 13 caracteres es persona física y 12 es moral. Cualquier otro largo (vacío,
 *   incompleto) no restringe nada. Los RFC genéricos (`XAXX010101000`,
 *   `XEXX010101000`) tienen 13 y cuentan como física, sin caso especial.
 * - Un régimen sin `aplica_fisica` ni `aplica_moral` aplica a todos.
 *
 * El backend responde `400 {"sat_regimen_fiscal": [...]}` cuando no aplica,
 * pero solo en el alta o si cambia el RFC o el régimen: un cliente que ya tenía
 * la combinación se sigue editando en lo demás (`regimenRfcValidationError`).
 */

export type RfcPersonType = "fisica" | "moral";

type RegimenFlags = Pick<RegimenFiscal, "aplica_fisica" | "aplica_moral">;

/** Tipo de persona por el largo del RFC (sin espacios a los lados), o `null` si no se sabe. */
export const rfcPersonType = (rfc: string | null | undefined): RfcPersonType | null => {
  const length = (rfc ?? "").trim().length;
  if (length === 13) return "fisica";
  if (length === 12) return "moral";
  return null;
};

/**
 * Motivo corto por el que `regimen` no aplica al RFC ("solo personas morales"),
 * o `null` si aplica o no se puede saber. Es el sufijo de la opción en el select.
 */
export const regimenRfcMismatchReason = (
  regimen: RegimenFlags,
  rfc: string | null | undefined,
): string | null => {
  const type = rfcPersonType(rfc);
  if (type === null || !(regimen.aplica_fisica || regimen.aplica_moral)) return null;
  const applies = type === "fisica" ? regimen.aplica_fisica : regimen.aplica_moral;
  if (applies) return null;
  return regimen.aplica_moral ? "solo personas morales" : "solo personas físicas";
};

/**
 * Frase completa para el aviso bajo el select y el error del guardado, con el
 * mismo contenido que el 400 del backend, o `null` si el régimen aplica.
 */
export const regimenRfcMismatchMessage = (
  regimen: RegimenFlags & Pick<RegimenFiscal, "codigo">,
  rfc: string | null | undefined,
): string | null => {
  if (regimenRfcMismatchReason(regimen, rfc) === null) return null;
  const only = regimen.aplica_moral ? "personas morales" : "personas físicas";
  const person = rfcPersonType(rfc) === "fisica" ? "física" : "moral";
  const length = (rfc ?? "").trim().length;
  return `El régimen ${regimen.codigo} solo aplica a ${only}; el RFC es de persona ${person} (${length} caracteres).`;
};

interface RegimenRfcValues {
  rfc: string;
  sat_regimen_fiscal: number;
}

interface RegimenRfcValidationParams {
  /** Valores que se van a guardar. */
  values: RegimenRfcValues;
  /** Valores con que se abrió la edición; `null` en el alta. */
  opened: RegimenRfcValues | null;
  regimenes: readonly RegimenFiscal[];
}

const sameRfc = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();

/** En la edición, ¿el RFC y el régimen siguen como se abrió el formulario? En el alta, nunca. */
const isUnchangedFromOpened = (values: RegimenRfcValues, opened: RegimenRfcValues | null): boolean =>
  opened !== null &&
  sameRfc(values.rfc, opened.rfc) &&
  values.sat_regimen_fiscal === opened.sat_regimen_fiscal;

/**
 * Error de cliente sobre `sat_regimen_fiscal` al guardar, con el mismo alcance
 * que el backend: en el alta siempre; en la edición, solo si el RFC o el
 * régimen difieren de como se abrió el formulario. Así un cliente con una
 * combinación vieja inválida sigue guardando sus otros cambios.
 */
export const regimenRfcValidationError = ({
  values,
  opened,
  regimenes,
}: RegimenRfcValidationParams): string | null => {
  if (isUnchangedFromOpened(values, opened)) return null;
  const regimen = regimenes.find((item) => item.id_sat_regimen_fiscal === values.sat_regimen_fiscal);
  return regimen ? regimenRfcMismatchMessage(regimen, values.rfc) : null;
};

/** Lo que el formulario de clientes pinta y valida sobre régimen vs. RFC. */
export interface RegimenRfcFormState {
  /** Error que bloquea el guardado (alcance del backend), o `null`. */
  error: string | null;
  /** Aviso bajo el select cuando el régimen elegido no aplica al RFC, o `null`. */
  notice: string | null;
  /**
   * Régimen guardado que sigue elegible aunque no aplique: el de apertura de la
   * edición mientras el RFC no cambie, para poder volver a él. `null` si no hay.
   */
  savedRegimenId: number | null;
}

interface RegimenRfcFormStateParams {
  isEditing: boolean;
  values: RegimenRfcValues;
  /** Valores con que se abrió la edición (`editValues`); se ignoran en el alta. */
  editValues: RegimenRfcValues;
  regimenes: readonly RegimenFiscal[];
}

/** Sufijo del aviso cuando guardar está bloqueado. */
export const REGIMEN_RFC_BLOCKING_HINT = "Elige otro régimen.";

/** Sufijo del aviso cuando la combinación es la guardada y no bloquea el guardado. */
export const REGIMEN_RFC_SAVED_HINT =
  "Es el régimen guardado: solo tendrás que corregirlo si cambias el RFC o el régimen.";

/**
 * Única fuente del formulario (EC-1119): la validación al guardar, el aviso y
 * qué opción guardada sigue habilitada salen de aquí, con la base de la
 * edición (`editValues`) y nunca con otra.
 */
export const regimenRfcFormState = ({
  isEditing,
  values,
  editValues,
  regimenes,
}: RegimenRfcFormStateParams): RegimenRfcFormState => {
  const opened = isEditing ? editValues : null;
  const error = regimenRfcValidationError({ values, opened, regimenes });
  const selected = regimenes.find((item) => item.id_sat_regimen_fiscal === values.sat_regimen_fiscal);
  const mismatch = selected ? regimenRfcMismatchMessage(selected, values.rfc) : null;
  const notice =
    mismatch === null
      ? null
      : `${mismatch} ${error !== null ? REGIMEN_RFC_BLOCKING_HINT : REGIMEN_RFC_SAVED_HINT}`;
  const savedRegimenId =
    opened !== null && opened.sat_regimen_fiscal && sameRfc(values.rfc, opened.rfc)
      ? opened.sat_regimen_fiscal
      : null;
  return { error, notice, savedRegimenId };
};

/**
 * ¿Se deshabilita la opción `regimen` del select? Solo si no aplica al RFC y no
 * es la elegida ni la guardada (`savedRegimenId`): esas siguen visibles y
 * elegibles, con su motivo en la etiqueta.
 */
export const isRegimenOptionDisabled = (
  regimen: RegimenFiscal,
  { rfc, selectedId, savedRegimenId }: { rfc: string; selectedId: number; savedRegimenId: number | null },
): boolean =>
  regimenRfcMismatchReason(regimen, rfc) !== null &&
  regimen.id_sat_regimen_fiscal !== selectedId &&
  regimen.id_sat_regimen_fiscal !== savedRegimenId;
