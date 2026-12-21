import { z } from "zod";
import { materialNameWithColor, materialVariantKey } from "@/src/utils/materialVariant";
import type { BomDetalle } from "../interfaces/bom.interface";

/**
 * Renglones de material con color de los asistentes que capturan una lista de
 * materiales (alta de BOM y alta de SKU de muestra). Un material puede ir en
 * varios renglones, uno por color: la identidad del renglón es material + color
 * (`materialVariantKey`), la misma del backend (nucleo-erp#1930).
 */
export interface MaterialColorRow {
  componente: number;
  /**
   * Variante del material. `null` = sin color (consume cualquier existencia del
   * material); `COLOR_PENDING` = renglón de "Agregar otro color" sin elegir aún.
   */
  componente_variante: number | null;
}

/** Centinela de "por elegir", como el `0` de `unidad` en estos formularios. */
export const COLOR_PENDING = 0;

export const COLOR_REQUIRED_MESSAGE = "Elige el color de este renglón";
export const DUPLICATE_COLOR_MESSAGE = "Este material ya está con el mismo color en otro renglón";

/** `componente_variante` en los esquemas de los dos asistentes. */
export const componenteVarianteSchema = z
  .number()
  .int()
  .positive(COLOR_REQUIRED_MESSAGE)
  .nullable();

/**
 * Posiciones de los renglones que repiten el material + color de uno anterior.
 * Dos renglones "por elegir" no son duplicados: a cada uno le falta su color.
 */
export const duplicateColorIndexes = (rows: readonly MaterialColorRow[]): number[] => {
  const seen = new Set<string>();
  return rows.flatMap((row, index) => {
    if (row.componente_variante === COLOR_PENDING) return [];
    const key = materialVariantKey(row.componente, row.componente_variante);
    if (seen.has(key)) return [index];
    seen.add(key);
    return [];
  });
};

/** `superRefine` del arreglo de materiales: el duplicado se marca en su renglón. */
export const refineUniqueMaterialColors = (
  rows: readonly MaterialColorRow[],
  ctx: z.RefinementCtx,
): void => {
  for (const index of duplicateColorIndexes(rows)) {
    ctx.addIssue({
      code: "custom",
      message: DUPLICATE_COLOR_MESSAGE,
      path: [index, "componente_variante"],
    });
  }
};

/** Colores (y `null` = sin color) que ya usan los DEMÁS renglones del mismo material. */
export const takenColors = (
  rows: readonly MaterialColorRow[],
  index: number,
): ReadonlySet<number | null> =>
  new Set(
    rows
      .filter((row, other) => other !== index && row.componente === rows[index]?.componente)
      .map((row) => row.componente_variante)
      .filter((variant) => variant !== COLOR_PENDING),
  );

export const countMaterialRows = (rows: readonly MaterialColorRow[], componente: number): number =>
  rows.filter((row) => row.componente === componente).length;

/** ¿Es el último renglón de su material? Ahí van sus avisos y "Agregar otro color". */
export const isLastMaterialRow = (rows: readonly MaterialColorRow[], index: number): boolean =>
  !rows.slice(index + 1).some((row) => row.componente === rows[index]?.componente);

/** Inserta `row` después del último renglón de su material, para que queden juntos. */
export const insertMaterialRow = <T extends MaterialColorRow>(rows: readonly T[], row: T): T[] => {
  const last = rows.findLastIndex((current) => current.componente === row.componente);
  return last < 0 ? [...rows, row] : [...rows.slice(0, last + 1), row, ...rows.slice(last + 1)];
};

/**
 * Renglones tras confirmar el Paso 1, en el orden elegido: un material que sigue
 * seleccionado CONSERVA todos sus renglones (cada color con lo ya capturado) y
 * uno nuevo entra con el de `makeRow`.
 */
export const keepMaterialRows = <T extends Pick<MaterialColorRow, "componente">>(
  current: readonly T[],
  materialIds: readonly number[],
  makeRow: (componente: number) => T,
): T[] =>
  materialIds.flatMap((componente) => {
    const kept = current.filter((row) => row.componente === componente);
    return kept.length > 0 ? kept : [makeRow(componente)];
  });

/** El renglón para el payload: `componente_variante` solo viaja si tiene color. */
export const withColorOnlyIfChosen = <T extends MaterialColorRow>(
  row: T,
): Omit<T, "componente_variante"> & { componente_variante?: number } => {
  const { componente_variante, ...rest } = row;
  return componente_variante === null ? rest : { ...rest, componente_variante };
};

/** Lo que se lee de los renglones de la BOM guardada para detectar la mezcla. */
export type SavedMaterialRow = Pick<
  BomDetalle,
  "componente" | "componente_variante" | "componente_variante_color" | "activo"
>;

/**
 * Aviso (no bloquea) cuando un material queda con color y sin color a la vez, en
 * el propio asistente o contra la BOM ya guardada (el alta se fusiona con ella):
 * la OP consume los dos renglones. `null` si no hay mezcla.
 */
export const colorMixWarning = (
  rows: readonly MaterialColorRow[],
  componente: number,
  materialName: string,
  saved: readonly SavedMaterialRow[] = [],
): string | null => {
  const chosen = rows.filter(
    (row) => row.componente === componente && row.componente_variante !== COLOR_PENDING,
  );
  const hasPlain = chosen.some((row) => row.componente_variante === null);
  const hasColor = chosen.some((row) => row.componente_variante !== null);
  if (hasPlain && hasColor) {
    return `${materialName} va con color y sin color: la OP consumirá los dos renglones.`;
  }
  const opposite = saved.find(
    (row) =>
      row.activo &&
      row.componente === componente &&
      (row.componente_variante === null ? hasColor : hasPlain),
  );
  if (!opposite) return null;
  const savedName =
    opposite.componente_variante === null
      ? `${materialName} sin color`
      : materialNameWithColor(materialName, opposite.componente_variante_color);
  return `La lista de materiales guardada ya tiene ${savedName}: la OP consumirá los dos renglones.`;
};

interface MaterialRowActionsParams<T extends MaterialColorRow> {
  getRows: () => readonly T[];
  setRows: (rows: T[]) => void;
  /** Renglón con los defaults del asistente para el mismo material que `source`. */
  makeRow: (source: T) => T;
  /** Entró o salió un renglón: los errores por índice dejan de corresponder. */
  onIndexesShifted: () => void;
}

/** Lo que `MaterialColorField` hace sobre los renglones, igual en los dos asistentes. */
export const createMaterialRowActions = <T extends MaterialColorRow>({
  getRows,
  setRows,
  makeRow,
  onIndexesShifted,
}: MaterialRowActionsParams<T>) => ({
  /** "Agregar otro color": otro renglón del mismo material, con el color por elegir. */
  addColorRow: (index: number) => {
    const source = getRows()[index];
    if (!source) return;
    setRows(insertMaterialRow(getRows(), { ...makeRow(source), componente_variante: COLOR_PENDING }));
    onIndexesShifted();
  },
  /** Quita un renglón de un material repetido. El último se quita desde el Paso 1. */
  removeRow: (index: number) => {
    const rows = getRows();
    if (!rows[index] || countMaterialRows(rows, rows[index].componente) < 2) return;
    setRows(rows.filter((_, position) => position !== index));
    onIndexesShifted();
  },
  setRowColor: (index: number, variantId: number | null) => {
    setRows(
      getRows().map((row, position) =>
        position === index ? { ...row, componente_variante: variantId } : row,
      ),
    );
  },
});
