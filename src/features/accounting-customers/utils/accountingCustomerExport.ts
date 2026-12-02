import type { ListExportColumn } from "@/src/utils/listExport";
import type { AccountingCustomer } from "../interfaces/accounting-customer.interface";

/** Ciudad y estado del cliente, o vacío. */
export const getUbicacion = (r: AccountingCustomer): string =>
  [r.ciudad, r.estado].filter(Boolean).join(", ");

/** Teléfono fijo o, si no hay, el celular. */
export const getTelefono = (r: AccountingCustomer): string => r.telefono || r.celular || "";

/** Columnas de la exportación (Excel y PDF) de Clientes de contabilidad. */
export const ACCOUNTING_CUSTOMER_EXPORT_COLUMNS: ListExportColumn<AccountingCustomer>[] = [
  { header: "Nombre", weight: 1.6, text: (r) => r.nombre ?? "" },
  { header: "Razón social", weight: 1.8, text: (r) => r.razon_social ?? "" },
  { header: "RFC", weight: 0.9, text: (r) => r.rfc ?? "" },
  { header: "Correo", weight: 1.5, text: (r) => r.correo ?? "" },
  { header: "Teléfono", weight: 0.9, text: getTelefono },
  { header: "Ubicación", weight: 1.2, text: getUbicacion },
  { header: "Estatus", weight: 0.7, text: (r) => (r.activo ? "Activo" : "Inactivo") },
];
