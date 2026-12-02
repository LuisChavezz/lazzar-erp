import { ColumnDef, createColumnHelper } from "@tanstack/react-table";
import { type ActionMenuItem } from "@/src/components/ActionMenu";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { CONCILIACION_WRITE_PERMISSION_REASON } from "@/src/constants/financePermissions";
import { financeWriteBlock } from "@/src/utils/financeWrite";
import { StatusBadge } from "@/src/components/StatusBadge";
import type { HeaderFilterSpec } from "@/src/components/withHeaderFilters";
import { BanIcon, CheckCircleIcon } from "@/src/components/Icons";
import { optionsFromConfig } from "@/src/utils/columnFilterOptions";
import { amountColumn, compareAmounts } from "@/src/components/amountColumn";
import { formatShortCalendarDate } from "@/src/utils/formatDate";
import { formatMoneyValueOrDash } from "@/src/utils/formatCurrency";
import { CONCILIACION_ESTATUS_CONFIG } from "../constants/conciliacionEstatus";
import { conciliacionCuadra } from "../schemas/bank-reconciliation.schema";
import type { ConciliacionBancaria } from "../interfaces/bank-reconciliation.interface";
import { useConciliacionRowActionsContext } from "../hooks/useConciliacionRowActions";

const columnHelper = createColumnHelper<ConciliacionBancaria>();

/** Texto de la cuenta: su alias, o `Cuenta #N` si no tiene (`alias` es nullable). */
export const getCuentaLabel = (
  conciliacion: Pick<
    ConciliacionBancaria,
    "cuenta_bancaria" | "cuenta_bancaria_alias"
  >,
): string =>
  conciliacion.cuenta_bancaria_alias ||
  `Cuenta #${conciliacion.cuenta_bancaria}`;

/** Periodo como texto ("1 ene 2026 → 31 ene 2026"); "—" en el extremo que falte. */
export const getPeriodoLabel = (
  conciliacion: Pick<ConciliacionBancaria, "fecha_inicio" | "fecha_final">,
): string =>
  `${formatShortCalendarDate(conciliacion.fecha_inicio)} → ${formatShortCalendarDate(conciliacion.fecha_final)}`;

/**
 * Celda de la cuenta: la conciliación NO tiene folio, así que el nombre de su
 * cuenta ES el menú de la fila (`FolioActionMenu`, modo nombre), con "Ver
 * detalle" como primera acción y el estatus debajo. Callbacks y "en vuelo"
 * llegan por contexto (`ConciliacionRowActionsProvider`).
 */
function ConciliacionCuentaCell({
  conciliacion,
}: {
  conciliacion: ConciliacionBancaria;
}) {
  const { onViewDetail, onCerrar, onCancelar, busyIds, write, cancel } =
    useConciliacionRowActionsContext();
  // Una fila con un cierre o una cancelación en vuelo no ofrece otra acción.
  const busy = busyIds.includes(conciliacion.id);
  // Sin permiso de escritura las acciones se muestran deshabilitadas con su
  // motivo (convención de los flujos de Finanzas); manda sobre el del cuadre.
  const writeBlock = financeWriteBlock(
    write,
    CONCILIACION_WRITE_PERMISSION_REASON,
  );
  // Cancelar pide además `CANCELAR-FIN-BANCOS` (EC-950).
  const cancelBlock = financeWriteBlock(cancel, cancel.reason);
  const items: ActionMenuItem[] = [];

  // Solo un `Borrador` se cierra.
  if (conciliacion.estatus === "Borrador") {
    const cuadra = conciliacionCuadra(conciliacion.diferencia);
    items.push({
      label:
        writeBlock.disabled || cuadra
          ? "Cerrar conciliación"
          : "Cerrar conciliación (no cuadra)",
      icon: CheckCircleIcon,
      onSelect: () => onCerrar(conciliacion),
      // El backend rechaza el cierre descuadrado; la acción se ofrece
      // deshabilitada en vez de esconderla, para que se vea que existe y por qué
      // no está disponible todavía.
      disabled: busy || writeBlock.disabled || !cuadra,
      description: writeBlock.description,
    });
  }
  // Se cancela un `Borrador` o una `Cerrada`; cancelar una cerrada regresa sus
  // movimientos a `Pendiente` (nucleo-erp #827). `Cancelada` es terminal.
  if (conciliacion.estatus !== "Cancelada") {
    items.push({
      label: "Cancelar conciliación",
      icon: BanIcon,
      onSelect: () => onCancelar(conciliacion),
      disabled: busy || cancelBlock.disabled,
      description: cancelBlock.description,
    });
  }

  return (
    <FolioActionMenu
      name={getCuentaLabel(conciliacion)}
      detail={{ onSelect: () => onViewDetail(conciliacion) }}
      items={items}
      accent
      status={
        <StatusBadge
          status={conciliacion.estatus}
          config={CONCILIACION_ESTATUS_CONFIG}
        />
      }
    />
  );
}

