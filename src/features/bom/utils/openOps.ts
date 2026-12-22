import type { Bom, BomOpAbierta } from "../interfaces/bom.interface";

/** OP abiertas de una BOM; `null` = no se pudo saber. */
export type BomOpenOps = { visible: readonly BomOpAbierta[]; otherBranches: number } | null;

/**
 * Las OP abiertas de la BOM `bomId` en una respuesta de `getBom`. `null` si no
 * trae los campos: "no se sabe" no es lo mismo que "no hay".
 */
export const readOpenOps = (boms: readonly Bom[], bomId: number): BomOpenOps => {
  const bom = boms.find((candidate) => candidate.bom_id === bomId);
  if (bom?.ops_abiertas === undefined || bom.ops_abiertas_otras_sucursales === undefined) return null;
  return { visible: bom.ops_abiertas, otherBranches: bom.ops_abiertas_otras_sucursales };
};

export const hasOpenOps = (openOps: NonNullable<BomOpenOps>): boolean =>
  openOps.visible.length > 0 || openOps.otherBranches > 0;
