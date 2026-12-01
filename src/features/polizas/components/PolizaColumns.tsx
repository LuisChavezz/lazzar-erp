import { ColumnDef, createColumnHelper } from "@tanstack/react-table";
import { createSucursalColumn } from "@/src/features/branches/components/sucursalColumn";
import { type ActionMenuItem } from "@/src/components/ActionMenu";
import { amountColumn } from "@/src/components/amountColumn";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { StatusBadge } from "@/src/components/StatusBadge";
import { POLIZA_WRITE_PERMISSION_REASON } from "@/src/constants/financePermissions";
import { financeWriteBlock } from "@/src/utils/financeWrite";
import type { HeaderFilterSpec } from "@/src/components/withHeaderFilters";
import { BanIcon, CheckCircleIcon, DeleteIcon, ViewIcon } from "@/src/components/Icons";
import { optionsFromConfig } from "@/src/utils/columnFilterOptions";
import { formatShortCalendarDate } from "@/src/utils/formatDate";
import {
  POLIZA_CUADRE_CONFIG,
  POLIZA_ESTATUS_CONFIG,
  POLIZA_TIPO_CONFIG,
} from "../constants/polizaStatus";
import { polizaEsEliminable } from "../schemas/poliza.schema";
import type { Poliza, PolizaListRow } from "../interfaces/poliza.interface";
import { usePolizaRowActionsContext } from "../hooks/usePolizaRowActions";
import {
  getPolizaCuadre,
  getPolizaLabel,
  getPolizaOrigen,
  getResponsableLabel,
  type PolizaCuadre,
} from "../utils/polizaLabels";
import { PolizaOrigenLabel } from "./PolizaOrigenLabel";

const columnHelper = createColumnHelper<PolizaListRow>();

/** Por qué no se puede contabilizar un borrador, según su cuadre; `null` si se puede. */
const POST_BLOCK_REASONS: Record<PolizaCuadre, string | null> = {
  Cuadra: null,
  "No cuadra": "no cuadra",
  "Sin importes": "sin importes",
};

/**
 * Celda del folio: ES el menú de la fila (`FolioActionMenu`, modo folio) y
 * debajo va su cuadre. "Ver detalle" es siempre la primera acción. Callbacks y
 * "en vuelo" llegan por contexto (`PolizaRowActionsProvider`), así una acción no
 * remonta las celdas.
 */
