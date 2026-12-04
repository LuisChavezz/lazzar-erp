"use client";

import { ColumnDef, createColumnHelper, flexRender } from "@tanstack/react-table";
import { AccessibleLink } from "@/src/components/AccessibleLink";
import { type ActionMenuItem } from "@/src/components/ActionMenu";
import { amountColumn } from "@/src/components/amountColumn";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { ViewIcon } from "@/src/components/Icons";
import { StatusBadge } from "@/src/components/StatusBadge";
import type { HeaderFilterSpec } from "@/src/components/withHeaderFilters";
import { createSucursalColumn, sucursalHeaderFilter } from "@/src/features/branches/components/sucursalColumn";
import { optionsFromConfig } from "@/src/utils/columnFilterOptions";
import { formatMoneyValueOrDash, parseAmountOrNull } from "@/src/utils/formatCurrency";
import { formatShortCalendarDate } from "@/src/utils/formatDate";
import { invoiceDetailHref } from "@/src/features/invoicing/constants/invoiceDetailOrigins";
import { INVOICE_CFDI_STATE_CONFIG } from "@/src/features/invoicing/utils/invoiceCfdiState";
import { CXC_ESTATUS_CONFIG } from "../constants/cxcEstatus";
import type { CuentaPorCobrarRow } from "../interfaces/accounts-receivable.interface";
import { useAccountsReceivableRowActionsContext } from "../hooks/useAccountsReceivableRowActions";
import {
  getClienteLabel,
  getCxcCfdiState,
  getCxcCfdiStateLabel,
  getFacturaLabel,
  getVencimientoEstado,
  getVencimientoSituacion,
  VENCIMIENTO_ESTADO_OPTIONS,
} from "../utils/cxcLabels";

// ── Folio: menú de la fila ────────────────────────────────────────────────────

/**
 * Celda del identificador: `CXC-000NN` ES el menú de la fila
 * (`FolioActionMenu`) y debajo va el estado del CFDI de su factura. "Ver
 * detalle" es siempre la primera acción. El callback llega por contexto
 * (`AccountsReceivableRowActionsProvider`), no por la factoría de columnas.
 *
 * "Registrar cobro" y "Ver factura" vivían en el menú con `onSelect: () => {}`:
 * se ofrecían y no hacían nada. Se retiraron hasta que exista la
 * funcionalidad — un menú que miente es peor que uno corto. Al reponerlas,
 * "Registrar cobro" solo aplica con saldo pendiente (estatus distinto de
 * "Pagada" y "Cancelada") y necesitará su código de permiso.
 */
function AccountsReceivableFolioCell({ cuenta }: { cuenta: CuentaPorCobrarRow }) {
  const { onViewDetail } = useAccountsReceivableRowActionsContext();
  const items: ActionMenuItem[] = [
    { label: "Ver detalle", icon: ViewIcon, onSelect: () => onViewDetail(cuenta) },
  ];
  const cfdiState = getCxcCfdiState(cuenta);
  return (
    <FolioActionMenu
      folio={cuenta.folio_cxc}
      items={items}
      accent
      status={
        cfdiState === null ? undefined : (
          <StatusBadge status={cfdiState} config={INVOICE_CFDI_STATE_CONFIG} />
        )
      }
    />
  );
}

// ── Columnas ──────────────────────────────────────────────────────────────────

const columnHelper = createColumnHelper<CuentaPorCobrarRow>();

type CxcAmountField = "subtotal" | "descuento" | "impuestos" | "total" | "saldo";

/**
 * Ancho (px) de cada importe, medido con la fuente real a 1440 px: el mayor de
 * siete dígitos (81px, 88px en negritas en Total) y de su encabezado ordenado,
 * más 16px de relleno compacto. Sumados a los demás (Cliente cede lo que
 * falta) dan 1217px, el ancho del contenedor a 1440 px.
 */
export const CXC_AMOUNT_SIZES: Record<CxcAmountField, number> = {
  subtotal: 102,
  descuento: 114,
  impuestos: 97,
  total: 104,
  saldo: 97,
};

/** La factura como texto: sin acceso a Facturación o sin datos de ella. */
const FACTURA_TEXT_CLASS =
  "whitespace-nowrap font-mono text-xs font-semibold text-slate-600 dark:text-slate-300";

