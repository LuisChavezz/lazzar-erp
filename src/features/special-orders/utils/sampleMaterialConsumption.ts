import { withColorOnlyIfChosen } from "@/src/features/bom/utils/materialColorRows";
import type {
  SampleSkuOnboardingMaterial,
  SpecialOrderTalla,
} from "../interfaces/special-order.interface";

/**
 * Consumo por talla de un material en el alta de SKU de muestra.
 *
 * El formulario guarda el consumo POR PIEZA del material (`cantidad`, el base)
 * y, si el material varía por talla, solo los AJUSTES (`cantidad_por_talla`,
 * por `tallas[].id`): una talla sin ajuste usa el base, así que cambiar el base
 * mueve todas las que no se tocaron. `"0"` en una talla = ese material no va
 * en ella.
 */

/** Material tal como lo captura el formulario (decimales en texto). */
export interface SampleMaterialConsumptionInput {
  cantidad: string;
  varia_por_talla: boolean;
  cantidad_por_talla: Record<string, string>;
}

/** Talla que el alta genera: su id y sus piezas. */
export type ConsumptionTalla = Pick<SpecialOrderTalla, "id" | "cantidad">;

/** Talla con su nombre, para los mensajes. */
export type NamedTalla = Pick<SpecialOrderTalla, "id" | "talla_nombre">;

/** Número de un decimal capturado como texto; `null` si está vacío o no es número. */
const parseDecimal = (value: string | undefined): number | null => {
  const trimmed = value?.trim() ?? "";
  if (trimmed === "" || trimmed === ".") return null;
  const parsed = Number(trimmed.startsWith(".") ? `0${trimmed}` : trimmed);
  return Number.isFinite(parsed) ? parsed : null;
};

/**
 * Consumo por pieza que tendrá la talla: su ajuste si el material varía por
 * talla y lo tiene, si no el base. `null` si ese valor aún no es un número.
 */
export const tallaConsumption = (
  material: SampleMaterialConsumptionInput,
  tallaId: number,
): number | null => {
  const override = material.varia_por_talla ? material.cantidad_por_talla[String(tallaId)] : undefined;
  // Un ajuste borrado (vacío) vuelve al base.
  return parseDecimal(override?.trim() ? override : material.cantidad);
};

/** El texto a mostrar en la casilla de una talla: su ajuste o el base. */
export const tallaConsumptionText = (
  material: SampleMaterialConsumptionInput,
  tallaId: number,
): string => material.cantidad_por_talla[String(tallaId)] ?? material.cantidad;

/** La talla tiene un consumo distinto del base (se resalta en pantalla). */
export const isAdjustedTalla = (
  material: SampleMaterialConsumptionInput,
  tallaId: number,
): boolean => {
  if (!material.varia_por_talla) return false;
  const value = tallaConsumption(material, tallaId);
  return value !== null && value !== parseDecimal(material.cantidad);
};

/** Redondeo a 4 decimales: la resolución con que el inventario mueve existencias. */
const round4 = (value: number): number => Math.round(value * 10_000) / 10_000;

/**
 * Consumo total del material para las tallas que se generan, SIN desperdicio:
 * Σ piezas de la talla × su consumo por pieza. `null` mientras alguna talla no
 * tenga un número (el usuario sigue capturando).
 */
export const materialConsumptionTotal = (
  material: SampleMaterialConsumptionInput,
  tallas: readonly ConsumptionTalla[],
): number | null => {
  let total = 0;
  for (const talla of tallas) {
    const value = tallaConsumption(material, talla.id);
    if (value === null) return null;
    total = round4(total + Number(talla.cantidad) * value);
  }
  return total;
};

/** Piezas de las tallas que se generan. */
export const totalPieces = (tallas: readonly ConsumptionTalla[]): number =>
  tallas.reduce((sum, talla) => sum + Number(talla.cantidad), 0);

/**
 * Ajustes que viajan al backend: solo los de las tallas que se generan y que
 * difieren del base, con 2 decimales. `undefined` si no queda ninguno (el
 * material es igual en todas las tallas y el cuerpo queda como antes).
 */
export const consumptionOverrides = (
  material: SampleMaterialConsumptionInput,
  tallaIds: readonly number[],
): Record<string, string> | undefined => {
  if (!material.varia_por_talla) return undefined;
  const base = parseDecimal(material.cantidad);
  const entries = tallaIds.flatMap((tallaId) => {
    const value = tallaConsumption(material, tallaId);
    return value === null || value === base ? [] : [[String(tallaId), value.toFixed(2)] as const];
  });
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
};

/**
 * El material no va en ninguna talla que se genera (todas en 0): el usuario
 * debe quitarlo de la lista en vez de mandarlo vacío.
 */
export const appliesToNoTalla = (
  material: SampleMaterialConsumptionInput,
  tallaIds: readonly number[],
): boolean =>
  material.varia_por_talla &&
  tallaIds.length > 0 &&
  tallaIds.every((tallaId) => tallaConsumption(material, tallaId) === 0);

/**
 * Tallas que se quedarían sin materiales: todos sus consumos en 0. El backend
 * lo rechaza (nucleo-erp#1893), porque sin insumos su SKU no entraría a la
 * pre-orden y un reintento ya no la volvería a generar.
 */
export const tallasWithoutMaterials = <T extends NamedTalla>(
  materials: readonly SampleMaterialConsumptionInput[],
  tallas: readonly T[],
): T[] =>
  materials.length === 0
    ? []
    : tallas.filter((talla) => materials.every((material) => tallaConsumption(material, talla.id) === 0));

/** "La talla 6XG se quedaría…" / "Las tallas 2XCH y XG se quedarían…". */
export const tallasWithoutMaterialsMessage = (tallas: readonly NamedTalla[]): string | null => {
  if (tallas.length === 0) return null;
  const names = tallas.map((talla) => talla.talla_nombre);
  if (names.length === 1) {
    return `La talla ${names[0]} se quedaría sin materiales: ponle consumo a al menos uno.`;
  }
  const list = `${names.slice(0, -1).join(", ")} y ${names.at(-1)}`;
  return `Las tallas ${list} se quedarían sin materiales: ponle consumo a al menos uno en cada una.`;
};

/**
 * Renglón del cuerpo del alta, con `cantidad_por_talla` solo si hay ajustes y
 * `componente_variante` solo si se eligió color.
 */
export const buildSampleMaterialPayload = (
  material: Omit<SampleSkuOnboardingMaterial, "cantidad_por_talla" | "componente_variante"> & {
    componente_variante: number | null;
  } & Pick<SampleMaterialConsumptionInput, "varia_por_talla" | "cantidad_por_talla">,
  tallaIds: readonly number[],
): SampleSkuOnboardingMaterial => {
  const { varia_por_talla, cantidad_por_talla, ...rest } = withColorOnlyIfChosen(material);
  const overrides = consumptionOverrides(
    { cantidad: rest.cantidad, varia_por_talla, cantidad_por_talla },
    tallaIds,
  );
  return overrides ? { ...rest, cantidad_por_talla: overrides } : rest;
};
