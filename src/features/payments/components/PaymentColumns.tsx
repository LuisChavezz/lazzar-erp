import { ColumnDef, createColumnHelper } from "@tanstack/react-table";
import { createSucursalColumn, sucursalHeaderFilter } from "@/src/features/branches/components/sucursalColumn";
import { type ActionMenuItem } from "@/src/components/ActionMenu";
import { amountColumn } from "@/src/components/amountColumn";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { StatusBadge } from "@/src/components/StatusBadge";
import { financeWriteBlock } from "@/src/utils/financeWrite";
import type { HeaderFilterSpec } from "@/src/components/withHeaderFilters";
import { BanIcon, ViewIcon } from "@/src/components/Icons";
import { optionsFromConfig } from "@/src/utils/columnFilterOptions";
import { formatShortCalendarDate } from "@/src/utils/formatDate";
import { METODO_PAGO_CONFIG, PAGO_ESTATUS_CONFIG } from "../constants/paymentStatus";
import type { Pago } from "../interfaces/payment.interface";
import { usePaymentRowActionsContext } from "../hooks/usePaymentRowActions";
import { getPagoFacturaLabels, getPagoLabel, getProveedorLabel } from "../utils/pagoLabels";

const columnHelper = createColumnHelper<Pago>();

/**
 * Rótulo de la cuenta bancaria en el filtro de encabezado: su alias, o
 * `Cuenta #N` si no tiene (`alias` es nullable). Solo para la opción del
 * filtro, que necesita un texto; la celda pinta «—».
 */
const getCuentaLabel = (pago: Pago): string =>
  pago.cuenta_bancaria_alias || `Cuenta #${pago.cuenta_bancaria}`;

/**
 * Celda del identificador: el pago NO tiene folio propio en el contrato, así que
 * su `#id` ES el menú de la fila (`FolioActionMenu`, modo folio). "Ver detalle"
 * es siempre la primera acción. Callbacks y "en vuelo" llegan por contexto
 * (`PaymentRowActionsProvider`).
 */
function PaymentIdCell({ pago }: { pago: Pago }) {
  const { onViewDetail, onCancel, busyIds, cancel } = usePaymentRowActionsContext();
  const items: ActionMenuItem[] = [
    { label: "Ver detalle", icon: ViewIcon, onSelect: () => onViewDetail(pago.id) },
  ];
  // "Cancelar" solo sobre pagos APLICADOS: uno ya cancelado responde `400`, y
  // sobre un `Borrador` (que esta UI no crea pero podría leer) no habría nada
  // que revertir. Sin permiso se muestra deshabilitado con su motivo
  // (convención de los flujos de Finanzas).
  if (pago.estatus === "Aplicado") {
    const cancelBlock = financeWriteBlock(cancel, cancel.reason);
    items.push({
      label: "Cancelar pago",
      icon: BanIcon,
      onSelect: () => onCancel(pago.id),
      disabled: cancelBlock.disabled || busyIds.includes(pago.id),
      description: cancelBlock.description,
    });
  }
  return <FolioActionMenu folio={getPagoLabel(pago)} items={items} accent />;
}

/**
 * Factura de proveedor del pago: la primera y, si hay más, "+N" con las demás en
 * su `title`. Es TEXTO y no un enlace: la factura de proveedor no tiene página
 * propia.
 */
function PagoFacturas({ pago }: { pago: Pago }) {
  const [principal, ...otras] = getPagoFacturaLabels(pago);
  if (principal === undefined) {
    return <span className="text-xs text-slate-400 whitespace-nowrap">Sin factura</span>;
  }
  return (
    <>
      <span
        className="block max-w-36 truncate font-mono text-xs font-semibold text-slate-600 dark:text-slate-300"
        title={principal}
      >
        {principal}
      </span>
      {otras.length > 0 && (
        <span
          className="shrink-0 rounded-full bg-slate-100 dark:bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300"
          title={otras.join(", ")}
        >
          +{otras.length}
        </span>
      )}
    </>
  );
}

/** Texto secundario en una sola línea, o «—». */
const secondaryText = (value: string) => (
  <span
    className="block max-w-44 truncate text-[13px] text-slate-600 dark:text-slate-300"
    title={value || undefined}
  >
    {value || "—"}
  </span>
);

/**
 * Columnas del listado de pagos, con el formato de Facturación. No reciben nada:
 * callbacks y "en vuelo" llegan al menú por `PaymentRowActionsProvider`, así una
 * acción no remonta las celdas.
 *
 * El accessor de un campo que puede ser `null` devuelve `""`: un `null` en la
 * primera fila sacaría la columna de la búsqueda global (ver la nota de
 * `getColumnCanGlobalFilter` en `DataTable`).
 *
 * Los diálogos de detalle y de cancelación se montan en `PaymentList`, no aquí:
 * una celda se desmonta al ordenar, filtrar o paginar —y cancelar cambia el
 * `estatus`, que es justo uno de los filtros—.
 */
