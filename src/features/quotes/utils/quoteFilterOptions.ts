import type { ColumnFilterOption } from "@/src/utils/columnFilterOptions";
import {
  SIN_CLIENTE,
  SIN_MONEDA,
  SIN_VENDEDOR,
  type QuoteClienteOption,
} from "../interfaces/quote-list.interface";
import { SIN_CLIENTE_LABEL, withHomonymClienteIds } from "./quoteClienteLabel";

/**
 * Opciones del filtro de cliente, por id:
 *
 * - El valor es el que espera `?cliente=`: el id, o `sin_cliente`.
 * - El texto llega ya resuelto (razón social o, vacía, el nombre) y se pinta
 *   TAL CUAL, como la celda (`getQuoteClienteLabel`, EC-810); una etiqueta
 *   vacía se rotula `Cliente #N`.
 * - Si dos clientes comparten el texto, SOLO esos llevan su id para
 *   distinguirlos ("LAZZAR (cliente #21)"), como en EC-752.
 * - "Sin cliente" va primero (fijo arriba, como en EC-752), aunque el backend
 *   la mande al final.
 *
 * Ventas lo alimenta con `cotizaciones/opciones/`; Mesa de Control, con
 * `mesa-control/opciones/` (mismo formato).
 */
export const buildQuoteClienteFilterOptions = (
  options: readonly QuoteClienteOption[],
): ColumnFilterOption[] => {
  const labelOf = (option: QuoteClienteOption) => option.label.trim() || `Cliente #${option.value}`;
  const clientes = options
    .filter((option) => option.value !== SIN_CLIENTE)
    .map((option) => ({ value: String(option.value), label: labelOf(option) }));
  const sinCliente = options.find((option) => option.value === SIN_CLIENTE);
  return [
    ...(sinCliente ? [{ value: SIN_CLIENTE, label: sinCliente.label || SIN_CLIENTE_LABEL }] : []),
    ...withHomonymClienteIds(clientes),
  ];
};

/** Etiqueta de la opción "Sin vendedor" si el backend no manda una. */
const SIN_VENDEDOR_LABEL = "Sin vendedor";
/** Etiqueta de la opción "Sin moneda" si el backend no manda una. */
const SIN_MONEDA_LABEL = "Sin moneda";

/**
 * Opciones del filtro de VENDEDOR desde `opciones/` (`?vendedor=<id>` o
 * `sin_vendedor`): la etiqueta tal cual (nombre o correo), con el id solo en
 * los homónimos, y "Sin vendedor" primero, como "Sin cliente".
 */
export const buildQuoteVendedorFilterOptions = (
  options: readonly { value: number | string; label: string }[],
): ColumnFilterOption[] => {
  const vendedores = options
    .filter((option) => option.value !== SIN_VENDEDOR)
    .map((option) => ({
      value: String(option.value),
      label: option.label.trim() || `Vendedor #${option.value}`,
    }));
  const countByLabel = new Map<string, number>();
  for (const option of vendedores) {
    countByLabel.set(option.label, (countByLabel.get(option.label) ?? 0) + 1);
  }
  const sin = options.find((option) => option.value === SIN_VENDEDOR);
  return [
    ...(sin ? [{ value: SIN_VENDEDOR, label: sin.label || SIN_VENDEDOR_LABEL }] : []),
    ...vendedores.map((option) =>
      (countByLabel.get(option.label) ?? 0) > 1
        ? { ...option, label: `${option.label} (vendedor #${option.value})` }
        : option,
    ),
  ];
};

/**
 * Opciones del filtro de MONEDA desde `opciones/` (`?moneda=<código>` o
 * `sin_moneda`), en el orden del backend (códigos y "Sin moneda" al final).
 */
export const buildQuoteMonedaFilterOptions = (
  options: readonly { value: string; label: string }[],
): ColumnFilterOption[] =>
  options.map((option) => ({
    value: option.value,
    label:
      option.value === SIN_MONEDA ? option.label || SIN_MONEDA_LABEL : option.label || option.value,
  }));
