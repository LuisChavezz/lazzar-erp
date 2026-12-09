"use client";

import Link from "next/link";
import { ColumnDef, createColumnHelper } from "@tanstack/react-table";
import { type ActionMenuItem } from "@/src/components/ActionMenu";
import {
  COMPACT_AMOUNT_SIZES,
  compactAmountColumn,
  type CompactAmountField,
} from "@/src/components/amountColumn";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { FINANCE_WRITE_PERMISSION_REASON } from "@/src/constants/financePermissions";
import { financeWriteBlock } from "@/src/utils/financeWrite";
import { StatusBadge } from "@/src/components/StatusBadge";
import type { HeaderFilterSpec } from "@/src/components/withHeaderFilters";
import { createSucursalColumn, sucursalHeaderFilter } from "@/src/features/branches/components/sucursalColumn";
import { BanIcon, DeleteIcon, ExternalLinkIcon, ViewIcon } from "@/src/components/Icons";
import { optionsFromConfig } from "@/src/utils/columnFilterOptions";
import { formatShortCalendarDate } from "@/src/utils/formatDate";
import { supplierInvoicesHref } from "@/src/features/supplier-invoices/utils/supplierInvoicesListQuery";
import { cuentaPorPagarRemoval } from "../utils/cuentaPorPagarCancelAction";
import { CXP_ESTATUS_CONFIG } from "../constants/cxpEstatus";
import type { CuentaPorPagarRow } from "../interfaces/accounts-payable.interface";
import { useAccountsPayableRowActionsContext } from "../hooks/useAccountsPayableRowActions";
import {
  CXP_VENCIMIENTO_ESTADO_OPTIONS,
  canOpenFacturaProveedor,
  getCxpVencimientoEstado,
  getCxpVencimientoSituacion,
  getFacturaProveedorLabel,
  getProveedorLabel,
} from "../utils/cxpLabels";

// ── Identificador: menú de la fila ────────────────────────────────────────────

/**
 * Celda del identificador: la CxP NO tiene folio propio, así que su `#id` ES el
 * menú de la fila (`FolioActionMenu`, modo folio, excepción temporal a la
 * convención de folios). "Ver detalle" es siempre la primera acción. El estatus
 * va en la primera columna y el vencimiento en la suya. Callbacks y "en vuelo"
 * llegan por contexto (`AccountsPayableRowActionsProvider`).
 */
function AccountsPayableIdCell({ cuenta }: { cuenta: CuentaPorPagarRow }) {
  const { onViewDetail, onDelete, onCancel, onGoToPayments, busyIds, write, cancel } =
    useAccountsPayableRowActionsContext();

  const items: ActionMenuItem[] = [
    { label: "Ver detalle", icon: ViewIcon, onSelect: () => onViewDetail(cuenta) },
  ];
  const writeBlock = financeWriteBlock(write, FINANCE_WRITE_PERMISSION_REASON);
  const removal = cuentaPorPagarRemoval(cuenta);
  if (removal === "delete") {
    items.push({
      label: "Eliminar cuenta",
      icon: DeleteIcon,
      onSelect: () => onDelete(cuenta),
      disabled: writeBlock.disabled || busyIds.includes(cuenta.id),
      description: writeBlock.description,
    });
  } else if (removal === "cancel") {
    const cancelBlock = financeWriteBlock(cancel, cancel.reason);
    items.push({
      label: "Cancelar cuenta",
      icon: BanIcon,
      onSelect: () => onCancel(cuenta),
      disabled: cancelBlock.disabled || busyIds.includes(cuenta.id),
      description: cancelBlock.description,
    });
  } else if (removal === "pay-first") {
    items.push(
      writeBlock.disabled
        ? {
            label: "Eliminar cuenta",
            icon: DeleteIcon,
            disabled: true,
            description: writeBlock.description,
          }
        : {
            label: "Cancela los pagos aplicados primero",
            icon: ExternalLinkIcon,
            onSelect: onGoToPayments,
          },
    );
  }

  return <FolioActionMenu folio={`#${cuenta.id}`} items={items} accent />;
}

// ── Columnas ──────────────────────────────────────────────────────────────────

const columnHelper = createColumnHelper<CuentaPorPagarRow>();

/** La factura como texto: de otra empresa (folio `null`). */
const FACTURA_TEXT_CLASS =
  "max-w-full truncate whitespace-nowrap font-mono text-xs font-semibold text-slate-600 dark:text-slate-300";

/**
 * Ancho (px) de cada importe: los de CxC (`COMPACT_AMOUNT_SIZES`, EC-1028).
 * Sumados a los demás (Proveedor cede lo que falta) dan 1217px, el ancho del
 * contenedor a 1440 px.
 */
export const CXP_AMOUNT_SIZES = COMPACT_AMOUNT_SIZES;

