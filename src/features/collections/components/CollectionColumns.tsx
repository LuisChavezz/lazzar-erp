import { ColumnDef, createColumnHelper } from "@tanstack/react-table";
import { AccessibleLink } from "@/src/components/AccessibleLink";
import { type ActionMenuItem } from "@/src/components/ActionMenu";
import { amountColumn } from "@/src/components/amountColumn";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { StatusBadge } from "@/src/components/StatusBadge";
import type { HeaderFilterSpec } from "@/src/components/withHeaderFilters";
import { ShieldCheckIcon, ViewIcon } from "@/src/components/Icons";
import { createSucursalColumn, sucursalHeaderFilter } from "@/src/features/branches/components/sucursalColumn";
import { invoiceDetailHref } from "@/src/features/invoicing/constants/invoiceDetailOrigins";
import { optionsFromConfig } from "@/src/utils/columnFilterOptions";
import { formatShortCalendarDate } from "@/src/utils/formatDate";
import { COBRO_ESTATUS_CONFIG, COBRO_METODO_PAGO_CONFIG } from "../constants/collectionStatus";
import type { Cobro } from "../interfaces/collection.interface";
import { useCollectionRowActionsContext } from "../hooks/useCollectionRowActions";
import {
  getClienteLabel,
  getCobroFacturas,
  getCobroFacturasText,
  getReferenciaLabel,
} from "../utils/cobroLabels";
import {
  COBRO_REP_STATE_CONFIG,
  getCobroRepState,
  getCobroRepStateLabel,
} from "../utils/cobroRepState";
import { cobroLabel, resolveCobroMoneda } from "../utils/collection.utils";

const columnHelper = createColumnHelper<Cobro>();

/**
 * Rótulo de la cuenta bancaria en el filtro de encabezado: su alias, o
 * `Cuenta #N` si no tiene (`alias` es nullable). Solo para la opción del
 * filtro, que necesita un texto; la celda pinta «—».
 */
const getCuentaLabel = (cobro: Cobro): string =>
  cobro.cuenta_bancaria_alias || `Cuenta #${cobro.cuenta_bancaria}`;

/**
 * Celda del identificador: el folio (`#id` sin folio, ver `cobroLabel`) ES el
 * menú de la fila (`FolioActionMenu`) y debajo va el estado de su REP. "Ver
 * detalle" es siempre la primera acción.
 *
 * Las acciones solo INVOCAN callbacks: los diálogos se montan en
 * `CollectionList`, no aquí, porque una celda se desmonta al ordenar, filtrar o
 * paginar. Callbacks y "Timbrar REP" (que depende de la sesión) llegan por
 * `CollectionRowActionsProvider`: pasarlos por la factoría remontaría las
 * celdas.
 */
function CobroIdCell({ cobro }: { cobro: Cobro }) {
  const { onViewDetail, canStampRep, onStampRep } = useCollectionRowActionsContext();

  const items: ActionMenuItem[] = [
    { label: "Ver detalle", icon: ViewIcon, onSelect: () => onViewDetail(cobro.id) },
    {
      label: "Timbrar REP",
      icon: ShieldCheckIcon,
      onSelect: () => onStampRep(cobro.id),
      visible: canStampRep(cobro),
    },
  ];

  return (
    <FolioActionMenu
      folio={cobroLabel(cobro)}
      items={items}
      accent
      status={<StatusBadge status={getCobroRepState(cobro)} config={COBRO_REP_STATE_CONFIG} />}
    />
  );
}

const FACTURA_CLS = "block max-w-36 truncate font-mono text-xs font-semibold";

/**
 * Facturas del cobro: la primera y, si hay más, "+N" con las demás en su
 * `title`. Enlaza a la factura si el usuario puede abrirla: Cobros no da acceso
 * a Facturación. Sin folio es `CxC #N`, en texto.
 */
