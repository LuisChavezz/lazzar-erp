import { ColumnDef, createColumnHelper } from "@tanstack/react-table";
import { type ActionMenuItem } from "@/src/components/ActionMenu";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { FINANCE_WRITE_PERMISSION } from "@/src/constants/financePermissions";
import type { HeaderFilterSpec } from "@/src/components/withHeaderFilters";
import { BanIcon, CheckCircleIcon, EditIcon } from "@/src/components/Icons";
import { optionsFromConfig } from "@/src/utils/columnFilterOptions";
import { CUENTA_CONTABLE_TIPO_CONFIG } from "../constants/chartOfAccountTipo";
import type { CuentaContable } from "../interfaces/chart-of-account.interface";
import { useChartOfAccountRowActionsContext } from "../hooks/useChartOfAccountRowActions";

const columnHelper = createColumnHelper<CuentaContable>();

/** Texto con que la fila se nombra: `nombre` y `codigo` pueden llegar vacíos en registros antiguos. */
export const getChartOfAccountLabel = (cuenta: CuentaContable): string =>
  cuenta.nombre || cuenta.codigo || `#${cuenta.id}`;

/**
 * El nombre ES el menú de la fila y lleva el punto de `activo`: sin columnas
 * aparte de "Estatus" ni "Acciones". Los callbacks y el "en vuelo" llegan por
 * contexto; los diálogos (detalle, edición y la confirmación de
 * activar/desactivar) viven en `ChartOfAccountList`.
 *
 * NO hay acción de eliminar: el DELETE del backend es físico y `cuenta_padre` es
 * `PROTECT`. `activo` es el único control de ciclo de vida.
 */
const ChartOfAccountNameCell = ({ cuenta }: { cuenta: CuentaContable }) => {
  const { onViewDetail, onEdit, onToggleActivo, busyIds } = useChartOfAccountRowActionsContext();

  // Las escrituras llevan `permission`: sin `FINANCE_WRITE_PERMISSION` el menú las
  // oculta (convención de los catálogos de Finanzas, EC-733).
  const items: ActionMenuItem[] = [
    { label: "Editar", icon: EditIcon, onSelect: () => onEdit(cuenta), permission: FINANCE_WRITE_PERMISSION },
    {
      label: cuenta.activo ? "Desactivar" : "Activar",
      icon: cuenta.activo ? BanIcon : CheckCircleIcon,
      onSelect: () => onToggleActivo(cuenta),
      disabled: busyIds.includes(cuenta.id),
      permission: FINANCE_WRITE_PERMISSION,
    },
  ];

  // En azul (`accent`), como el resto de los listados de Finanzas (EC-1011).
  return (
    <div className="text-[13px]">
      <FolioActionMenu
        name={getChartOfAccountLabel(cuenta)}
        detail={{ onSelect: () => onViewDetail(cuenta) }}
        items={items}
        active={cuenta.activo}
        accent
      />
    </div>
  );
};

/**
 * Columnas del plan de cuentas. No dependen de nada: callbacks y "en vuelo"
 * llegan al menú por `ChartOfAccountRowActionsProvider`, así una acción no
 * remonta las celdas.
 */
export const getColumns = () => {
  const columns = [
    // Los campos de texto usan accessor de FUNCIÓN colapsando el vacío a `""`:
    // el filtro global de TanStack decide si una columna participa mirando solo
    // la primera fila, y un `null` (`typeof null === "object"`) la sacaría de la
    // búsqueda en TODAS. `codigo` y `nombre` pueden llegar vacíos en registros
    // antiguos.
    columnHelper.accessor((row) => row.nombre ?? "", {
      id: "nombre",
      header: "Nombre",
      size: 280,
      cell: ({ row }) => <ChartOfAccountNameCell cuenta={row.original} />,
    }),
    columnHelper.accessor((row) => row.codigo ?? "", {
      id: "codigo",
      header: "Código",
      cell: (info) => (
        <span className="font-mono text-[13px] whitespace-nowrap text-slate-600 dark:text-slate-300">
          {info.getValue() || "—"}
        </span>
      ),
    }),
    columnHelper.accessor("tipo", {
      header: "Tipo",
      cell: (info) => {
        const tipo = info.getValue();
        const cfg = CUENTA_CONTABLE_TIPO_CONFIG[tipo];
        return (
          <div className="flex items-center gap-2 text-[13px] whitespace-nowrap">
            <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${cfg?.dot ?? "bg-slate-400"}`} title={cfg?.label ?? tipo} aria-hidden="true" />
            <span className="text-slate-600 dark:text-slate-300">{cfg?.label ?? tipo}</span>
          </div>
        );
      },
    }),
    columnHelper.accessor("nivel", {
      header: "Nivel",
      meta: { align: "center" },
      cell: (info) => (
        <div className="text-[13px] tabular-nums text-slate-600 dark:text-slate-300">
          {info.getValue()}
        </div>
      ),
    }),
    columnHelper.accessor("acepta_movimientos", {
      header: "Movimientos",
      cell: (info) => (
        <span
          className="text-[13px] whitespace-nowrap text-slate-600 dark:text-slate-300"
          // Una cuenta de agrupación no recibe asientos: solo suma a sus hijas.
          title={
            info.getValue()
              ? "Admite asientos directos en una póliza"
              : "Cuenta de agrupación: no recibe asientos"
          }
        >
          {info.getValue() ? "Acepta" : "Agrupación"}
        </span>
      ),
    }),
  ] as ColumnDef<CuentaContable>[];

  return columns;
};

/**
 * Filtros de encabezado (estilo Excel) de esta tabla, para `withHeaderFilters`.
 * Filtran EN MEMORIA lo que devolvió el servidor (decisión de EC-1011, igual
 * que los de Pagos): el listado se pide completo. Solo los útiles del ticket:
 * - El nombre filtra por `activo` (su punto), con ficha "Estatus: …".
 * - El tipo es un enum del backend: su catálogo completo, en orden, aunque
 *   ningún renglón lo tenga, y al final cualquier valor que el catálogo no cubra.
 * Código, nivel y movimientos no llevan filtro (los cubren la búsqueda y el
 * orden).
 */
export const CHART_OF_ACCOUNT_HEADER_FILTERS: Partial<
  Record<string, HeaderFilterSpec<CuentaContable>>
> = {
  nombre: { type: "boolean", filterLabel: "estatus", get: (r) => r.activo, yes: "Activo", no: "Inactivo" },
  tipo: { type: "options", get: (r) => r.tipo, options: optionsFromConfig(CUENTA_CONTABLE_TIPO_CONFIG) },
};