function PolizaFolioCell({ poliza }: { poliza: Poliza }) {
  const { onViewDetail, onContabilizar, onCancel, onDelete, busyIds, write, cancel } =
    usePolizaRowActionsContext();
  const { id, estatus } = poliza;
  const cuadre = getPolizaCuadre(poliza);
  // Una fila con una acción en vuelo no ofrece otra: el estatus que decide las
  // opciones está por cambiar.
  const busy = busyIds.includes(id);
  // Sin permiso de escritura las acciones se muestran deshabilitadas con su
  // motivo (convención de los flujos de Finanzas); el motivo del permiso manda
  // sobre los del cuadre.
  const writeBlock = financeWriteBlock(write, POLIZA_WRITE_PERMISSION_REASON);
  // Cancelar pide además `CANCELAR-FIN-POLIZAS` (EC-950).
  const cancelBlock = financeWriteBlock(cancel, cancel.reason);

  const items: ActionMenuItem[] = [
    { label: "Ver detalle", icon: ViewIcon, onSelect: () => onViewDetail(poliza) },
  ];

  // Contabilizar SOLO sobre borradores. El backend lo trata como no-op si ya
  // está contabilizada y lo rechaza si está cancelada.
  //
  // La opción se ofrece aunque la póliza NO pueda contabilizarse, deshabilitada
  // con el motivo en la etiqueta: quien abre el menú tiene que poder ver que la
  // acción existe y por qué no está disponible: no cuadra, o no tiene importes
  // (una póliza vacía se contabilizaría y ya no podría eliminarse).
  if (estatus === "Borrador") {
    const motivoBloqueo = POST_BLOCK_REASONS[cuadre];

    items.push({
      label: motivoBloqueo ? `Contabilizar (${motivoBloqueo})` : "Contabilizar",
      icon: CheckCircleIcon,
      disabled: busy || writeBlock.disabled || motivoBloqueo !== null,
      description: writeBlock.description,
      onSelect: () => onContabilizar(poliza),
    });
  }

  // Cancelar sobre lo que aún puede cancelarse: un borrador (solo cambia de
  // estatus) o una contabilizada (genera su contrapóliza). Sobre una cancelada
  // es un no-op del backend.
  if (estatus !== "Cancelada") {
    items.push({
      label: "Cancelar póliza",
      icon: BanIcon,
      disabled: busy || cancelBlock.disabled,
      description: cancelBlock.description,
      onSelect: () => onCancel(poliza),
    });
  }

  // Eliminar SOLO sobre borradores capturados a mano (ver `polizaEsEliminable`).
  // A diferencia de Contabilizar, la opción se OCULTA en vez de deshabilitarse:
  // no hay nada que el usuario pueda corregir para volverla disponible.
  if (polizaEsEliminable(poliza)) {
    items.push({
      label: "Eliminar borrador",
      icon: DeleteIcon,
      disabled: busy || writeBlock.disabled,
      description: writeBlock.description,
      onSelect: () => onDelete(poliza),
    });
  }

  return (
    <FolioActionMenu
      folio={getPolizaLabel(poliza)}
      items={items}
      accent
      status={<StatusBadge status={cuadre} config={POLIZA_CUADRE_CONFIG} />}
    />
  );
}

/** Texto secundario en una sola línea, o «—». */
const secondaryText = (value: string, maxWidth = "max-w-44") => (
  <span
    className={`block ${maxWidth} truncate text-[13px] text-slate-600 dark:text-slate-300`}
    title={value || undefined}
  >
    {value || "—"}
  </span>
);

/**
 * Importe SIN símbolo: `Poliza` no declara moneda ni tiene desde dónde derivarla
 * (ver el encabezado de `poliza.interface.ts`).
 */
const polizaAmountColumn = (id: "total_cargos" | "total_abonos", header: string) =>
  amountColumn<PolizaListRow>({
    id,
    header,
    getAmount: (row) => row[id],
    getCurrency: () => null,
    strong: true,
  });

/**
 * Columnas del listado de pólizas, con el formato de Facturación. No reciben
 * nada: callbacks y "en vuelo" llegan al menú por `PolizaRowActionsProvider`, así
 * una acción no remonta las celdas.
 *
 * El accessor de un campo que puede ser `null` devuelve `""`: un `null` en la
 * primera fila sacaría la columna de la búsqueda global (ver la nota de
 * `getColumnCanGlobalFilter` en `DataTable`).
 *
 * Los diálogos de detalle, contabilización, cancelación y borrado se montan en
 * `PolizaList`, no aquí: una celda se desmonta al ordenar, filtrar o paginar —las
 * mutaciones cambian el `estatus`, que es uno de los filtros, y el borrado quita
 * la fila—.
 */