/**
 * Importe de la CxC en la moneda de su factura (`moneda_codigo`). Con
 * Descuento la tabla tiene diez columnas: para que quepan a 1440 px los
 * importes llevan relleno compacto (`meta.compactPadding`, 8px por lado) y el
 * ancho mínimo (`CXC_AMOUNT_SIZES`) para un importe de siete dígitos sin
 * cortarse ("$9,999,999.99" ≈ 81px, 88px en negritas en Total) y para su
 * encabezado con la flecha de orden (etiqueta + 20px; "DESCUENTO" ≈ 97px).
 * Lo que aun así no quepa (un código de moneda sin símbolo, "XTS 999,999.99",
 * u ocho dígitos) se trunca con "…" y el importe completo en `title`, en vez
 * de invadir la celda de al lado: la tabla es `table-fixed` y el `<td>` no
 * recorta.
 */
const cxcAmountColumn = (
  field: CxcAmountField,
  header: string,
  strong = false,
): ColumnDef<CuentaPorCobrarRow, string> => {
  const column = amountColumn<CuentaPorCobrarRow>({
    id: field,
    header,
    getAmount: (row) => row[field],
    getCurrency: (row) => row.moneda_codigo,
    strong,
  });
  return {
    ...column,
    size: CXC_AMOUNT_SIZES[field],
    meta: { ...column.meta, compactPadding: true },
    cell: (context) => {
      const text = formatMoneyValueOrDash(
        parseAmountOrNull(context.row.original[field]),
        context.row.original.moneda_codigo || null,
      );
      return (
        <span className="block truncate" title={text}>
          {flexRender(column.cell, context)}
        </span>
      );
    },
  };
};

/**
 * Columnas del listado de CxC, con el formato de Facturación (mismo molde que
 * Notas de crédito). Tiene tres columnas más que Facturación (Vencimiento,
 * Descuento y Saldo), así que Cliente (98px) y Vendedor son más angostos
 * (truncan con `title`), Cliente y los cinco importes llevan
 * `meta.compactPadding` (los importes con los anchos de `CXC_AMOUNT_SIZES`) y
 * solo Total va en negritas: las diez suman
 * 1217px y caben a 1440 px sin scroll horizontal. No reciben nada: el callback del menú llega por
 * `AccountsReceivableRowActionsProvider`, así una acción no remonta las celdas.
 * El diálogo de detalle NO vive en una celda (las celdas se desmontan al
 * ordenar, paginar o filtrar): lo abre `AccountsReceivableList`.
 *
 * El accessor de un campo que puede ser `null` devuelve `""`: un `null` en la
 * primera fila sacaría la columna de la búsqueda global (ver la nota de
 * `getColumnCanGlobalFilter` en `DataTable`). Los importes van como los manda el
 * backend: `subtotal`, `descuento` e `impuestos` son los de la factura, `total`
 * y `saldo` los de la CxC (`total = subtotal - descuento + impuestos`). El
 * descuento va en positivo, como llega.
 */
