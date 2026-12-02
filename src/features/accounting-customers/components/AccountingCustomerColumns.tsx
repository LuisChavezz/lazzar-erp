"use client";

import { ColumnDef } from "@tanstack/react-table";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { AccountingCustomer } from "../interfaces/accounting-customer.interface";
import { getTelefono, getUbicacion } from "../utils/accountingCustomerExport";

/** Texto secundario en una sola línea, o «—». */
const secondaryText = (value: string | null | undefined, extra = "") => (
  <span
    className={`block max-w-56 truncate text-[13px] text-slate-600 dark:text-slate-300${extra}`}
    title={value || undefined}
  >
    {value || "—"}
  </span>
);

// ── Columnas ──────────────────────────────────────────────────────────────────

/**
 * Listado de solo lectura: el nombre lleva el punto de `activo` igual que los
 * demás catálogos, pero sin menú —no hay acciones ni detalle—, así que
 * `FolioActionMenu` lo pinta como texto plano, sin el azul de los menús
 * (EC-1011).
 *
 * Los accessors colapsan `null` a `""`: un `null` en la primera fila sacaría la
 * columna de la búsqueda global (ver `DataTable`).
 */
export const accountingCustomerColumns: ColumnDef<AccountingCustomer>[] = [
  {
    id: "nombre",
    accessorFn: (row) => row.nombre ?? "",
    header: "Nombre",
    size: 240,
    cell: ({ row }) => (
      <div className="text-[13px]">
        <FolioActionMenu name={row.original.nombre} items={[]} active={row.original.activo} />
      </div>
    ),
  },
  {
    id: "razon_social",
    accessorFn: (row) => row.razon_social ?? "",
    header: "Razón Social",
    cell: (info) => secondaryText(info.getValue<string>()),
  },
  {
    id: "rfc",
    accessorFn: (row) => row.rfc ?? "",
    header: "RFC",
    cell: (info) => secondaryText(info.getValue<string>(), " font-mono"),
  },
  {
    id: "correo",
    accessorFn: (row) => row.correo ?? "",
    header: "Correo",
    cell: (info) => secondaryText(info.getValue<string>()),
  },
  {
    id: "telefono",
    accessorFn: getTelefono,
    header: "Teléfono",
    cell: (info) => secondaryText(info.getValue<string>(), " tabular-nums"),
  },
  {
    id: "ubicacion",
    accessorFn: getUbicacion,
    header: "Ubicación",
    cell: (info) => secondaryText(info.getValue<string>()),
  },
];