/**
 * Importe de la CxP en la moneda de su factura (`moneda_codigo`), con el molde
 * de CxC (EC-1028): con Descuento, para que las columnas quepan a 1440 px los
 * importes van compactos y truncan con `title` (`compactAmountColumn`).
 */
const cxpAmountColumn = (
  field: CompactAmountField,
  header: string,
  strong = false,
): ColumnDef<CuentaPorPagarRow, string> =>
  compactAmountColumn<CuentaPorPagarRow>({
    id: field,
    header,
    getAmount: (row) => row[field],
    getCurrency: (row) => row.moneda_codigo,
    strong,
  });

/**
 * Columnas del listado de cuentas por pagar, con el formato de Facturación
 * (EC-1009, molde de CxC). No reciben nada: callbacks y "en vuelo" llegan al
 * menú por `AccountsPayableRowActionsProvider`, así una acción no remonta las
 * celdas. El vencimiento ya viene calculado en la fila (`mapCuentasPorPagarToRows`).
 *
 * Proveedor y responsable se filtran en el SERVIDOR desde la barra: sus
 * columnas no llevan filtro de encabezado. Las ocultas (`hiddenByDefault`)
 * mantienen estatus, factura y moneda en la búsqueda global.
 *
 * Toda columna con `accessorFn` sobre un campo nullable lo colapsa a `""`: la
 * búsqueda global decide si una columna es filtrable mirando el valor de la
 * primera fila, y un `null` ahí la dejaría fuera.
 *
 * Los importes van como los manda el backend: `subtotal`, `descuento` e
 * `impuestos` son los de la factura de proveedor, `total` y `saldo` los de la
 * CxP (`total = subtotal - descuento + impuestos`). El descuento va en
 * positivo, como llega, entre Subtotal e IVA (como en CxC).
 */