export const getColumns = () =>
  [
    // Fecha contable + origen + estatus en una sola celda.
    columnHelper.accessor((row) => row.fecha ?? "", {
      id: "fecha",
      header: "Fecha / Origen",
      size: 250,
      cell: (info) => {
        const poliza = info.row.original;
        return (
          <div className="flex flex-col gap-0.5 text-[13px] leading-tight">
            <span className="text-slate-700 dark:text-slate-200 tabular-nums">
              {formatShortCalendarDate(poliza.fecha)}
            </span>
            <span className="flex items-center gap-1.5">
              <PolizaOrigenLabel
                poliza={poliza}
                className="block max-w-36 truncate font-mono text-xs font-semibold"
              />
              <StatusBadge status={poliza.estatus} config={POLIZA_ESTATUS_CONFIG} />
            </span>
          </div>
        );
      },
    }),
    // Folio (menú de la fila) con su cuadre debajo.
    columnHelper.accessor((row) => getPolizaLabel(row), {
      id: "folio",
      header: "Póliza / Cuadre",
      size: 170,
      cell: (info) => <PolizaFolioCell poliza={info.row.original} />,
    }),
    // Ocultas: mantienen estatus, cuadre y origen en la búsqueda global.
    columnHelper.accessor("estatus", {
      header: "Estatus",
      meta: { hiddenByDefault: true },
      cell: (info) => <StatusBadge status={info.getValue()} config={POLIZA_ESTATUS_CONFIG} />,
    }),
    columnHelper.accessor((row) => getPolizaCuadre(row), {
      id: "cuadre",
      header: "Cuadre",
      meta: { hiddenByDefault: true },
      cell: (info) => <StatusBadge status={info.getValue()} config={POLIZA_CUADRE_CONFIG} />,
    }),
    columnHelper.accessor((row) => getPolizaOrigen(row).fullLabel, {
      id: "origen",
      header: "Origen",
      meta: { hiddenByDefault: true },
      cell: (info) => secondaryText(info.getValue()),
    }),
    columnHelper.accessor("tipo", {
      header: "Tipo",
      size: 110,
      cell: (info) => <StatusBadge status={info.getValue()} config={POLIZA_TIPO_CONFIG} />,
    }),
    columnHelper.accessor((row) => row.concepto ?? "", {
      id: "concepto",
      header: "Concepto",
      size: 240,
      cell: (info) => secondaryText(info.getValue(), "max-w-56"),
    }),
    columnHelper.accessor((row) => getResponsableLabel(row), {
      id: "usuario_creacion_nombre",
      header: "Responsable",
      size: 180,
      cell: (info) => secondaryText(info.getValue()),
    }),
    polizaAmountColumn("total_cargos", "Cargos"),
    polizaAmountColumn("total_abonos", "Abonos"),
    { ...createSucursalColumn<PolizaListRow>(), meta: { hiddenByDefault: true } },
  ] as ColumnDef<PolizaListRow>[];

/**
 * Filtros de encabezado (estilo Excel) de esta tabla, para `withHeaderFilters`.
 * Filtran en memoria lo que devolvió el servidor. Las fechas NO van aquí: son
 * del servidor y viven solo en la barra (`DocumentListFilters`).
 * - «Fecha / Origen» filtra por `estatus` (su badge) y «Póliza / Cuadre», por el
 *   cuadre (sus tres estados): el catálogo completo y, al final, cada valor
 *   desconocido de las filas, crudo.
 * - El tipo, del catálogo completo (`POLIZA_TIPO_CONFIG`, la misma lista del alta).
 * - El responsable compara el id crudo `usuario_creacion` y se rotula con su
 *   nombre, así dos homónimos no se mezclan. Es en memoria porque el backend
 *   ignora `?usuario_creacion=`. Es nullable: lleva la opción "Sin responsable".
 */
export const POLIZA_HEADER_FILTERS: Partial<Record<string, HeaderFilterSpec<PolizaListRow>>> = {
  fecha: {
    type: "options",
    filterLabel: "estatus",
    get: (r) => r.estatus,
    options: optionsFromConfig(POLIZA_ESTATUS_CONFIG),
  },
  folio: {
    type: "options",
    filterLabel: "cuadre",
    get: (r) => getPolizaCuadre(r),
    options: optionsFromConfig(POLIZA_CUADRE_CONFIG),
  },
  tipo: {
    type: "options",
    get: (r) => r.tipo,
    options: optionsFromConfig(POLIZA_TIPO_CONFIG),
  },
  usuario_creacion_nombre: {
    type: "distinct",
    get: (r) => r.usuario_creacion,
    label: getResponsableLabel,
    emptyOption: "Sin responsable",
  },
};
