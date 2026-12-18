import { parseAmountOrNull } from "@/src/utils/formatCurrency";
import { formatShortCalendarDate, formatShortDate } from "@/src/utils/formatDate";
import { MEXICO_TIME_ZONE } from "@/src/utils/mexicoTime";
import { EMPTY_VALUE } from "@/src/utils/textOrDash";

/**
 * Columna de la exportación (Excel y PDF) de un listado: lo mismo que muestra
 * la tabla, en texto plano. `weight` es el ancho relativo en el PDF.
 */
export interface ListExportColumn<T> {
  header: string;
  weight: number;
  text: (row: T) => string;
}

const escapeCsv = (value: string) => (/[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

/** CSV (con BOM, para que Excel lea acentos) de las filas ya filtradas. */
export const buildListCsv = <T>(columns: readonly ListExportColumn<T>[], rows: readonly T[]): string =>
  `﻿${[columns.map((c) => c.header), ...rows.map((row) => columns.map((c) => c.text(row)))]
    .map((line) => line.map(escapeCsv).join(","))
    .join("\n")}`;

/**
 * Celda de CSV que Excel debe leer como TEXTO: `="06500"`. Sin esto, al abrir el
 * archivo con doble clic un código de puros dígitos pasa a número y pierde los
 * ceros iniciales. Un valor vacío o el guion de `textOrDash` van tal cual. Falta
 * escaparla como cualquier otra celda.
 */
export const excelTextCell = (value: string): string =>
  value.trim() === "" || value === EMPTY_VALUE ? value : `="${value.replace(/"/g, '""')}"`;

/** Número leído con tolerancia (`null`, `""`, decimales como texto) → 0. */
export const exportNum = (value: unknown): number => Number(value) || 0;

/**
 * Importe de una exportación, como número en texto: vacío si falta (`null`,
 * `""` o no numérico) y "0" solo si de verdad es cero. `exportNum` es para
 * cantidades, donde un dato ausente sí cuenta como 0.
 */
export const exportAmount = (value: string | number | null | undefined): string => {
  const amount = parseAmountOrNull(value);
  return amount === null ? "" : String(amount);
};

/**
 * Fecha de una exportación como "14 jul 2026", en el día de México: un datetime
 * con `MEXICO_TIME_ZONE`; una fecha-calendario ("AAAA-MM-DD") sin correr el día.
 * Vacío → "".
 */
export const exportDate = (value: string | null | undefined): string => {
  if (!value) return "";
  const text = value.includes("T")
    ? formatShortDate(value, { timeZone: MEXICO_TIME_ZONE })
    : formatShortCalendarDate(value);
  return text === "—" ? "" : text;
};
