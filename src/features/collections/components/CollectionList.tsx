"use client";

import { useEffect, useRef, useState } from "react";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import { DataTable } from "@/src/components/DataTable";
import { Button } from "@/src/components/Button";
import { MainDialog } from "@/src/components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { ReceiptIcon } from "@/src/components/Icons";
import { DIALOG_WIDTH_SECTIONED_FORM } from "@/src/constants/dialogWidths";
import { useDialogRecord } from "@/src/hooks/useDialogRecord";
import { hasPermission } from "@/src/utils/permissions";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { getCollectionColumns, getCollectionHeaderFilters } from "./CollectionColumns";
import { CollectionDetailDialog } from "./CollectionDetailDialog";
import { CreateCobroForm } from "./CreateCobroForm";
import { CobroRepStampDialog } from "./CobroRepStampDialog";
import { CobroRepCancelDialog } from "./CobroRepCancelDialog";
import { FINANCE_WRITE_PERMISSION } from "@/src/constants/financePermissions";
import {
  COBRO_DIALOG_TOAST_ID,
  cobroDetailKey,
  cobroDetailOptions,
} from "../hooks/cobroDetailOptions";
import { refreshCobroLists } from "../hooks/cobroQueryCache";
import { useCobroWritePending } from "../hooks/useCobroWritePending";
import { CollectionRowActionsProvider } from "../hooks/useCollectionRowActions";
import { canStampCobroRep } from "../utils/cobroRepStamping";
import { canOfferCobroCancel } from "../utils/cobroCancellation";
import { canCancelCobroRep } from "../utils/cobroRepCancellation";
import { CollectionCancelDialog } from "./CollectionCancelDialog";
import { CobroDraftEditDialog } from "./CobroDraftEditDialog";
import { CobroDraftApplyDialog } from "./CobroDraftApplyDialog";
import { CobroDraftDeleteDialog } from "./CobroDraftDeleteDialog";
import { canManageCobroDraft, isDeletableCobroDraft } from "../utils/cobroDraft";
import { useCobros } from "../hooks/useCobros";
import { cobroLabel, toCobroRow, type CobroRow } from "../utils/collection.utils";

/** Confirmaciones y formularios sobre UN cobro; a lo más uno abierto. */
type CobroActionType = "stamp-rep" | "cancel-rep" | "cancel" | "edit" | "apply" | "delete";

