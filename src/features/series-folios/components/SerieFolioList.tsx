"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DataTable } from "../../../components/DataTable";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { Button } from "../../../components/Button";
import { MainDialog } from "../../../components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { useSession } from "next-auth/react";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { hasPermission } from "@/src/utils/permissions";
import { useSessionCompanyId } from "@/src/features/workspace/hooks/useSessionCompany";
import { useCompanyBranches } from "../../branches/hooks/useCompanyBranches";
import { useSerieFolios } from "../hooks/useSerieFolios";
import { getSerieFolioColumns, SerieFolioRow } from "./SerieFolioColumns";
import SerieFolioForm from "./SerieFolioForm";
import { SerieFolio } from "../interfaces/serie-folio.interface";

export default function SerieFolioList() {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedSerieFolio, setSelectedSerieFolio] = useState<SerieFolio | null>(null);
  // Cada apertura monta un formulario nuevo con la serie como estaba al abrir.
  const formSession = useDialogSession(isDialogOpen, selectedSerieFolio);
  // Un guardado lento puede terminar con SU diálogo ya cerrado y otro registro abierto:
  // solo cierra la apertura que guardó. Se compara contra la vigente (ref), porque el
  // formulario desmontado conserva el callback de su último render (EC-1174).
  const currentSessionRef = useRef(formSession.id);
  useEffect(() => {
    currentSessionRef.current = formSession.id;
  }, [formSession.id]);
  const closeAfterSave = (sessionId: number) => {
    if (currentSessionRef.current === sessionId) setIsDialogOpen(false);
  };
  const { data: seriesFolios, isLoading, isInitialError, error } = useSerieFolios();
  const { data: session } = useSession();
  const companyId = useSessionCompanyId();
  const { branches } = useCompanyBranches(companyId);

  // `hasPermission` ya cortocircuita para el rol admin, así que sustituye al
  // chequeo manual que vivía aquí. El alta usa su propio código
  // (C-CONFIGURACION), no el de edición.
  const canCreate = hasPermission("C-CONFIGURACION", session?.user);
  const canEdit = hasPermission("E-CONFIGURACION", session?.user);
  const canDelete = hasPermission("D-CONFIGURACION", session?.user);

  const branchLookup = useMemo(
    () => new Map(branches.map((branch) => [branch.id, branch.nombre])),
    [branches]
  );

  const handleEdit = useCallback(
    (serieFolio: SerieFolio) => {
      setSelectedSerieFolio(serieFolio);
      setIsDialogOpen(true);
    },
    [setSelectedSerieFolio]
  );

  const handleNew = useCallback(() => {
    setSelectedSerieFolio(null);
    setIsDialogOpen(true);
  }, []);

  // El nombre se incorpora a la FILA, no al accessor: así la llegada tardía del
  // catálogo de sucursales produce un `data` nuevo y TanStack recalcula celda,
  // búsqueda y orden. Ver `SerieFolioRow`. El `?? []` va DENTRO del memo:
  // fuera crearía un arreglo nuevo en cada render mientras no hay datos.
  const rows = useMemo<SerieFolioRow[]>(
    () =>
      (seriesFolios ?? []).map((serieFolio) => ({
        ...serieFolio,
        sucursal_nombre: branchLookup.get(serieFolio.sucursal) ?? null,
      })),
    [seriesFolios, branchLookup]
  );

  const columns = useMemo(
    () => getSerieFolioColumns(handleEdit, { canEdit, canDelete }),
    [handleEdit, canEdit, canDelete]
  );

  return (
    <DataTable
      columns={columns}
      data={rows}
      searchPlaceholder="Buscar serie, documento o sucursal..."
      isLoading={isLoading}
      isError={isInitialError}
      errorTitle="Error al cargar series y folios"
      errorMessage={extractErrorMessage(error, "No se pudo cargar la información.")}
      loadingAriaLabel="Cargando series y folios"
      actionButton={
        // El diálogo es DUAL (alta y edición: lo abre `handleEdit` por `open`,
        // sin pasar por el trigger), así que se monta también con solo permiso
        // de edición; lo que se oculta sin `canCreate` es el botón de alta.
        canCreate || canEdit ? (
          <MainDialog
            title={
              <DialogHeader
                title={formSession.snapshot ? "Editar Serie y Folio" : "Alta de Serie y Folio"}
                subtitle={formSession.snapshot ? "Edición de registro" : "Registro Nuevo"}
                statusColor="emerald"
              />
            }
            open={isDialogOpen}
            onOpenChange={setIsDialogOpen}
            maxWidth="1100px"
            trigger={
              canCreate ? (
                <Button
                  variant="primary"
                  rounded="full"
                  onClick={handleNew}
                  className="hover:scale-105 active:scale-95"
                >
                  + Nueva Serie
                </Button>
              ) : undefined
            }
          >
            <SerieFolioForm
              key={formSession.id}
              onSuccess={() => closeAfterSave(formSession.id)}
              serieFolioToEdit={formSession.snapshot}
            />
          </MainDialog>
        ) : null
      }
    />
  );
}