export const getColumns = () =>
  [
    // Fecha de emisión de la CxP + su factura de proveedor + estatus en una celda.
    columnHelper.accessor("fecha_emision", {
      header: "Fecha / Factura",
      // Fecha arriba; debajo, el folio de la factura de proveedor y el
      // estatus (~93px "Cancelada"). Le caben folios de hasta ~100px junto al
      // estatus; uno más largo baja el estatus de renglón (EC-1070).
      size: 230,
      cell: (info) => {
        const cuenta = info.row.original;
        const factura = getFacturaProveedorLabel(cuenta);
        return (
          <div className="flex flex-col gap-0.5 text-[13px] leading-tight">
            <span className="text-slate-700 dark:text-slate-200 tabular-nums">
              {formatShortCalendarDate(cuenta.fecha_emision)}
            </span>
            {/* El folio de la factura de proveedor es texto libre de cualquier
                largo: si no cabe junto al estatus, el estatus baja a otro
                renglón (solo esa fila crece), y uno que no cabe ni solo se
                recorta con su nombre completo en `title` (EC-1070). */}
            <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              {/* La factura de proveedor no tiene página propia: el enlace abre su
                  diálogo en el listado de facturas (necesita el proveedor). Con
                  folio `null` (de otra empresa) es texto; en blanco, enlaza
                  como `Factura #N`. */}
              {canOpenFacturaProveedor(cuenta) ? (
                <Link
                  href={supplierInvoicesHref(cuenta.proveedor, {
                    facturaId: cuenta.factura_proveedor,
                  })}
                  title={`Ver la factura ${factura}`}
                  className="max-w-full truncate whitespace-nowrap font-mono text-xs font-semibold text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 hover:underline transition-colors"
                >
                  {factura}
                </Link>
              ) : (
                <span className={FACTURA_TEXT_CLASS} title={factura}>
                  {factura}
                </span>
              )}
              <StatusBadge status={cuenta.estatus} config={CXP_ESTATUS_CONFIG} />
            </span>
          </div>
        );
      },
    }),
    // Identificador (menú de la fila).
    // Ordena como número (`id`); la búsqueda encuentra "12" en "#12".
    columnHelper.accessor("id", {
      header: "CxP",
      size: 90,
      cell: (info) => <AccountsPayableIdCell cuenta={info.row.original} />,
    }),
    // Ocultas: mantienen estatus y factura en la búsqueda global.
    columnHelper.accessor("estatus", {
      header: "Estatus",
      meta: { hiddenByDefault: true },
      cell: (info) => <StatusBadge status={info.getValue()} config={CXP_ESTATUS_CONFIG} />,
    }),
    columnHelper.accessor((row) => getFacturaProveedorLabel(row), {
      id: "factura_proveedor_folio",
      header: "Factura",
      meta: { hiddenByDefault: true },
    }),
    columnHelper.accessor((row) => getProveedorLabel(row), {
      id: "proveedor_nombre",
      header: "Proveedor",
      // Cede ancho a los importes (`CXP_AMOUNT_SIZES`) y a Fecha / Factura para
      // que las visibles sumen 1217px; trunca con `title`.
      size: 125,
      cell: (info) => (
        <span
          className="block truncate text-[13px] font-medium text-slate-700 dark:text-slate-200"
          title={info.getValue()}
        >
          {info.getValue()}
        </span>
      ),
    }),
    // La de su factura de proveedor (nucleo-erp#1634), tras el proveedor como en
    // Pagos (EC-866). «—» solo si la factura es de otra empresa. Oculta de
    // inicio, como en Pólizas: visible, las columnas pasarían de 1217 a 1337px y
    // no cabrían en el contenedor a 1440px (1217px, ver CxC). Se muestra desde
    // el selector de columnas, con su filtro.
    { ...createSucursalColumn<CuentaPorPagarRow>({ size: 120 }), meta: { hiddenByDefault: true } },
    // Vencimiento + situación ("N días vencida" / "Al corriente"). Ordena por la
    // fecha; su filtro de encabezado es «Vencida / Al corriente / Cerrada».
    columnHelper.accessor((row) => row.fecha_vencimiento ?? "", {
      id: "fecha_vencimiento",
      header: "Vencimiento",
      size: 150,
      cell: (info) => {
        const cuenta = info.row.original;
        const situacion = getCxpVencimientoSituacion(cuenta);
        return (
          <div className="flex flex-col gap-0.5 text-[13px] leading-tight">
            <span
              className={`tabular-nums ${
                cuenta.esta_vencida
                  ? "font-semibold text-red-600 dark:text-red-400"
                  : "text-slate-700 dark:text-slate-200"
              }`}
            >
              {formatShortCalendarDate(cuenta.fecha_vencimiento)}
            </span>
            {situacion && (
              <span
                className={`text-xs ${
                  cuenta.esta_vencida
                    ? "text-red-600 dark:text-red-400"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                {situacion}
              </span>
            )}
          </div>
        );
      },
    }),
    cxpAmountColumn("subtotal", "Subtotal"),
    cxpAmountColumn("descuento", "Descuento"),
    cxpAmountColumn("impuestos", "IVA"),
    cxpAmountColumn("total", "Total", true),
    cxpAmountColumn("saldo", "Saldo"),
    // `null` en las de maquila, sin OC o con la OC de otra empresa.
    columnHelper.accessor((row) => row.responsable_nombre ?? "", {
      id: "responsable_nombre",
      header: "Responsable",
      // Relleno compacto: el encabezado con su filtro cabe justo; el nombre
      // trunca con `title`.
      size: 108,
      meta: { compactPadding: true },
      cell: (info) => (
        <span
          className="block truncate text-[13px] text-slate-600 dark:text-slate-300"
          title={info.getValue() || undefined}
        >
          {info.getValue() || "—"}
        </span>
      ),
    }),
    columnHelper.accessor((row) => row.moneda_codigo ?? "", {
      id: "moneda_codigo",
      header: "Moneda",
      meta: { hiddenByDefault: true },
    }),
  ] as ColumnDef<CuentaPorPagarRow>[];

/**
 * Filtros de encabezado (estilo Excel) de esta tabla, para `withHeaderFilters`.
 * Filtran en MEMORIA las filas ya pedidas al servidor:
 * - La primera columna filtra por `estatus` (su badge), con ficha "Estatus: …".
 *   No va al servidor aunque `?estatus=` ya se valida allá (nucleo-erp#1601):
 *   el endpoint devuelve el arreglo completo y filtrar las filas cargadas no
 *   necesita otra petición (ver `ACCOUNTS_PAYABLE_TABLE`).
 * - El vencimiento filtra «Vencida / Al corriente / Cerrada» con la misma regla
 *   que pinta la celda (`getCxpVencimientoEstado`).
 * - La sucursal (nucleo-erp#1634): `sucursalHeaderFilter`, por id, como en
 *   Pagos (EC-866). Tampoco va al servidor (`?sucursal=` existe) por lo mismo
 *   que el estatus; «Sin sucursal» son las de factura de otra empresa.
 */
export const getAccountsPayableHeaderFilters = (): Partial<
  Record<string, HeaderFilterSpec<CuentaPorPagarRow>>
> => ({
  fecha_emision: {
    type: "options",
    filterLabel: "estatus",
    get: (r) => r.estatus,
    options: optionsFromConfig(CXP_ESTATUS_CONFIG),
  },
  fecha_vencimiento: {
    type: "options",
    filterLabel: "vencimiento",
    get: (r) => getCxpVencimientoEstado(r),
    options: CXP_VENCIMIENTO_ESTADO_OPTIONS,
  },
  sucursal_nombre: sucursalHeaderFilter<CuentaPorPagarRow>(),
});
