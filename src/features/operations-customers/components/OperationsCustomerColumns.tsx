"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { formatUltimaCompra } from "@/src/features/customers/utils/ultimaCompra";
import type { CustomerListItem } from "@/src/features/customers/interfaces/customer.interface";

/**
 * Columnas de "Clientes" de Mesa de Control (solo lectura) en MODO SERVIDOR
 * (`useMesaCustomersTable`): el backend busca, ordena y pagina.
 * `meta.serverSort` es el campo de `ordering` de cada columna (lista blanca en
 * `mesaCustomersTable`). Sin filtros de encabezado: el endpoint no acepta
 * filtros. Tampoco estatus: el endpoint solo lista clientes activos.
 */

/** Teléfono visible de la fila: el fijo o, si no hay, el celular. */
const telefonoDe = (customer: CustomerListItem) => customer.telefono || customer.celular;

const textCell = (value: string | null | undefined) => (
  <span className="text-slate-600 dark:text-slate-300">{value || "—"}</span>
);

export const getOperationsCustomerColumns = (): ColumnDef<CustomerListItem>[] => [
  {
    id: "razon_social",
    accessorKey: "razon_social",
    header: "Razón social",
    meta: { label: "Razón social", serverSort: "razon_social" },
    size: 280,
    cell: ({ row }) => (
      <span className="font-medium text-slate-700 dark:text-slate-200">
        {row.original.razon_social || "—"}
      </span>
    ),
  },
  {
    id: "ubicacion",
    accessorFn: (row) => [row.ciudad, row.estado].filter(Boolean).join(", "),
    header: "Ubicación",
    // Ordena por estado: el backend no ordena por la cadena "ciudad, estado".
    meta: { label: "Ubicación", serverSort: "estado" },
    cell: ({ row }) =>
      textCell([row.original.ciudad, row.original.estado].filter(Boolean).join(", ")),
  },
  {
    // Sin orden: `contacto` no está en la lista blanca de `ordering`.
    id: "contacto",
    accessorKey: "contacto",
    header: "Contacto",
    meta: { label: "Contacto" },
    cell: ({ row }) => textCell(row.original.contacto),
  },
  {
    id: "telefono",
    accessorFn: telefonoDe,
    header: "Teléfono",
    // `telefono_mostrado` ordena por lo mismo que muestra la celda: el teléfono
    // o, si no hay, el celular; sin ninguno, al final (nucleo-erp#1777).
    meta: { label: "Teléfono", serverSort: "telefono_mostrado" },
    cell: ({ row }) => (
      <span className="text-slate-600 dark:text-slate-300 tabular-nums">
        {telefonoDe(row.original) || "—"}
      </span>
    ),
  },
  {
    id: "correo",
    accessorKey: "correo",
    header: "Correo",
    meta: { label: "Correo", serverSort: "correo" },
    size: 240,
    cell: ({ row }) => textCell(row.original.correo),
  },
  {
    // Día de la última venta real (`fecha_ultima_compra`); `null` = "Sin
    // compras", que al ordenar va al final en ambas direcciones.
    id: "ultima_compra",
    accessorKey: "fecha_ultima_compra",
    header: "Última Compra",
    meta: { label: "Última Compra", serverSort: "fecha_ultima_compra" },
    cell: ({ row }) => {
      const value = row.original.fecha_ultima_compra;
      return (
        <span
          className={`whitespace-nowrap ${
            value === null ? "text-slate-400 dark:text-slate-600" : "text-slate-600 dark:text-slate-300"
          }`}
        >
          {formatUltimaCompra(value)}
        </span>
      );
    },
  },
];
