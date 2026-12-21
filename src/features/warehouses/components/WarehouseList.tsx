import { useMemo, useState, useCallback } from "react";
import { DataTable } from "../../../components/DataTable";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { Button } from "../../../components/Button";
import { getColumns } from "./WarehouseColumns";
import { MainDialog } from "../../../components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { Warehouse } from "../interfaces/warehouse.interface";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { useSession } from "next-auth/react";
import { hasPermission } from "@/src/utils/permissions";
import WarehouseForm from "./WarehouseForm";
import { useWarehouses } from "../hooks/useWarehouses";
import { useCompanyBranches } from "@/src/features/branches/hooks/useCompanyBranches";
import { useSessionCompanyId } from "@/src/features/workspace/hooks/useSessionCompany";

export default function WarehouseList() {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedWarehouse, setSelectedWarehouse] = useState<Warehouse | null>(null);
  // Cada apertura monta un formulario nuevo con el almacén como estaba al abrir.
  const dialogSession = useDialogSession(isDialogOpen, selectedWarehouse);
  const { data: warehouses, isLoading, isInitialError, error } = useWarehouses();
  // Sucursales del usuario en la empresa de la sesión, para nombrar la columna.
  const { branches: availableBranches } = useCompanyBranches(useSessionCompanyId());
  const { data: session } = useSession();
  // `hasPermission` ya cortocircuita para el rol admin, así que sustituye al
  // chequeo manual que vivía aquí. El alta usa su propio código
  // (C-CONFIGURACION), no el de edición.
  const canCreate = hasPermission("C-CONFIGURACION", session?.user);
  const canEdit = hasPermission("E-CONFIGURACION", session?.user);
  const canDelete = hasPermission("D-CONFIGURACION", session?.user);

  const handleEdit = useCallback((warehouse: Warehouse) => {
    setSelectedWarehouse(warehouse);
    setIsDialogOpen(true);
  }, [setSelectedWarehouse, setIsDialogOpen]);

  const handleNew = () => {
    setSelectedWarehouse(null);
    setIsDialogOpen(true);
  };

  const columns = useMemo(
    () => getColumns(handleEdit, { canEdit, canDelete }, availableBranches),
    [handleEdit, canEdit, canDelete, availableBranches]
  );

  return (
    <DataTable
      columns={columns}
      data={warehouses ?? []}
      searchPlaceholder="Buscar almacén..."
      isLoading={isLoading}
      isError={isInitialError}
      errorTitle="Error al cargar almacenes"
      errorMessage={extractErrorMessage(error, "No se pudo cargar la información.")}
      loadingAriaLabel="Cargando almacenes"
      actionButton={
        // El diálogo es DUAL (alta y edición: lo abre `handleEdit` por `open`,
        // sin pasar por el trigger), así que se monta también con solo permiso
        // de edición; lo que se oculta sin `canCreate` es el botón de alta.
        canCreate || canEdit ? (
          <MainDialog
            title={
              <DialogHeader
                title={dialogSession.snapshot ? "Editar Almacén" : "Alta de Almacén"}
                subtitle={dialogSession.snapshot ? "Edición de registro" : "Registro Nuevo"}
                statusColor="emerald"
              />
            }
            open={isDialogOpen}
            onOpenChange={setIsDialogOpen}
            maxWidth="1000px"
            trigger={
              canCreate ? (
                <Button
                  variant="primary"
                  rounded="full"
                  onClick={handleNew}
                  className="hover:scale-105 active:scale-95"
                >
                  + Nuevo Almacén
                </Button>
              ) : undefined
            }
          >
            <WarehouseForm
              key={dialogSession.id}
              onSuccess={() => setIsDialogOpen(false)}
              warehouseToEdit={dialogSession.snapshot}
            />
          </MainDialog>
        ) : null
      }
    />
  );
}
