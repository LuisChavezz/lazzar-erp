"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/src/components/Button";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { DataTable } from "@/src/components/DataTable";
import { DialogHeader } from "@/src/components/DialogHeader";
import { DocumentListFilters } from "@/src/components/DocumentListFilters";
import { MainDialog } from "@/src/components/MainDialog";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { hasPermission } from "@/src/utils/permissions";
import { LOCATIONS_KEY } from "../constants/locationsTable";
import { useDeleteLocation } from "../hooks/useDeleteLocation";
import { useLocationsFiltros, useLocationsTable } from "../hooks/useLocationsTable";
import type { Location } from "../interfaces/location.interface";
import { getLocationColumns, locationCoordinates } from "./LocationColumns";
import LocationForm from "./LocationForm";

/**
 * Ubicaciones (Configuración, `?view=locations`) en MODO SERVIDOR (EC-1039):
 * `GET /inventarios/ubicaciones/` con filtros, búsqueda, orden y página
 * resueltos por el backend y guardados en la URL con el prefijo `ubi_`.
 * Estatus y tipo se filtran en el encabezado; el almacén en la barra de
 * arriba, con las opciones de `filtros/`. El nombre del almacén llega en la
 * fila (`almacen_nombre`).
 *
 * El formulario (alta y edición) y la confirmación de baja viven aquí, nunca
 * en la celda.
 */
export default function LocationList() {
  const table = useLocationsTable();
  const queryClient = useQueryClient();
  const filtros = useLocationsFiltros();
  const { mutate: deleteLocation, isPending: isDeleting } = useDeleteLocation();
  const { data: session } = useSession();
  // `hasPermission` ya cortocircuita para el rol admin. El alta usa su propio
  // código (C-CONFIGURACION), no el de edición.
  const canCreate = hasPermission("C-CONFIGURACION", session?.user);
  const canEdit = hasPermission("E-CONFIGURACION", session?.user);
  const canDelete = hasPermission("D-CONFIGURACION", session?.user);

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedLocation, setSelectedLocation] = useState<Location | null>(null);
  // Cada apertura monta un formulario nuevo con la ubicación como estaba al abrir.
  const formSession = useDialogSession(isDialogOpen, selectedLocation);
  const [toDelete, setToDelete] = useState<Location | null>(null);
  // El nombre de la confirmación es el de cuando se ABRIÓ: no se borra mientras
  // el diálogo se anima al cerrar.
  const deleteSession = useDialogSession(toDelete !== null, toDelete);

  const handleEdit = (location: Location) => {
    setSelectedLocation(location);
    setIsDialogOpen(true);
  };

  const handleNew = () => {
    setSelectedLocation(null);
    setIsDialogOpen(true);
  };

  const columns = getLocationColumns({ onEdit: handleEdit, onDelete: setToDelete, canEdit, canDelete });
  const deleting = deleteSession.snapshot;

  return (
    <div className="space-y-3">
      <DocumentListFilters
        tercero={{
          name: "almacen",
          label: "Almacén",
          allLabel: "Todos los almacenes",
          value: table.state.filters.almacen,
          options: (filtros.data?.almacenes ?? []).map((a) => ({
            value: String(a.id),
            label: a.nombre || `Almacén #${a.id}`,
          })),
          isLoading: filtros.isLoading,
          optionsError: filtros.isInitialError ? "No se pudieron cargar los almacenes." : undefined,
          fallbackLabel: (id) => `Almacén #${id}`,
          onChange: (id) => table.setFilter("almacen", id),
        }}
        // La barra limpia SOLO su filtro (como Facturación y Facturas de
        // proveedor): la búsqueda y los filtros de encabezado se quedan.
        hasActiveFilters={table.state.filters.almacen !== undefined}
        onClear={() => table.setFilter("almacen", undefined)}
      />
      <DataTable
        columns={columns}
        {...table.tableProps}
        // Invalida el PREFIJO: lista y catálogos de filtros se releen juntos.
        // Las consultas de los formularios (`"por-almacen"`, `"activas-total"`)
        // no están montadas aquí: solo quedan viejas y se releen al abrirlos.
        onRefetch={() => queryClient.invalidateQueries({ queryKey: LOCATIONS_KEY })}
        getRowId={(row) => String(row.id_ubicacion)}
        searchPlaceholder="Buscar pasillo, rack, nivel, posición o almacén..."
        emptyMessage="No hay ubicaciones registradas."
        errorTitle="Error al cargar ubicaciones"
        loadingAriaLabel="Cargando ubicaciones"
        actionButton={
          // El diálogo es DUAL (alta y edición: lo abre `handleEdit` por `open`,
          // sin pasar por el trigger), así que se monta también con solo permiso
          // de edición; lo que se oculta sin `canCreate` es el botón de alta.
          canCreate || canEdit ? (
            <MainDialog
              title={
                <DialogHeader
                  title={formSession.snapshot ? "Editar Ubicación" : "Alta de Ubicación"}
                  subtitle={formSession.snapshot ? "Edición de registro" : "Registro Nuevo"}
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
                    + Nueva Ubicación
                  </Button>
                ) : undefined
              }
            >
              <LocationForm
                key={formSession.id}
                onSuccess={() => setIsDialogOpen(false)}
                locationToEdit={formSession.snapshot}
              />
            </MainDialog>
          ) : null
        }
      />
      {canDelete && (
        <ConfirmDialog
          open={toDelete !== null}
          onOpenChange={(open) => {
            if (!open) setToDelete(null);
          }}
          title="Eliminar Ubicación"
          description={`¿Estás seguro de que deseas eliminar la ubicación ${
            deleting ? `${deleting.almacen_nombre ?? ""} ${locationCoordinates(deleting)}`.trim() : ""
          }? Esta acción no se puede deshacer.`}
          onConfirm={() => {
            if (deleting) deleteLocation(deleting.id_ubicacion);
            setToDelete(null);
          }}
          confirmText={isDeleting ? "Eliminando..." : "Eliminar"}
          confirmColor="red"
        />
      )}
    </div>
  );
}
