import { ColumnDef, createColumnHelper } from "@tanstack/react-table";
import { EditIcon, BanIcon, CheckCircleIcon } from "@/src/components/Icons";
import { type ActionMenuItem } from "@/src/components/ActionMenu";
import { amountColumn } from "@/src/components/amountColumn";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { FINANCE_WRITE_PERMISSION } from "@/src/constants/financePermissions";
import type { HeaderFilterSpec } from "@/src/components/withHeaderFilters";
import { CuentaBancaria } from "../interfaces/bank-account.interface";
import { useBankAccountRowActionsContext } from "../hooks/useBankAccountRowActions";

const columnHelper = createColumnHelper<CuentaBancaria>();

/** Texto con que la fila se nombra: el alias es nullable en el modelo. */
export const getBankAccountLabel = (cuenta: CuentaBancaria): string =>
  cuenta.alias || cuenta.numero_cuenta || `#${cuenta.id}`;

/** Nombre del banco de la fila; `Banco.nombre` es nullable. */
export const getBancoLabel = (cuenta: CuentaBancaria): string =>
  cuenta.banco_nombre || `Banco #${cuenta.banco}`;

/** Código de la moneda de la fila; `moneda_codigo` es nullable. */
export const getMonedaLabel = (cuenta: CuentaBancaria): string =>
  cuenta.moneda_codigo || `Moneda #${cuenta.moneda}`;

/** Texto secundario en una sola línea, o «—». */
const secondaryText = (value: string | null | undefined, extra = "") => (
  <span
    className={`block max-w-56 truncate text-[13px] text-slate-600 dark:text-slate-300${extra}`}
    title={value || undefined}
  >
    {value || "—"}
  </span>
);

/**
 * El alias ES el menú de la fila y lleva el punto de `activo`: sin columnas
 * aparte de "Estatus" ni "Acciones". "Ver detalle" abre el resumen de la cuenta.
 * Los callbacks y el "en vuelo" llegan por contexto; los diálogos (resumen,
 * edición y la confirmación) viven en `BankAccountList`: una celda se desmonta
 * al ordenar, filtrar o paginar, y alternar `activo` puede sacar la fila de la
 * vista filtrada.
 *
 * NO hay acción de eliminar: el DELETE del backend es un borrado FÍSICO, no una
 * baja lógica. `activo` es el único control de ciclo de vida.
 */
const BankAccountNameCell = ({ cuenta }: { cuenta: CuentaBancaria }) => {
  const { onViewSummary, onEdit, onToggleActivo, busyIds } = useBankAccountRowActionsContext();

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
        name={getBankAccountLabel(cuenta)}
        detail={{ onSelect: () => onViewSummary(cuenta) }}
        items={items}
        active={cuenta.activo}
        accent
      />
    </div>
  );
};

/**
 * No dependen de nada: callbacks y "en vuelo" llegan al menú por
 * `BankAccountRowActionsProvider`, así una acción no remonta las celdas.
 */
export const getColumns = () => {
  const columns = [
    columnHelper.accessor((row) => row.alias ?? "", {
      id: "alias",
      header: "Alias",
      size: 220,
      cell: ({ row }) => <BankAccountNameCell cuenta={row.original} />,
    }),
    // Un solo valor alimenta la celda, la búsqueda global y el orden: el nombre
    // del banco o su respaldo `Banco #N`, el mismo texto que la opción del
    // filtro de encabezado.
    columnHelper.accessor((row) => getBancoLabel(row), {
      id: "banco",
      header: "Banco",
      cell: (info) => secondaryText(info.getValue()),
    }),
    // Accessor de FUNCIÓN que colapsa `null` a `""`: un `null` en la primera
    // fila sacaría la columna de la búsqueda global (ver `DataTable`).
    columnHelper.accessor((row) => row.titular ?? "", {
      id: "titular",
      header: "Titular",
      cell: (info) => secondaryText(info.getValue()),
    }),
    columnHelper.accessor((row) => row.numero_cuenta ?? "", {
      id: "numero_cuenta",
      header: "No. de cuenta",
      cell: (info) => secondaryText(info.getValue(), " font-mono"),
    }),
    // El filtro compara contra el id de la moneda; la celda pinta su código.
    columnHelper.accessor((row) => row.moneda_codigo ?? "", {
      id: "moneda_codigo",
      header: "Moneda",
      size: 100,
      cell: (info) => secondaryText(info.getValue()),
    }),
    // En LA MONEDA DE LA CUENTA; sin código, sin símbolo (nunca un "$" que
    // afirme pesos). El saldo lo mantiene el backend al aplicar pagos y cobros.
    amountColumn<CuentaBancaria>({
      id: "saldo_actual",
      header: "Saldo actual",
      getAmount: (row) => row.saldo_actual,
      getCurrency: (row) => row.moneda_codigo,
      strong: true,
    }),
  ] as ColumnDef<CuentaBancaria>[];

  return columns;
};

/**
 * Filtros de encabezado (estilo Excel) de esta tabla, para `withHeaderFilters`.
 * Filtran EN MEMORIA lo que devolvió el servidor (decisión de EC-1011, igual
 * que los de Pagos): el listado se pide completo.
 * - El alias filtra por `activo` (su punto), con ficha "Estatus: …".
 * - El banco es un FK de catálogo, no un enum: sus opciones salen de las filas
 *   (solo los bancos que tienen alguna cuenta), comparan contra el id crudo y
 *   se rotulan con el nombre resuelto, así dos bancos homónimos no se mezclan.
 *   `banco` es obligatorio en el modelo, así que no hay opción "Sin banco".
 * - La moneda, igual: por el id de la fila y rotulada con su código.
 */
export const BANK_ACCOUNT_HEADER_FILTERS: Partial<Record<string, HeaderFilterSpec<CuentaBancaria>>> = {
  alias: { type: "boolean", filterLabel: "estatus", get: (r) => r.activo, yes: "Activo", no: "Inactivo" },
  banco: { type: "distinct", get: (r) => r.banco, label: getBancoLabel },
  moneda_codigo: { type: "distinct", get: (r) => r.moneda, label: getMonedaLabel },
};