function CobroFacturas({ cobro }: { cobro: Cobro }) {
  const [principal, ...otras] = getCobroFacturas(cobro);
  if (principal === undefined) {
    return <span className="text-xs text-slate-400 whitespace-nowrap">Sin factura</span>;
  }
  return (
    <>
      {principal.facturaId === null ? (
        <span
          className={`${FACTURA_CLS} text-slate-600 dark:text-slate-300`}
          title={principal.label}
        >
          {principal.label}
        </span>
      ) : (
        // El `title` de fuera es para el texto sin acceso: el enlace lleva el suyo.
        <span className="min-w-0" title={principal.label}>
          <AccessibleLink
            href={invoiceDetailHref(principal.facturaId, "collections")}
            title={`Ver detalle de la factura ${principal.label}`}
            className={`${FACTURA_CLS} text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 hover:underline transition-colors`}
            fallbackClassName={`${FACTURA_CLS} text-slate-600 dark:text-slate-300`}
          >
            {principal.label}
          </AccessibleLink>
        </span>
      )}
      {otras.length > 0 && (
        <span
          className="shrink-0 rounded-full bg-slate-100 dark:bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300"
          title={otras.map((factura) => factura.label).join(", ")}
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
 * Columnas del listado de cobros, con el formato de Facturación. No reciben
 * nada: callbacks y permisos llegan al menú por `CollectionRowActionsProvider`,
 * así una acción no remonta las celdas.
 *
 * El accessor de un campo que puede ser `null` devuelve `""`: un `null` en la
 * primera fila sacaría la columna de la búsqueda global (ver la nota de
 * `getColumnCanGlobalFilter` en `DataTable`).
 */
export const getCollectionColumns = () =>
  [
    // Fecha de cobro + factura + estatus en una sola celda.
    columnHelper.accessor("fecha_cobro", {
      header: "Fecha / Factura",
      size: 240,
      cell: (info) => {
        const cobro = info.row.original;
        return (
          <div className="flex flex-col gap-0.5 text-[13px] leading-tight">
            <span className="text-slate-700 dark:text-slate-200 tabular-nums">
              {formatShortCalendarDate(cobro.fecha_cobro)}
            </span>
            <span className="flex items-center gap-1.5">
              <CobroFacturas cobro={cobro} />
              <StatusBadge status={cobro.estatus} config={COBRO_ESTATUS_CONFIG} />
            </span>
          </div>
        );
      },
    }),
    // Accessor de TEXTO para que la búsqueda global encuentre el folio y también
    // `#id`, con el que la póliza nombra al cobro. La celda muestra `cobroLabel`;
    // se ordena por id y, como un número, el primer clic pone los más recientes
    // arriba.
    columnHelper.accessor((row) => `${row.folio ?? ""} #${row.id}`.trim(), {
      id: "id",
      header: "Cobro / REP",
      size: 190,
      sortingFn: (a, b) => a.original.id - b.original.id,
      sortDescFirst: true,
      cell: (info) => <CobroIdCell cobro={info.row.original} />,
    }),
    // Ocultas: mantienen el estatus, el REP y TODAS las facturas en la búsqueda.
    columnHelper.accessor("estatus", {
      header: "Estatus",
      meta: { hiddenByDefault: true },
      cell: (info) => <StatusBadge status={info.getValue()} config={COBRO_ESTATUS_CONFIG} />,
    }),
    columnHelper.accessor((row) => getCobroRepStateLabel(row), {
      id: "rep",
      header: "REP",
      meta: { hiddenByDefault: true },
      cell: (info) => (
        <StatusBadge status={getCobroRepState(info.row.original)} config={COBRO_REP_STATE_CONFIG} />
      ),
    }),
    columnHelper.accessor((row) => getCobroFacturasText(row), {
      id: "facturas",
      header: "Facturas",
      meta: { hiddenByDefault: true },
      cell: (info) => secondaryText(info.getValue()),
    }),
    columnHelper.accessor((row) => getClienteLabel(row), {
      id: "cliente_nombre",
      header: "Cliente",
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
    // «—» en un Borrador sin líneas (EC-874).
    {
      ...createSucursalColumn<Cobro>({ size: 140 }),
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
    // En la moneda de la cuenta bancaria (EC-746); sin ella, sin símbolo.
    amountColumn<Cobro>({
      id: "total_cobrado",
      header: "Total",
      getAmount: (row) => row.total_cobrado,
      getCurrency: resolveCobroMoneda,
      strong: true,
    }),
    columnHelper.accessor((row) => getReferenciaLabel(row), {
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
    columnHelper.accessor((row) => resolveCobroMoneda(row) ?? "", {
      id: "moneda_codigo",
      header: "Moneda",
      meta: { hiddenByDefault: true },
      cell: (info) => secondaryText(info.getValue()),
    }),
  ] as ColumnDef<Cobro>[];

/**
 * Filtros de encabezado (estilo Excel) de esta tabla, para `withHeaderFilters`.
 * Filtran en memoria lo que devolvió el servidor. Las fechas y el cliente NO van
 * aquí: son del servidor y viven solo en la barra (`DocumentListFilters`).
 * - «Fecha / Factura» filtra por `estatus` (su badge), con ficha "Estatus: …":
 *   el catálogo completo y, al final, cada valor desconocido de las filas, crudo.
 * - «Cobro / REP» filtra por el estado del REP (su badge), con ficha "REP: …".
 * - La sucursal (EC-866): `sucursalHeaderFilter`, por id con el nombre que
 *   trae la fila; es nullable, así que lleva la opción "Sin sucursal".
 * - La cuenta bancaria es un FK obligatorio: sus opciones salen de las filas,
 *   comparan contra el id crudo y se rotulan con el alias (o `Cuenta #N`), así
 *   dos homónimas no se mezclan.
 * - El método: el catálogo completo de `COBRO_METODO_PAGO_CONFIG`, que cubre el
 *   enum `MetodoPago` compartido con Pagos.
 */
export const getCollectionHeaderFilters = (): Partial<
  Record<string, HeaderFilterSpec<Cobro>>
> => ({
  fecha_cobro: {
    type: "options",
    filterLabel: "estatus",
    get: (r) => r.estatus,
    options: optionsFromConfig(COBRO_ESTATUS_CONFIG),
  },
  id: {
    type: "options",
    filterLabel: "REP",
    get: (r) => getCobroRepState(r),
    options: optionsFromConfig(COBRO_REP_STATE_CONFIG),
  },
  sucursal_nombre: sucursalHeaderFilter<Cobro>(),
  cuenta_bancaria_alias: {
    type: "distinct",
    get: (r) => r.cuenta_bancaria,
    label: getCuentaLabel,
    searchable: true,
  },
  metodo_pago: {
    type: "options",
    filterLabel: "método de pago",
    get: (r) => r.metodo_pago,
    options: optionsFromConfig(COBRO_METODO_PAGO_CONFIG),
  },
});
