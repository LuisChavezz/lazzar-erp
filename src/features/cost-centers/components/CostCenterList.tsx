"use client";

import { useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { DataTable, type DataTableHandle } from "@/src/components/DataTable";
import { Button } from "@/src/components/Button";
import { MainDialog } from "@/src/components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { CentrosCostoIcon } from "@/src/components/Icons";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { useActivoToggleDialog } from "@/src/hooks/useActivoToggleDialog";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { useListExport } from "@/src/hooks/useListExport";
import { DIALOG_WIDTH_SECTIONED_FORM } from "@/src/constants/dialogWidths";
import { getFinanceWriteState } from "@/src/utils/financeWrite";
import { listErrorMessage } from "@/src/utils/listErrorMessage";
import type { CostCenter } from "../interfaces/cost-center.interface";
import { useCostCenterList } from "../hooks/useCostCenters";
import { useToggleCostCenterActivo } from "../hooks/useToggleCostCenterActivo";
import {
  CostCenterRowActionsProvider,
  usePendingCostCenterIds,
} from "../hooks/useCostCenterRowActions";
import { COST_CENTER_EXPORT_COLUMNS } from "../utils/costCenterExport";
import { COST_CENTER_STALE_MESSAGES } from "../utils/costCenterStaleMessages";
import { COST_CENTER_HEADER_FILTERS, getColumns, getCostCenterLabel } from "./CostCenterColumns";
import { CostCenterDetailDialog } from "./CostCenterDetailDialog";
import CostCenterForm from "./CostCenterForm";

/**
 * Catálogo de centros de costo con el formato de Facturación (EC-1011). El
 * endpoint devuelve un arreglo plano: el filtro de estatus es de encabezado y,
 * como la búsqueda, el orden y la página, se resuelve en memoria.
 */
export default function CostCenterList() {
  // Escribir es `FINANCE_WRITE_PERMISSION` (EC-733); leer el catálogo, no.
  const { data: session, status: sessionStatus } = useSession();
  const { canWrite } = getFinanceWriteState(session?.user, sessionStatus);
  // Sin parámetros: el catálogo COMPLETO, con los dados de baja incluidos. Es
  // una entrada de caché distinta de la de la póliza, que sí filtra por
  // `activo` (ver `useCostCenters`).
  const { centrosCosto, hasLoaded, isLoading, isFetching, isInitialError, error, refetch } =
    useCostCenterList();

  // Estado de TODOS los diálogos en la vista, nunca en la celda: una celda se
  // desmonta al ordenar, filtrar o paginar, y dar de baja cambia `activo`, que
  // es justo el filtro de la tabla.
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<CostCenter | null>(null);
  // Sin permiso el diálogo de alta/edición no se monta. Si el permiso se pierde
  // con el diálogo abierto, su estado se limpia aquí (en render, patrón de estado
  // derivado): si no, reaparecería solo, con el registro anterior, al volver.
  if (!canWrite && (isFormOpen || editTarget !== null)) {
    setIsFormOpen(false);
    setEditTarget(null);
  }
  // Copia del registro al ABRIR y `key` por apertura (`useDialogSession`).
  const formSession = useDialogSession(isFormOpen, editTarget);
  // Candado del envío (ver `useCostCenterForm`): el diálogo no se cierra (X,
  // Cerrar, Esc) a media petición; reabrirlo podría registrar el centro dos veces.
  const formSubmitLockRef = useRef(false);
  const [openDetailId, setOpenDetailId] = useState<number | null>(null);

  const { mutateAsync: toggleActivoAsync, isPending: isTogglePending } = useToggleCostCenterActivo();
  const busyIds = usePendingCostCenterIds();

  // Confirmación de activar/desactivar, resuelta contra el listado COMPLETO:
  // sobrevive a que la fila salga de la vista filtrada (ver `useActivoToggleDialog`).
  const toggle = useActivoToggleDialog({
    rows: centrosCosto,
    busyIds,
    isPending: isTogglePending,
    resource: "cost-center",
    messages: COST_CENTER_STALE_MESSAGES,
  });
  // Copia del registro al abrir: estrecha el tipo dentro de los callbacks del diálogo.
  const toggleSnapshot = toggle.snapshot;

  const handleEdit = (centro: CostCenter) => {
    setEditTarget(centro);
    setIsFormOpen(true);
  };

  const handleNew = () => {
    setEditTarget(null);
    setIsFormOpen(true);
  };

  // No dependen de nada: callbacks y "en vuelo" llegan al menú por
  // `CostCenterRowActionsProvider`, así una acción no remonta las celdas.
  const columns = withHeaderFilters(getColumns(), centrosCosto, COST_CENTER_HEADER_FILTERS);

  // Excel/PDF: EXACTAMENTE las filas que deja ver la tabla (filtro de estatus,
  // búsqueda y orden), solo con el listado cargado.
  const tableRef = useRef<DataTableHandle<CostCenter>>(null);
  const { exportCsv, exportPdf } = useListExport({
    getRows: () => {
      if (!hasLoaded) {
        throw new Error("Los centros de costo aún se están cargando. Intenta de nuevo.");
      }
      return tableRef.current?.getFilteredRows() ?? [];
    },
    columns: COST_CENTER_EXPORT_COLUMNS,
    title: "Centros de costo",
    brand: "ERP LAZZAR · Finanzas",
    fileName: "centros-de-costo",
    summary: (rows) => `${rows.length} centro${rows.length === 1 ? "" : "s"} de costo`,
  });

  // ── Diálogos de fila, resueltos contra el listado COMPLETO ────────────────
  // Sobreviven a que la fila salga de la vista filtrada —p. ej. dar de baja con
  // el filtro "Activo" puesto— y muestran el valor nuevo tras el refetch. Sin
  // fetch propio: listado y detalle comparten serializer.
  const detailCentro =
    openDetailId !== null
      ? centrosCosto.find((centro) => centro.id === openDetailId) ?? null
      : null;

  // Si el centro desaparece del payload, el id no puede quedar colgado (un
  // refetch posterior reabriría el diálogo solo). Ajuste en RENDER, no en un
  // efecto (`react-hooks/set-state-in-effect`).
  if (openDetailId !== null && detailCentro === null) setOpenDetailId(null);

  // `DataTable` se monta SIEMPRE: recibe `isLoading`/`isError` y alterna solo su
  // cuerpo, de modo que el toolbar —búsqueda, filtros, refrescar, columnas y el
  // botón de alta— sigue disponible durante la carga y ante un error.
  return (
    <CostCenterRowActionsProvider
      value={{
        onViewDetail: (centro) => setOpenDetailId(centro.id),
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
          data={centrosCosto}
          searchPlaceholder="Buscar por código, nombre o descripción..."
          fillHeight
          onRefetch={refetch}
          isRefetching={isFetching}
          emptyMessage="No hay centros de costo registrados."
          isLoading={isLoading}
          isError={isInitialError}
          errorTitle="Error al cargar los centros de costo"
          errorMessage={listErrorMessage(error, "No se pudo cargar la información.")}
          onErrorRetry={refetch}
          loadingAriaLabel="Cargando los centros de costo"
          // Ata la identidad de la fila al id del registro y no a su índice:
          // dar de baja cambia `activo`, que es un filtro.
          getRowId={(row) => String(row.id)}
          // Un alta vuelve a la página 1 sin perder orden, búsqueda ni columnas.
          paginationResetKey={centrosCosto.length}
          actionButton={
            <div className="flex items-center gap-2 shrink-0">
              <ListExportButtons
                subject="centros de costo"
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
                      title={
                        formSession.snapshot ? "Editar Centro de Costo" : "Alta de Centro de Costo"
                      }
                      subtitle={
                        formSession.snapshot
                          ? "Edición de registro del catálogo"
                          : "Registro nuevo en el catálogo"
                      }
                      statusColor="indigo"
                      icon={CentrosCostoIcon}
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
                      + Nuevo Centro
                    </Button>
                  }
                >
                  {/* `key` por apertura: cada alta o edición REMONTA el formulario,
                      así que sus valores iniciales se leen de cero. */}
                  <CostCenterForm
                    key={formSession.id}
                    centroToEdit={formSession.snapshot}
                    onSuccess={() => setIsFormOpen(false)}
                    submitLockRef={formSubmitLockRef}
                  />
                </MainDialog>
              )}
            </div>
          }
        />

        {detailCentro && (
          <CostCenterDetailDialog
            centro={detailCentro}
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
              toggleSnapshot.activo
                ? "Dar de Baja Centro de Costo"
                : "Reactivar Centro de Costo"
            }
            description={
              toggleSnapshot.activo
                ? `¿Deseas dar de baja el centro de costo ${getCostCenterLabel(toggleSnapshot)}? Su información se conserva y seguirá visible en el listado con estatus Inactivo, pero dejará de ofrecerse al capturar una póliza.`
                : // El código solo es único entre los ACTIVOS: mientras estuvo de
                  // baja otro pudo tomarlo, y entonces el backend rechaza la
                  // reactivación. Se avisa aquí y el motivo exacto llega en el
                  // toast de error (ver `useToggleCostCenterActivo`).
                  `¿Deseas reactivar el centro de costo ${getCostCenterLabel(toggleSnapshot)}? Volverá a ofrecerse al capturar una póliza. Si otro centro activo ya usa su código, habrá que cambiarlo antes.`
            }
            confirmText={
              toggleSnapshot.activo
                ? toggle.isBusy
                  ? "Dando de baja..."
                  : "Dar de baja"
                : toggle.isBusy
                  ? "Reactivando..."
                  : "Reactivar"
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
    </CostCenterRowActionsProvider>
  );
}
