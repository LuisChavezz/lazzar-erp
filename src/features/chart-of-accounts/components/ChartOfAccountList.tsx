"use client";

import { useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { DataTable, type DataTableHandle } from "@/src/components/DataTable";
import { Button } from "@/src/components/Button";
import { MainDialog } from "@/src/components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { PlanCuentasIcon } from "@/src/components/Icons";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { useActivoToggleDialog } from "@/src/hooks/useActivoToggleDialog";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { useListExport } from "@/src/hooks/useListExport";
import { DIALOG_WIDTH_SECTIONED_FORM } from "@/src/constants/dialogWidths";
import { getFinanceWriteState } from "@/src/utils/financeWrite";
import { listErrorMessage } from "@/src/utils/listErrorMessage";
import type { CuentaContable } from "../interfaces/chart-of-account.interface";
import { useChartOfAccountList } from "../hooks/useChartOfAccounts";
import { useToggleChartOfAccountActivo } from "../hooks/useToggleChartOfAccountActivo";
import {
  ChartOfAccountRowActionsProvider,
  usePendingChartOfAccountIds,
} from "../hooks/useChartOfAccountRowActions";
import { CHART_OF_ACCOUNT_EXPORT_COLUMNS } from "../utils/chartOfAccountExport";
import { CHART_OF_ACCOUNT_STALE_MESSAGES } from "../utils/chartOfAccountStaleMessages";
import {
  CHART_OF_ACCOUNT_HEADER_FILTERS,
  getChartOfAccountLabel,
  getColumns,
} from "./ChartOfAccountColumns";
import { ChartOfAccountDetailDialog } from "./ChartOfAccountDetailDialog";
import ChartOfAccountForm from "./ChartOfAccountForm";

/**
 * Plan de cuentas con el formato de Facturación (EC-1011). El endpoint devuelve
 * un arreglo plano: los filtros de estatus y tipo son de encabezado y, como la
 * búsqueda, el orden y la página, se resuelven en memoria.
 */
export default function ChartOfAccountList() {
  // Escribir es `FINANCE_WRITE_PERMISSION` (EC-733); leer el catálogo, no.
  const { data: session, status: sessionStatus } = useSession();
  const { canWrite } = getFinanceWriteState(session?.user, sessionStatus);
  const { cuentasContables, hasLoaded, isLoading, isFetching, isInitialError, error, refetch } =
    useChartOfAccountList();

  // Estado de TODOS los diálogos en la vista, nunca en la celda: una celda se
  // desmonta al ordenar, filtrar o paginar, y activar/desactivar cambia `activo`,
  // que es justo uno de los filtros de la tabla.
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<CuentaContable | null>(null);
  // Sin permiso el diálogo de alta/edición no se monta. Si el permiso se pierde
  // con el diálogo abierto, su estado se limpia aquí (en render, patrón de estado
  // derivado): si no, reaparecería solo, con el registro anterior, al volver.
  if (!canWrite && (isFormOpen || editTarget !== null)) {
    setIsFormOpen(false);
    setEditTarget(null);
  }
  // Copia del registro al ABRIR y `key` por apertura (`useDialogSession`).
  const formSession = useDialogSession(isFormOpen, editTarget);
  // Candado del envío (ver `useChartOfAccountForm`): el diálogo no se cierra (X,
  // Cerrar, Esc) a media petición; reabrirlo podría registrar la cuenta dos veces.
  const formSubmitLockRef = useRef(false);
  const [openDetailId, setOpenDetailId] = useState<number | null>(null);

  const { mutateAsync: toggleActivoAsync, isPending: isTogglePending } =
    useToggleChartOfAccountActivo();
  const busyIds = usePendingChartOfAccountIds();

  // Confirmación de activar/desactivar, resuelta contra el listado COMPLETO:
  // sobrevive a que la fila salga de la vista filtrada (ver `useActivoToggleDialog`).
  const toggle = useActivoToggleDialog({
    rows: cuentasContables,
    busyIds,
    isPending: isTogglePending,
    resource: "chart-of-account",
    messages: CHART_OF_ACCOUNT_STALE_MESSAGES,
  });
  // Copia del registro al abrir: estrecha el tipo dentro de los callbacks del diálogo.
  const toggleSnapshot = toggle.snapshot;

  const handleEdit = (cuenta: CuentaContable) => {
    setEditTarget(cuenta);
    setIsFormOpen(true);
  };

  const handleNew = () => {
    setEditTarget(null);
    setIsFormOpen(true);
  };

  // No dependen de nada: callbacks y "en vuelo" llegan al menú por
  // `ChartOfAccountRowActionsProvider`, así una acción no remonta las celdas.
  const columns = withHeaderFilters(
    getColumns(),
    cuentasContables,
    CHART_OF_ACCOUNT_HEADER_FILTERS,
  );

  // Excel/PDF: EXACTAMENTE las filas que deja ver la tabla (filtros de estatus y
  // tipo, búsqueda y orden), solo con el listado cargado.
  const tableRef = useRef<DataTableHandle<CuentaContable>>(null);
  const { exportCsv, exportPdf } = useListExport({
    getRows: () => {
      if (!hasLoaded) {
        throw new Error("El plan de cuentas aún se está cargando. Intenta de nuevo.");
      }
      return tableRef.current?.getFilteredRows() ?? [];
    },
    columns: CHART_OF_ACCOUNT_EXPORT_COLUMNS,
    title: "Plan de cuentas",
    brand: "ERP LAZZAR · Finanzas",
    fileName: "plan-de-cuentas",
    summary: (rows) => `${rows.length} cuenta${rows.length === 1 ? "" : "s"}`,
  });

  // ── Diálogos de fila, resueltos contra el listado COMPLETO ────────────────
  // Sobreviven a que la fila salga de la vista filtrada —p. ej. desactivar con
  // el filtro "Activo" puesto— y muestran el valor nuevo tras el refetch. Sin
  // fetch propio: listado y detalle comparten serializer.
  const detailCuenta =
    openDetailId !== null
      ? cuentasContables.find((cuenta) => cuenta.id === openDetailId) ?? null
      : null;

  // Si la cuenta desaparece del payload, el id no puede quedar colgado (un
  // refetch posterior reabriría el diálogo solo). Ajuste en RENDER, no en un
  // efecto (`react-hooks/set-state-in-effect`).
  if (openDetailId !== null && detailCuenta === null) setOpenDetailId(null);

  // `DataTable` se monta SIEMPRE: recibe `isLoading`/`isError` y alterna solo su
  // cuerpo, de modo que el toolbar —búsqueda, filtros, refrescar, columnas y el
  // botón de alta— sigue disponible durante la carga y ante un error.
  return (
    <ChartOfAccountRowActionsProvider
      value={{
        onViewDetail: (cuenta) => setOpenDetailId(cuenta.id),
        onEdit: handleEdit,
        onToggleActivo: toggle.request,
        busyIds,
      }}
    >
      {/* Alto FIJO: la página hace scroll. */}
      <div className="h-[44rem] flex flex-col">
        <DataTable
          ref={tableRef}
          columns={columns}
          data={cuentasContables}
          searchPlaceholder="Buscar por código o nombre de cuenta..."
          fillHeight
          onRefetch={refetch}
          isRefetching={isFetching}
          emptyMessage="No hay cuentas contables registradas."
          isLoading={isLoading}
          isError={isInitialError}
          errorTitle="Error al cargar el plan de cuentas"
          errorMessage={listErrorMessage(error, "No se pudo cargar la información.")}
          onErrorRetry={refetch}
          loadingAriaLabel="Cargando el plan de cuentas"
          // Ata la identidad de la fila al id del registro y no a su índice:
          // activar/desactivar cambia `activo`, que es un filtro.
          getRowId={(row) => String(row.id)}
          // Un alta vuelve a la página 1 sin perder orden, búsqueda ni columnas.
          paginationResetKey={cuentasContables.length}
          actionButton={
            <div className="flex items-center gap-2 shrink-0">
              <ListExportButtons
                subject="cuentas contables"
                disabled={!hasLoaded}
                onExcel={() => void exportCsv()}
                onPdf={() => void exportPdf()}
              />
              {/* Sin permiso de escritura se oculta el alta y, con ella, el
                  diálogo: "Editar" tampoco se ofrece en el menú de la fila. */}
              {canWrite && (
                <MainDialog
                  title={
                    <DialogHeader
                      title={formSession.snapshot ? "Editar Cuenta Contable" : "Alta de Cuenta Contable"}
                      subtitle={
                        formSession.snapshot
                          ? "Edición de registro del catálogo"
                          : "Registro nuevo en el catálogo"
                      }
                      statusColor="indigo"
                      icon={PlanCuentasIcon}
                    />
                  }
                  open={isFormOpen}
                  onOpenChange={(open) => {
                    if (!open && formSubmitLockRef.current) return;
                    setIsFormOpen(open);
                  }}
                  maxWidth={DIALOG_WIDTH_SECTIONED_FORM}
                  trigger={
                    <Button
                      variant="primary"
                      rounded="full"
                      onClick={handleNew}
                      className="hover:scale-105 active:scale-95"
                    >
                      + Nueva Cuenta
                    </Button>
                  }
                >
                  {/* `key` por apertura: cada alta o edición REMONTA el formulario,
                      así que sus valores iniciales se leen de cero. */}
                  <ChartOfAccountForm
                    key={formSession.id}
                    cuentaToEdit={formSession.snapshot}
                    onSuccess={() => setIsFormOpen(false)}
                    submitLockRef={formSubmitLockRef}
                  />
                </MainDialog>
              )}
            </div>
          }
        />

        {detailCuenta && (
          <ChartOfAccountDetailDialog
            cuenta={detailCuenta}
            open={true}
            onOpenChange={(open) => {
              if (!open) setOpenDetailId(null);
            }}
          />
        )}

        {/*
          Montado mientras haya una copia: `open` sale del objetivo, así que al
          cerrarse anima su salida con el texto de la apertura.
        */}
        {toggleSnapshot && (
          <ConfirmDialog
            key={toggle.sessionId}
            open={toggle.open}
            onOpenChange={(open) => {
              if (!open) toggle.close();
            }}
            title={
              toggleSnapshot.activo ? "Desactivar Cuenta Contable" : "Activar Cuenta Contable"
            }
            description={
              toggleSnapshot.activo
                ? `¿Deseas desactivar la cuenta ${getChartOfAccountLabel(toggleSnapshot)}? Su información se conserva y seguirá visible en el listado con estatus Inactivo, pero dejará de ofrecerse al capturar una póliza.`
                : `¿Deseas activar la cuenta ${getChartOfAccountLabel(toggleSnapshot)}? Volverá a estar disponible para su uso.`
            }
            confirmText={
              toggleSnapshot.activo
                ? toggle.isBusy
                  ? "Desactivando..."
                  : "Desactivar"
                : toggle.isBusy
                  ? "Activando..."
                  : "Activar"
            }
            cancelText="Volver"
            closeOnConfirm={false}
            busy={toggle.isBusy}
            onConfirm={() => {
              const id = toggleSnapshot.id;
              if (!toggle.acquire(id)) return;
              toggleActivoAsync({ id, activo: !toggleSnapshot.activo })
                // El hook ya avisó del error con su toast; aquí solo se evita el
                // rechazo no manejado de la promesa.
                .catch(() => {})
                .finally(() => {
                  toggle.release(id);
                  toggle.close();
                });
            }}
            // `ConfirmDialog` usa la paleta de Radix: "green", no "emerald".
            confirmColor={toggleSnapshot.activo ? "amber" : "green"}
          />
        )}
      </div>
    </ChartOfAccountRowActionsProvider>
  );
}