export const getColumns = () =>
  [
    // Fecha de pago + factura de proveedor + estatus en una sola celda.
    columnHelper.accessor("fecha_pago", {
      header: "Fecha / Factura",
      size: 250,
      cell: (info) => {
        const pago = info.row.original;
        return (
          <div className="flex flex-col gap-0.5 text-[13px] leading-tight">
            <span className="text-slate-700 dark:text-slate-200 tabular-nums">
              {formatShortCalendarDate(pago.fecha_pago)}
            </span>
            <span className="flex items-center gap-1.5">
              <PagoFacturas pago={pago} />
              <StatusBadge status={pago.estatus} config={PAGO_ESTATUS_CONFIG} />
            </span>
          </div>
        );
      },
    }),
    // Como texto (`#277`) para que la búsqueda lo encuentre; se ordena por id y,
    // como un número, el primer clic pone los más recientes arriba.
    columnHelper.accessor((row) => getPagoLabel(row), {
      id: "id",
      header: "Pago",
      size: 110,
      sortingFn: (a, b) => a.original.id - b.original.id,
      sortDescFirst: true,
      cell: (info) => <PaymentIdCell pago={info.row.original} />,
    }),
    // Ocultas: mantienen el estatus y TODAS las facturas en la búsqueda global.
    columnHelper.accessor("estatus", {
      header: "Estatus",
      meta: { hiddenByDefault: true },
      cell: (info) => <StatusBadge status={info.getValue()} config={PAGO_ESTATUS_CONFIG} />,
    }),
    columnHelper.accessor((row) => getPagoFacturaLabels(row).join(", "), {
      id: "facturas",
      header: "Facturas",
      meta: { hiddenByDefault: true },
      cell: (info) => secondaryText(info.getValue()),
    }),
    columnHelper.accessor((row) => getProveedorLabel(row), {
      id: "proveedor_nombre",
      header: "Proveedor",
      size: 200,
      cell: (info) => (
        <span
          className="block max-w-[16rem] truncate text-[13px] font-medium text-slate-700 dark:text-slate-200"
          title={info.getValue()}
        >
          {info.getValue()}
        </span>
      ),
    }),
    // «—» solo en un pago sin líneas (EC-874).
    {
      ...createSucursalColumn<Pago>({ size: 140 }),
      cell: (info) => secondaryText(info.getValue<string>()),
    },
    // Una cuenta SIN alias es un dato real, no un nombre sin resolver: la celda
    // pinta «—» y la búsqueda no indexa un texto inventado (`Cuenta #N`).
    columnHelper.accessor((row) => row.cuenta_bancaria_alias ?? "", {
      id: "cuenta_bancaria_alias",
      header: "Cuenta",
      size: 185,
      cell: (info) => secondaryText(info.getValue()),
    }),
    columnHelper.accessor("metodo_pago", {
      header: "Método",
      size: 130,
      cell: (info) => secondaryText(info.getValue()),
    }),
    // En la moneda de la cuenta bancaria (EC-904); sin ella, sin símbolo.
    amountColumn<Pago>({
      id: "total_pagado",
      header: "Total",
      getAmount: (row) => row.total_pagado,
      getCurrency: (row) => row.moneda_nombre,
      strong: true,
    }),
    columnHelper.accessor((row) => row.referencia ?? "", {
      id: "referencia",
      header: "Referencia",
      meta: { hiddenByDefault: true },
      cell: (info) => secondaryText(info.getValue()),
    }),
    columnHelper.accessor((row) => row.referencia_operacion ?? "", {
      id: "referencia_operacion",
      header: "Referencia de operación",
      meta: { hiddenByDefault: true },
      cell: (info) => secondaryText(info.getValue()),
    }),
    columnHelper.accessor((row) => row.moneda_nombre ?? "", {
      id: "moneda_nombre",
      header: "Moneda",
      meta: { hiddenByDefault: true },
      cell: (info) => secondaryText(info.getValue()),
    }),
  ] as ColumnDef<Pago>[];

/**
 * Filtros de encabezado (estilo Excel) de esta tabla, para `withHeaderFilters`.
 * Filtran en memoria lo que devolvió el servidor. Las fechas y el proveedor NO
 * van aquí: son del servidor y viven solo en la barra (`DocumentListFilters`).
 * - «Fecha / Factura» filtra por `estatus` (su badge), con ficha "Estatus: …":
 *   el catálogo completo y, al final, cada valor desconocido de las filas, crudo.
 * - El método, del catálogo completo (`METODO_PAGO_CONFIG`, la misma lista del
 *   alta), con ficha "Método de pago: …".
 * - La cuenta bancaria es un FK de catálogo: sus opciones salen de las filas,
 *   comparan contra el id crudo y se rotulan con el alias (o `Cuenta #N`), así
 *   dos homónimas no se mezclan. El FK es obligatorio: no hay opción "Sin cuenta".
 * - La sucursal (EC-866): `sucursalHeaderFilter`, por id con el nombre que
 *   trae la fila; es nullable, así que lleva la opción "Sin sucursal".
 */
export const PAYMENT_HEADER_FILTERS: Partial<Record<string, HeaderFilterSpec<Pago>>> = {
  fecha_pago: {
    type: "options",
    filterLabel: "estatus",
    get: (r) => r.estatus,
    options: optionsFromConfig(PAGO_ESTATUS_CONFIG),
  },
  sucursal_nombre: sucursalHeaderFilter<Pago>(),
  cuenta_bancaria_alias: { type: "distinct", get: (r) => r.cuenta_bancaria, label: getCuentaLabel },
  metodo_pago: {
    type: "options",
    filterLabel: "método de pago",
    get: (r) => r.metodo_pago,
    options: optionsFromConfig(METODO_PAGO_CONFIG),
  },
};