export const getAccountsReceivableColumns = () =>
  [
    // Fecha de emisión de la CxC + su factura + estatus en una sola celda.
    columnHelper.accessor("fecha_emision", {
      header: "Fecha / Factura",
      size: 180,
      cell: (info) => {
        const cuenta = info.row.original;
        return (
          <div className="flex flex-col gap-0.5 text-[13px] leading-tight">
            <span className="text-slate-700 dark:text-slate-200 tabular-nums">
              {formatShortCalendarDate(cuenta.fecha_emision)}
            </span>
            <span className="flex items-center gap-1.5">
              {/* Sin datos de la factura (es de otra empresa: el backend manda
                  su folio y su CFDI en `null`) no hay detalle que abrir. */}
              {getCxcCfdiState(cuenta) === null ? (
                <span className={FACTURA_TEXT_CLASS}>{getFacturaLabel(cuenta)}</span>
              ) : (
                <AccessibleLink
                  href={invoiceDetailHref(cuenta.factura_id, "accounts-receivable")}
                  title={`Ver detalle de la factura ${getFacturaLabel(cuenta)}`}
                  className="whitespace-nowrap font-mono text-xs font-semibold text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 hover:underline transition-colors"
                  fallbackClassName={FACTURA_TEXT_CLASS}
                >
                  {getFacturaLabel(cuenta)}
                </AccessibleLink>
              )}
              <StatusBadge status={cuenta.estatus} config={CXC_ESTATUS_CONFIG} />
            </span>
          </div>
        );
      },
    }),
    // Identificador (menú de la fila) con el estado del CFDI debajo.
    columnHelper.accessor("folio_cxc", {
      header: "CxC / CFDI",
      size: 165,
      cell: (info) => <AccountsReceivableFolioCell cuenta={info.row.original} />,
    }),
    // Ocultas: mantienen estatus, CFDI y factura en la búsqueda global.
    columnHelper.accessor("estatus", {
      header: "Estatus",
      meta: { hiddenByDefault: true },
      cell: (info) => <StatusBadge status={info.getValue()} config={CXC_ESTATUS_CONFIG} />,
    }),
    columnHelper.accessor((row) => getCxcCfdiStateLabel(row), {
      id: "cfdi",
      header: "CFDI",
      meta: { hiddenByDefault: true },
      cell: (info) => {
        const state = getCxcCfdiState(info.row.original);
        return state === null ? (
          <span className="text-slate-400 dark:text-slate-600">—</span>
        ) : (
          <StatusBadge status={state} config={INVOICE_CFDI_STATE_CONFIG} />
        );
      },
    }),
    columnHelper.accessor((row) => getFacturaLabel(row), {
      id: "factura_folio",
      header: "Factura",
      meta: { hiddenByDefault: true },
    }),
    columnHelper.accessor((row) => getClienteLabel(row), {
      id: "cliente_nombre",
      header: "Cliente",
      // Cede su ancho a los importes (`CXC_AMOUNT_SIZES`); trunca con `title`.
      // Con relleno compacto le quedan 82px: el encabezado ordenado ("CLIENTE"
      // + flecha ≈ 72px) cabe sin aplastar la flecha.
      size: 98,
      meta: { compactPadding: true },
      cell: (info) => (
        <span
          className="block truncate text-[13px] font-medium text-slate-700 dark:text-slate-200"
          title={info.getValue()}
        >
          {info.getValue()}
        </span>
      ),
    }),
    // La de su factura (nucleo-erp#1634), tras el cliente como en Cobros
    // (EC-866). «—» solo si la factura es de otra empresa. Oculta de inicio,
    // como en Pólizas: las visibles ya suman los 1217px del contenedor a 1440px
    // (`CXC_AMOUNT_SIZES`). Se muestra desde el selector de columnas, con su filtro.
    { ...createSucursalColumn<CuentaPorCobrarRow>({ size: 120 }), meta: { hiddenByDefault: true } },
    // Vencimiento + situación ("N días vencida" / "Al corriente"). Ordena por la
    // fecha; su filtro de encabezado es «Vencida / Al corriente / Cerrada».
    columnHelper.accessor((row) => row.fecha_vencimiento ?? "", {
      id: "fecha_vencimiento",
      header: "Vencimiento",
      // El rótulo, el orden y el filtro necesitan ~115 px más el relleno.
      size: 150,
      cell: (info) => {
        const cuenta = info.row.original;
        const situacion = getVencimientoSituacion(cuenta);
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
    cxcAmountColumn("subtotal", "Subtotal"),
    cxcAmountColumn("descuento", "Descuento"),
    cxcAmountColumn("impuestos", "IVA"),
    cxcAmountColumn("total", "Total", true),
    cxcAmountColumn("saldo", "Saldo"),
    columnHelper.accessor((row) => row.vendedor_nombre ?? "", {
      id: "vendedor_nombre",
      header: "Vendedor",
      size: 110,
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
  ] as ColumnDef<CuentaPorCobrarRow>[];

/**
 * Filtros de encabezado (estilo Excel), para `withHeaderFilters`:
 * - «Fecha / Factura» filtra por `estatus` (su badge), con ficha "Estatus: …".
 * - El vencimiento filtra «Vencida / Al corriente / Cerrada» con
 *   `getVencimientoEstado`, el mismo helper que pinta la celda. «Vencida» usa
 *   `esta_vencida` (`isCuentaVencida`), la regla de los KPIs, la alerta y la
 *   antigüedad; «Cerrada» son las Pagadas y Canceladas, sin renglón de situación.
 *
 * - La sucursal (nucleo-erp#1634): `sucursalHeaderFilter`, por id, como en
 *   Cobros (EC-866); «Sin sucursal» son las de factura de otra empresa.
 *
 * Filtran en memoria lo que devolvió el servidor. Cliente y vendedor NO van
 * aquí: son del servidor y viven solo en la barra (`DocumentListFilters`).
 * Filtrar NO toca los KPIs, la alerta ni la antigüedad: salen de la lista
 * completa.
 */
export const getAccountsReceivableHeaderFilters = (): Partial<
  Record<string, HeaderFilterSpec<CuentaPorCobrarRow>>
> => ({
  fecha_emision: {
    type: "options",
    filterLabel: "estatus",
    get: (r) => r.estatus,
    options: optionsFromConfig(CXC_ESTATUS_CONFIG),
  },
  fecha_vencimiento: {
    type: "options",
    filterLabel: "vencimiento",
    get: (r) => getVencimientoEstado(r),
    options: VENCIMIENTO_ESTADO_OPTIONS,
  },
  sucursal_nombre: sucursalHeaderFilter<CuentaPorCobrarRow>(),
});
