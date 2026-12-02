import {
  exportAmount,
  exportDate,
  type ListExportColumn,
} from "@/src/utils/listExport";
import type { ConciliacionBancaria } from "../interfaces/bank-reconciliation.interface";
import { getCuentaLabel } from "../components/BankReconciliationColumns";

/**
 * Columnas de la exportación (Excel y PDF) del listado de conciliaciones, una
 * por dato. La `diferencia` sale del backend tal cual, como en la tabla. La
 * moneda no viaja en la fila (es de la cuenta), así que la resuelve la vista
 * contra el catálogo de cuentas (`monedaDe`).
 */
export const getConciliacionExportColumns = (
  monedaDe: (cuentaBancariaId: number) => string | null,
): ListExportColumn<ConciliacionBancaria>[] => [
  { header: "Cuenta", weight: 1.6, text: getCuentaLabel },
  { header: "Estatus", weight: 0.9, text: (r) => r.estatus },
  {
    header: "Periodo desde",
    weight: 1,
    text: (r) => exportDate(r.fecha_inicio),
  },
  {
    header: "Periodo hasta",
    weight: 1,
    text: (r) => exportDate(r.fecha_final),
  },
  {
    header: "Estado de cuenta",
    weight: 1.1,
    text: (r) => exportAmount(r.saldo_estado_cuenta),
  },
  { header: "Libros", weight: 1.1, text: (r) => exportAmount(r.saldo_libros) },
  { header: "Diferencia", weight: 1, text: (r) => exportAmount(r.diferencia) },
  {
    header: "Moneda",
    weight: 0.7,
    text: (r) => monedaDe(r.cuenta_bancaria) ?? "",
  },
];
