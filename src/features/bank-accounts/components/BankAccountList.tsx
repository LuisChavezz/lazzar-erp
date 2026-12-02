"use client";

import { useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { DataTable, type DataTableHandle } from "@/src/components/DataTable";
import { Button } from "@/src/components/Button";
import { MainDialog } from "@/src/components/MainDialog";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { BancosIcon } from "@/src/components/Icons";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { useActivoToggleDialog } from "@/src/hooks/useActivoToggleDialog";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { useListExport } from "@/src/hooks/useListExport";
import { DIALOG_WIDTH_SECTIONED_FORM } from "@/src/constants/dialogWidths";
import { getFinanceWriteState } from "@/src/utils/financeWrite";
import { listErrorMessage } from "@/src/utils/listErrorMessage";
import { BANK_ACCOUNT_HEADER_FILTERS, getBankAccountLabel, getColumns } from "./BankAccountColumns";
import { BankAccountSummaryDialog } from "./BankAccountSummaryDialog";
import { CuentaBancaria } from "../interfaces/bank-account.interface";
import BankAccountForm from "./BankAccountForm";
import { useBankAccountList } from "../hooks/useBankAccounts";
import { useToggleBankAccountActivo } from "../hooks/useToggleBankAccountActivo";
import {
  BankAccountRowActionsProvider,
  usePendingBankAccountIds,
} from "../hooks/useBankAccountRowActions";
import { BANK_ACCOUNT_EXPORT_COLUMNS } from "../utils/bankAccountExport";
import { BANK_ACCOUNT_STALE_MESSAGES } from "../utils/bankAccountStaleMessages";

/**
 * Cuentas bancarias con el formato de Facturación (EC-1011). El endpoint
 * devuelve un arreglo plano: los filtros de estatus, banco y moneda son de
 * encabezado y, como la búsqueda, el orden y la página, se resuelven en memoria.
 * El saldo va en la moneda de cada cuenta (`amountColumn`).
 */
export default function BankAccountList() {
  // Escribir es `FINANCE_WRITE_PERMISSION` (EC-733); leer el catálogo, no.
  const { data: session, status: sessionStatus } = useSession();
  const { canWrite } = getFinanceWriteState(session?.user, sessionStatus);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedAccount, setSelectedAccount] = useState<CuentaBancaria | null>(null);
  // Sin permiso el diálogo de alta/edición no se monta. Si el permiso se pierde
  // con el diálogo abierto, su estado se limpia aquí (en render, patrón de estado
  // derivado): si no, reaparecería solo, con el registro anterior, al volver.
  if (!canWrite && (isDialogOpen || selectedAccount !== null)) {
    setIsDialogOpen(false);
    setSelectedAccount(null);
  }
  // Copia del registro al ABRIR y `key` por apertura (`useDialogSession`).
  const formSession = useDialogSession(isDialogOpen, selectedAccount);
  // Candado del envío (ver `useBankAccountForm`): el diálogo no se cierra (X,
  // Cerrar, Esc) a media petición; reabrirlo podría registrar la cuenta dos veces.
  const formSubmitLockRef = useRef(false);
  // Estado de los diálogos de fila EN LA VISTA y no en la celda: una celda se
  // desmonta al ordenar, filtrar o paginar, y alternar `activo` con el resumen
  // o la confirmación abiertos puede sacar la fila de la vista filtrada — el
  // diálogo se cerraría solo a media consulta.
  const [openSummaryId, setOpenSummaryId] = useState<number | null>(null);

  const { bankAccounts, hasLoaded, isLoading, isFetching, isInitialError, error, refetch } =
    useBankAccountList();
  const { mutateAsync: toggleActivoAsync, isPending: isTogglePending } = useToggleBankAccountActivo();
  const busyIds = usePendingBankAccountIds();

  // Confirmación de activar/desactivar, resuelta contra el listado COMPLETO:
  // sobrevive a que la fila salga de la vista filtrada (ver `useActivoToggleDialog`).
  const toggle = useActivoToggleDialog({
    rows: bankAccounts,
    busyIds,
    isPending: isTogglePending,
    resource: "bank-account",
    messages: BANK_ACCOUNT_STALE_MESSAGES,
  });
  // Copia del registro al abrir: estrecha el tipo dentro de los callbacks del diálogo.
  const toggleSnapshot = toggle.snapshot;

  const handleEdit = (cuenta: CuentaBancaria) => {
    setSelectedAccount(cuenta);
    setIsDialogOpen(true);
  };

  const handleNew = () => {
    setSelectedAccount(null);
    setIsDialogOpen(true);
  };

  // No dependen de nada: callbacks y "en vuelo" llegan al menú por
  // `BankAccountRowActionsProvider`, así una acción no remonta las celdas. Las
  // opciones del filtro de banco salen de las filas (ver
  // `BANK_ACCOUNT_HEADER_FILTERS`).
  const columns = withHeaderFilters(getColumns(), bankAccounts, BANK_ACCOUNT_HEADER_FILTERS);

  // Excel/PDF: EXACTAMENTE las filas que deja ver la tabla (filtros de
  // encabezado, búsqueda y orden), solo con el listado cargado.
  const tableRef = useRef<DataTableHandle<CuentaBancaria>>(null);
  const { exportCsv, exportPdf } = useListExport({
    getRows: () => {
      if (!hasLoaded) {
        throw new Error("Las cuentas bancarias aún se están cargando. Intenta de nuevo.");
      }
      return tableRef.current?.getFilteredRows() ?? [];
    },
    columns: BANK_ACCOUNT_EXPORT_COLUMNS,
    title: "Cuentas bancarias",
    brand: "ERP LAZZAR · Finanzas",
    fileName: "cuentas-bancarias",
    summary: (rows) => `${rows.length} cuenta${rows.length === 1 ? "" : "s"}`,
  });

  // ── Diálogos de fila, resueltos contra el listado COMPLETO ────────────────
  // La cuenta del resumen se busca contra el arreglo que esta vista ya tiene: el
  // diálogo no vuelve a suscribirse al listado solo para localizar un renglón.
  const summaryAccount =
    openSummaryId !== null
      ? bankAccounts.find((cuenta) => cuenta.id === openSummaryId) ?? null
      : null;

  // El id NO puede sobrevivir a la desaparición de su renglón. El DELETE del
  // backend es real y alcanzable fuera de esta pantalla, así que la cuenta puede
  // irse del payload con el resumen abierto: sin esto el diálogo se desmontaba
  // pero `openSummaryId` seguía apuntando al id, y cualquier refetch posterior
  // que devolviera la fila volvía a abrir el diálogo solo, encima de lo que el
  // usuario estuviera haciendo. Se ajusta en RENDER (patrón de "estado derivado"
  // de React, re-render inmediato sin pintar) y no en un efecto, que además
  // dispararía `react-hooks/set-state-in-effect`.
  if (openSummaryId !== null && summaryAccount === null) {
    setOpenSummaryId(null);
  }

  // `DataTable` se monta SIEMPRE: recibe `isLoading`/`isError` y alterna solo su
  // cuerpo, de modo que el toolbar —búsqueda, filtros, refrescar, columnas y el
  // botón "+ Nueva Cuenta", si hay permiso— sigue disponible durante la carga y
  // ante un error. Leer el listado no exige el permiso de escritura; el alta,
  // la edición y activar/desactivar sí (`FINANCE_WRITE_PERMISSION`, EC-711).
  return (
    <BankAccountRowActionsProvider
      value={{
        onViewSummary: (cuenta) => setOpenSummaryId(cuenta.id),
        onEdit: handleEdit,
        onToggleActivo: toggle.request,
        busyIds,
      }}
    >
      <div className="flex flex-col space-y-6">
        {/* Alto FIJO: la página hace scroll. */}
        <div className="h-[44rem] flex flex-col">
          <DataTable
            ref={tableRef}
            columns={columns}
            data={bankAccounts}
            searchPlaceholder="Buscar alias, banco, titular o número de cuenta..."
            fillHeight
            onRefetch={refetch}
            isRefetching={isFetching}
            emptyMessage="No hay cuentas bancarias registradas."
            isLoading={isLoading}
            isError={isInitialError}
            errorTitle="Error al cargar las cuentas bancarias"
            errorMessage={listErrorMessage(error, "No se pudo cargar la información.")}
            onErrorRetry={refetch}
            loadingAriaLabel="Cargando cuentas bancarias"
            // Ata la identidad de la fila al id del registro y no a su índice:
            // activar/desactivar cambia `activo`, que es un filtro.
            getRowId={(row) => String(row.id)}
            // Un alta vuelve a la página 1 sin perder orden, búsqueda ni columnas.
            paginationResetKey={bankAccounts.length}
            actionButton={
              <div className="flex items-center gap-2 shrink-0">
                <ListExportButtons
                  subject="cuentas bancarias"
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
                        title={formSession.snapshot ? "Editar Cuenta Bancaria" : "Alta de Cuenta Bancaria"}
                        subtitle={formSession.snapshot ? "Edición de registro" : "Registro Nuevo"}
                        statusColor="emerald"
                        icon={BancosIcon}
                      />
                    }
                    open={isDialogOpen}
                    onOpenChange={(open) => {
                      if (!open && formSubmitLockRef.current) return;
                      setIsDialogOpen(open);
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
                    <BankAccountForm
                      key={formSession.id}
                      onSuccess={() => setIsDialogOpen(false)}
                      accountToEdit={formSession.snapshot}
                      submitLockRef={formSubmitLockRef}
                    />
                  </MainDialog>
                )}
              </div>
            }
          />
        </div>

        {summaryAccount && (
          <BankAccountSummaryDialog
            account={summaryAccount}
            open={true}
            onOpenChange={(open) => {
              if (!open) setOpenSummaryId(null);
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
            title={toggleSnapshot.activo ? "Desactivar Cuenta Bancaria" : "Activar Cuenta Bancaria"}
            description={
              toggleSnapshot.activo
                ? `¿Deseas desactivar la cuenta ${getBankAccountLabel(toggleSnapshot)}? Su información y sus movimientos se conservan, y seguirá visible en el listado con estatus Inactivo.`
                : `¿Deseas activar la cuenta ${getBankAccountLabel(toggleSnapshot)}? Volverá a estar disponible para su uso.`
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
    </BankAccountRowActionsProvider>
  );
}
