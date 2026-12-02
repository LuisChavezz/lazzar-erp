import { exportAmount, exportDate, type ListExportColumn } from "@/src/utils/listExport";
import type { CuentaBancaria } from "../interfaces/bank-account.interface";
import { getBancoLabel } from "../components/BankAccountColumns";

/**
 * Columnas de la exportación (Excel y PDF) de las cuentas bancarias. El saldo
 * va como número (`exportAmount`) junto a la moneda DE SU FILA: cada cuenta
 * tiene la suya y una moneda desconocida queda vacía, nunca "MXN" supuesto.
 */
export const BANK_ACCOUNT_EXPORT_COLUMNS: ListExportColumn<CuentaBancaria>[] = [
  { header: "Alias", weight: 1.4, text: (r) => r.alias ?? "" },
  // El mismo texto que la celda, con su respaldo `Banco #N`.
  { header: "Banco", weight: 1.2, text: getBancoLabel },
  { header: "Titular", weight: 1.4, text: (r) => r.titular ?? "" },
  { header: "No. de cuenta", weight: 1.1, text: (r) => r.numero_cuenta ?? "" },
  { header: "CLABE", weight: 1.3, text: (r) => r.clabe ?? "" },
  { header: "Apertura", weight: 0.8, text: (r) => exportDate(r.fecha_apertura) },
  { header: "Saldo actual", weight: 1, text: (r) => exportAmount(r.saldo_actual) },
  { header: "Moneda", weight: 0.6, text: (r) => r.moneda_codigo ?? "" },
  { header: "Estatus", weight: 0.7, text: (r) => (r.activo ? "Activo" : "Inactivo") },
];