export function CollectionList() {
  const queryClient = useQueryClient();
  const { cobros, dataUpdatedAt, isLoading, isFetching, isInitialError, error, refetch } =
    useCobros();
  // Ver la lista exige `R-CONTABILIDAD-CXC` o `R-CONTABILIDAD` (lo aplica `proxy.ts`); registrar un
  // cobro exige además el permiso que valida el backend. `hasPermission` deja
  // pasar a `role === "admin"`.
  const { data: session } = useSession();
  const canCreate = hasPermission(FINANCE_WRITE_PERMISSION, session?.user);
  const [isFormOpen, setIsFormOpen] = useState(false);
  // Candado del alta (ver `useCreateCobroForm`): se toma al enviar, ANTES de la
  // validación, así que el diálogo no se cierra (Cerrar, X, Esc) desde el primer
  // frame; cerrarlo a medias escondería su resultado. Se lee en el handler.
  const createSubmitLockRef = useRef(false);

  // La moneda de cada cobro (la de su cuenta bancaria, que llega con el cobro)
  // se resuelve UNA vez aquí, no en cada celda.
  const rows = cobros.map(toCobroRow);

  // Estado de los diálogos en la VISTA, no en la celda: una celda se desmonta al
  // ordenar, filtrar o paginar, y el estatus del cobro (uno de los filtros)
  // cambia con sus acciones. La acción se abre desde el detalle, que queda
  // debajo; "Timbrar REP", también desde el menú de la fila.
  const [openDetailId, setOpenDetailId] = useState<number | null>(null);
  const [action, setAction] = useState<{ type: CobroActionType; id: number } | null>(null);

  // El cobro del diálogo abierto. Su estado sale de su detalle
  // (`cobroDetailOptions`); la fila solo lo abre al instante. Va el `Cobro` tal
  // cual, y lo derivado se calcula después (ver `toCobroRow`).
  const dialogId = openDetailId ?? action?.id ?? null;
  const { record, isGone } = useDialogRecord(dialogId, {
    options: cobroDetailOptions(dialogId),
    row: cobros.find((cobro) => cobro.id === dialogId),
    rowUpdatedAt: dataUpdatedAt,
    toastId: COBRO_DIALOG_TOAST_ID,
  });
  const dialogCobro = record ? toCobroRow(record) : null;
  const detailCobro = openDetailId !== null ? dialogCobro : null;

  /** Cierra todos los diálogos de un cobro que ya no existe. */
  const closeDialogsOf = (id: number) => {
    setOpenDetailId((current) => (current === id ? null : current));
    setAction((current) => (current?.id === id ? null : current));
  };

  // Los diálogos solo se cierran solos con un `404` de la lectura de esta
  // apertura o al eliminar el borrador (`onDeleted`); que las listas no traigan
  // el cobro no dice que ya no exista. Con una escritura en curso, el `404`
  // espera: cerrar perdería el formulario o escondería su resultado. Al terminar
  // se relee, y decide esa lectura. Se ajusta en RENDER (estado derivado) y no en
  // un efecto, que dispararía `react-hooks/set-state-in-effect`.
  const isWriting = useCobroWritePending(dialogId);
  const isRereading = useIsFetching({ queryKey: cobroDetailKey(dialogId), exact: true }) > 0;
  const [goneCobro, setGoneCobro] = useState<{ label: string } | null>(null);
  if (isGone && !isWriting && !isRereading && dialogId !== null) {
    setGoneCobro({ label: cobroLabel(record ?? { id: dialogId, folio: null }) });
    closeDialogsOf(dialogId);
  }
  // Se dice por qué se cerró, y la fila sale de las listas.
  useEffect(() => {
    if (!goneCobro) return;
    toast.error(`El cobro ${goneCobro.label} ya no existe o no tienes acceso a él.`, {
      id: "cobro-gone",
    });
    void refreshCobroLists(queryClient);
  }, [goneCobro, queryClient]);

  /** Props comunes del diálogo de una acción; cada uno toma su copia al abrir. */
  const actionDialogProps = (type: CobroActionType) => {
    const open = action?.type === type;
    return {
      cobro: open ? dialogCobro : null,
      open,
      onOpenChange: (next: boolean) => {
        if (!next) setAction((current) => (current?.type === type ? null : current));
      },
    };
  };

  // Columnas estáticas; las opciones de los filtros se arman con el listado
  // completo.
  const columns = withHeaderFilters(getCollectionColumns(), rows, getCollectionHeaderFilters());

  // Callbacks y "Timbrar REP" (que depende de la sesión) van por contexto para
  // que las columnas no cambien (y las celdas no se remonten) cuando la sesión
  // se resuelve.
  const rowActions = {
    onViewDetail: (cobro: CobroRow) => setOpenDetailId(cobro.id),
    canStampRep: (cobro: CobroRow) => canStampCobroRep(cobro, session?.user),
    onStampRep: (id: number) => setAction({ type: "stamp-rep", id }),
  };

  const openAction = (type: CobroActionType) => {
    if (openDetailId !== null) setAction({ type, id: openDetailId });
  };

  // Acciones de borrador del detalle: un borrador sin folio se ELIMINA (no deja
  // hueco en la serie); con folio, o aplicado, se cancela.
  const canManageDraft = detailCobro !== null && canManageCobroDraft(detailCobro, session?.user);
  const isDeletableDraft = detailCobro !== null && isDeletableCobroDraft(detailCobro);

  // `DataTable` se monta SIEMPRE: recibe `isLoading`/`isError` y alterna solo su
  // cuerpo, de modo que el toolbar (búsqueda, filtros, refrescar, columnas y el
  // botón "+ Nuevo cobro" en `actionButton`) sigue disponible durante la carga y
  // ante un error.
  return (
    <CollectionRowActionsProvider value={rowActions}>
      <DataTable
        columns={columns}
        data={rows}
        searchPlaceholder="Buscar por folio, cliente, referencia o cuenta..."
        onRefetch={refetch}
        isRefetching={isFetching}
        emptyMessage="No hay cobros registrados."
        isLoading={isLoading}
        isError={isInitialError}
        errorTitle="Error al cargar los cobros"
        errorMessage={extractErrorMessage(error, "No se pudo cargar la información.")}
        onErrorRetry={refetch}
        loadingAriaLabel="Cargando cobros"
        getRowId={(row) => String(row.id)}
        // Un alta nueva aparece tras invalidar; sin esto, quien esté en la
        // página 2 no vería el cobro que acaba de registrar.
        paginationResetKey={rows.length}
        actionButton={
          canCreate ? (
            <MainDialog
              title={
                <DialogHeader
                  title="Registrar Cobro"
                  subtitle="Aplicación contra cuentas por cobrar"
                  statusColor="emerald"
                  icon={ReceiptIcon}
                />
              }
              open={isFormOpen}
              onOpenChange={(open) => {
                if (!open && createSubmitLockRef.current) return;
                setIsFormOpen(open);
              }}
              maxWidth={DIALOG_WIDTH_SECTIONED_FORM}
              trigger={
                <Button variant="primary" rounded="full" className="hover:scale-105 active:scale-95">
                  + Nuevo cobro
                </Button>
              }
            >
              {/* Montado solo con el diálogo abierto: los catálogos se piden bajo
                  demanda y cada alta arranca limpia. */}
              {isFormOpen && (
                <CreateCobroForm onSuccess={() => setIsFormOpen(false)} submitLockRef={createSubmitLockRef} />
              )}
            </MainDialog>
          ) : undefined
        }
      />

      {detailCobro && (
        <CollectionDetailDialog
          cobro={detailCobro}
          open={true}
          onOpenChange={(open) => {
            if (!open) setOpenDetailId(null);
          }}
          onStampRep={
            canStampCobroRep(detailCobro, session?.user) ? () => openAction("stamp-rep") : undefined
          }
          onCancelRep={
            canCancelCobroRep(detailCobro, session?.user) ? () => openAction("cancel-rep") : undefined
          }
          onCancel={
            canOfferCobroCancel(detailCobro, session?.user) && !isDeletableDraft
              ? () => openAction("cancel")
              : undefined
          }
          onEdit={canManageDraft ? () => openAction("edit") : undefined}
          onApply={canManageDraft ? () => openAction("apply") : undefined}
          onDelete={canManageDraft && isDeletableDraft ? () => openAction("delete") : undefined}
        />
      )}

      {/* Montados siempre: la copia de `useDialogSession` sobrevive a la
          animación de cierre y a que el cobro se relea o desaparezca. */}
      <CobroRepStampDialog {...actionDialogProps("stamp-rep")} />
      <CobroRepCancelDialog {...actionDialogProps("cancel-rep")} />
      <CobroDraftEditDialog {...actionDialogProps("edit")} />
      <CobroDraftApplyDialog {...actionDialogProps("apply")} />
      <CobroDraftDeleteDialog {...actionDialogProps("delete")} onDeleted={closeDialogsOf} />
      <CollectionCancelDialog {...actionDialogProps("cancel")} />
    </CollectionRowActionsProvider>
  );
}
