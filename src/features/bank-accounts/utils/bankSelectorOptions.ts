import type { Banco } from "@/src/features/banks/interfaces/bank.interface";

export interface BankSelectorOption {
  value: number;
  label: string;
}

/**
 * Texto de un banco en el selector. `nombre` y `codigo` son nullable por
 * separado: el respaldo se resuelve ANTES de componer la etiqueta, para no dejar
 * "012 — " con el guion colgando.
 */
const bankLabel = (banco: Banco): string => {
  const nombre = banco.nombre ?? `Banco #${banco.id}`;
  return banco.codigo ? `${banco.codigo} — ${nombre}` : nombre;
};

/**
 * Opciones del selector de banco de una cuenta bancaria (EC-1011): solo los
 * bancos ACTIVOS, más los ya elegidos (`selectedIds`: el de la cuenta en
 * edición y el valor actual del campo) aunque estén inactivos, marcados
 * "(inactivo)", para que la selección vigente siempre se vea. Un elegido que el
 * catálogo ya no trae se agrega con `fallbackLabel` (el `banco_nombre` de la
 * cuenta), al final.
 */
export const bankSelectorOptions = (
  banks: readonly Banco[],
  selectedIds: readonly number[],
  fallbackLabel?: (id: number) => string,
): BankSelectorOption[] => {
  const selected = new Set(selectedIds.filter((id) => Number.isInteger(id) && id > 0));
  const options = banks
    .filter((banco) => banco.activo || selected.has(banco.id))
    .map((banco) => ({
      value: banco.id,
      label: banco.activo ? bankLabel(banco) : `${bankLabel(banco)} (inactivo)`,
    }));
  if (fallbackLabel) {
    for (const id of selected) {
      if (!banks.some((banco) => banco.id === id)) {
        options.push({ value: id, label: fallbackLabel(id) });
      }
    }
  }
  return options;
};
