import { StatusBadge, type StatusBadgeConfigEntry } from "@/src/components/StatusBadge";

const STATUS = "sin_material_asignado";

/** Fucsia: ni `NEED_STATUS_CFG` ni `LINE_AVANCE_CFG` lo usan. */
const CFG: Record<typeof STATUS, StatusBadgeConfigEntry> = {
  [STATUS]: {
    cls: "bg-fuchsia-50 text-fuchsia-700 dark:bg-fuchsia-500/10 dark:text-fuchsia-300",
    dot: "bg-fuchsia-500",
    label: "Saldo cerrado, sin material asignado",
  },
};

/**
 * Rótulo de una necesidad o un renglón sin material de una OC con el saldo
 * cerrado (`closedBalance.ts`). `StatusBadge` no parte el texto y este es largo:
 * aquí se le permite, con un ancho mínimo para que la tabla no lo deje en una
 * palabra por línea.
 */
export function NoAssignedMaterialBadge() {
  return (
    <span className="inline-flex min-w-40 max-w-full [&>span]:rounded-xl [&>span]:whitespace-normal">
      <StatusBadge status={STATUS} config={CFG} />
    </span>
  );
}