/**
 * Columnas del listado de conciliaciones bancarias. Callbacks y "en vuelo"
 * llegan al menú por `ConciliacionRowActionsProvider`, así una acción no remonta
 * las celdas.
 *
 * Los diálogos (detalle y las confirmaciones de cerrar y cancelar) viven en
 * `BankReconciliationView`: una celda se desmonta al ordenar, filtrar o paginar,
 * y ambas mutaciones cambian el `estatus`, que es justo uno de los filtros.
 *
 * NO hay acción de eliminar: el backend la acepta sobre un borrador, pero
 * retirar una conciliación es cancelarla —queda el rastro del periodo que se
 * intentó cuadrar— y no destruirla.
 *
 * @param monedaDe Código ISO de la moneda de una cuenta. La fila NO lo trae
 *   (solo el id y el alias de la cuenta), y cada cuenta bancaria tiene su
 *   propia moneda: formatear con el MXN por defecto mentiría sobre una cuenta
 *   en dólares.
 */
export const getColumns = (
  monedaDe: (cuentaBancariaId: number) => string | null,
) => {
  const moneda = (row: ConciliacionBancaria) => monedaDe(row.cuenta_bancaria);
  const columns = [
    // Cuenta (menú de la fila, en azul) con su estatus debajo. Mismo texto en la
    // celda, la búsqueda y el orden (con su `Cuenta #N`).
    columnHelper.accessor((row) => getCuentaLabel(row), {
      id: "cuenta_bancaria_alias",
      header: "Cuenta / Estatus",
      size: 220,
      cell: (info) => (
        <ConciliacionCuentaCell conciliacion={info.row.original} />
      ),
    }),
    // Oculta: mantiene el estatus en la búsqueda global.
    columnHelper.accessor("estatus", {
      header: "Estatus",
      meta: { hiddenByDefault: true },
      cell: (info) => (
        <StatusBadge
          status={info.getValue()}
          config={CONCILIACION_ESTATUS_CONFIG}
        />
      ),
    }),
    // El texto del periodo es lo que se busca; el orden va por las fechas ISO
    // (inicio y luego fin), no por el texto ("1 feb" quedaría antes de "9 ene").
    columnHelper.accessor((row) => getPeriodoLabel(row), {
      id: "periodo",
      header: "Periodo",
      size: 230,
      sortingFn: (a, b) => {
        const key = (row: ConciliacionBancaria) =>
          `${row.fecha_inicio ?? ""}|${row.fecha_final ?? ""}`;
        return key(a.original).localeCompare(key(b.original));
      },
      cell: (info) => (
        <span className="whitespace-nowrap text-[13px] tabular-nums text-slate-700 dark:text-slate-200">
          {info.getValue()}
        </span>
      ),
    }),
    amountColumn<ConciliacionBancaria>({
      id: "saldo_estado_cuenta",
      header: "Estado de cuenta",
      getAmount: (row) => row.saldo_estado_cuenta,
      getCurrency: moneda,
    }),
    amountColumn<ConciliacionBancaria>({
      id: "saldo_libros",
      header: "Libros",
      getAmount: (row) => row.saldo_libros,
      getCurrency: moneda,
    }),
    // La `diferencia` del backend, tal cual: nunca se recalcula con los saldos.
    // En verde si cuadra (con la tolerancia de `cerrar`), en rojo si no.
    columnHelper.accessor((row) => row.diferencia ?? "", {
      id: "diferencia",
      header: "Diferencia",
      size: 130,
      meta: { align: "right" },
      sortingFn: (a, b) =>
        compareAmounts(a.original.diferencia, b.original.diferencia),
      cell: (info) => {
        const conciliacion = info.row.original;
        const cuadra = conciliacionCuadra(conciliacion.diferencia);
        return (
          <span
            className={`text-[13px] tabular-nums font-semibold ${
              cuadra
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-rose-600 dark:text-rose-400"
            }`}
            title={cuadra ? "El periodo cuadra" : "El periodo no cuadra"}
          >
            {formatMoneyValueOrDash(
              conciliacion.diferencia,
              moneda(conciliacion),
            )}
          </span>
        );
      },
    }),
  ] as ColumnDef<ConciliacionBancaria>[];

  return columns;
};

/**
 * Filtros de encabezado (estilo Excel) de esta tabla, para `withHeaderFilters`.
 * La cuenta filtra por `estatus` (su badge), con ficha "Estatus: …": el
 * catálogo completo y, al final, cada valor desconocido de las filas, crudo.
 * Cuenta y periodo NO van aquí: los resuelve el servidor con los controles de
 * arriba de la tabla (la cuenta es obligatoria y el periodo es un solapamiento).
 */
export const CONCILIACION_HEADER_FILTERS: Partial<
  Record<string, HeaderFilterSpec<ConciliacionBancaria>>
> = {
  cuenta_bancaria_alias: {
    type: "options",
    filterLabel: "estatus",
    get: (r) => r.estatus,
    options: optionsFromConfig(CONCILIACION_ESTATUS_CONFIG),
  },
};
