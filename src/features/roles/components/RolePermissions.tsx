"use client";

import { useMemo, useState } from "react";
import { Button } from "@/src/components/Button";
import { ErrorState } from "@/src/components/ErrorState";
import { Loader } from "@/src/components/Loader";
import { capitalize } from "@/src/utils/capitalize";
import { detailLoadErrorMessage } from "@/src/utils/detailLoadError";
import { isClientError } from "@/src/utils/drfWriteErrors";
import { CloseIcon, SearchIcon } from "@/src/components/Icons";
import { useMutationLock } from "@/src/hooks/useMutationLock";
import { usePermissions } from "../../permissions/hooks/usePermissions";
import { Permission } from "../../permissions/interfaces/permission.interface";
import { Role } from "../interfaces/role.interface";
import { useOpeningRead } from "@/src/hooks/useOpeningRead";
import { useRolePermissions } from "../hooks/useRolePermissions";
import {
  updateRolePermissionsMutationKey,
  useUpdateRolePermissions,
} from "../hooks/useUpdateRolePermissions";
import {
  applyPermissionChanges,
  countPermissionSelection,
  permissionSelectionLabel,
  withPermissionChange,
  type PermissionChanges,
} from "../utils/permissionSelection";

interface RolePermissionsProps {
  role: Role;
  /** Justo antes de enviar el guardado, en el mismo tick. */
  onSave?: () => void;
  onUpdated?: () => void;
}

const PermissionsLoader = () => (
  <div className="py-8">
    <Loader title="Cargando permisos" message="Obteniendo permisos del rol..." />
  </div>
);

/**
 * Permisos de un rol. Si al abrir sigue en curso un guardado anterior de ese rol
 * (se salió de la vista con Atrás a medio guardar), espera a que termine, bien o
 * mal, antes de leer: una lectura previa podría traer la lista de antes. El
 * guardado de ESTA apertura no pasa por aquí: el formulario sigue montado.
 */
export default function RolePermissions(props: RolePermissionsProps) {
  const { isRunning } = useMutationLock(updateRolePermissionsMutationKey(props.role.id));
  const [isWaitingForSave, setIsWaitingForSave] = useState(isRunning);
  if (isWaitingForSave && !isRunning) setIsWaitingForSave(false);

  return isWaitingForSave ? <PermissionsLoader /> : <RolePermissionsContent {...props} />;
}

/**
 * Permisos de un rol. El guardado REEMPLAZA la lista completa, así que el
 * formulario solo se monta cuando los permisos del rol y el catálogo se leyeron
 * con éxito en ESTA apertura (`useOpeningRead`): "no cargó" nunca se trata como
 * "sin permisos".
 */
function RolePermissionsContent({ role, onSave, onUpdated }: RolePermissionsProps) {
  const roleQuery = useRolePermissions(role.id);
  const catalogQuery = usePermissions();
  const roleRead = useOpeningRead(roleQuery);
  const catalogRead = useOpeningRead(catalogQuery);

  if (roleQuery.isNotFound) {
    return (
      <ErrorState
        title="Rol no disponible"
        message="El rol ya no existe o no tienes acceso a él."
      />
    );
  }

  if (roleRead.hasFailed || catalogRead.hasFailed) {
    const failed = [
      ...(roleRead.hasFailed ? [roleQuery] : []),
      ...(catalogRead.hasFailed ? [catalogQuery] : []),
    ];
    // Un 4xx (salvo 408 y 429) daría la misma respuesta al repetirlo.
    const canRetry = failed.every(({ error }) => !isClientError(error));
    return (
      <div className="space-y-4">
        <ErrorState
          title="No se pudieron cargar los permisos"
          message={detailLoadErrorMessage(failed[0].error, {
            subject: roleRead.hasFailed ? "la lista de permisos del rol" : "el catálogo de permisos",
            forbiddenFallback: "No tienes permiso para ver los permisos de este rol.",
          })}
        />
        {canRetry && (
          <div className="flex justify-end">
            <Button
              variant="secondary"
              onClick={() => failed.forEach(({ refetch }) => void refetch())}
            >
              Reintentar
            </Button>
          </div>
        )}
      </div>
    );
  }

  // Sin datos ni error se sigue cargando, también en pausa por falta de conexión.
  if (!roleRead.data || !catalogRead.data) {
    return <PermissionsLoader />;
  }

  if (catalogRead.data.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 dark:border-white/10 bg-slate-50/60 dark:bg-white/5 p-6 text-center text-sm text-slate-500 dark:text-slate-400">
        El catálogo de permisos está vacío, así que no hay permisos que asignar. Avisa al
        administrador del sistema.
      </div>
    );
  }

  return (
    <RolePermissionsForm
      role={role}
      permissions={catalogRead.data}
      assignedPermissions={roleRead.data.permisos}
      onSave={onSave}
      onUpdated={onUpdated}
    />
  );
}

interface RolePermissionsFormProps extends RolePermissionsProps {
  /** Catálogo completo de permisos. */
  permissions: Permission[];
  /** Permisos del rol según su última lectura exitosa de esta apertura. */
  assignedPermissions: Permission["id"][];
}

function RolePermissionsForm({
  role,
  permissions,
  assignedPermissions,
  onSave,
  onUpdated,
}: RolePermissionsFormProps) {
  const { mutate: updatePermissions } = useUpdateRolePermissions(role.id);
  const saveLock = useMutationLock(updateRolePermissionsMutationKey(role.id));

  const isSaving = saveLock.isRunning;

  // Estado local de interacción: solo los cambios del usuario y la búsqueda. La
  // selección se deriva de la última lista cargada, así que una relectura no se
  // pierde ni borra lo editado.
  const [changes, setChanges] = useState<PermissionChanges>(() => new Map());
  const selectedPermissions = applyPermissionChanges(assignedPermissions, changes);
  const [moduleSearch, setModuleSearch] = useState("");

  // Agrupación del catálogo por módulo para organizar la vista
  const groupedPermissions = useMemo(() => {
    return permissions.reduce<Record<string, typeof permissions>>((acc, permission) => {
      const moduleKey = permission.modulo || "general";
      if (!acc[moduleKey]) {
        acc[moduleKey] = [];
      }
      acc[moduleKey].push(permission);
      return acc;
    }, {});
  }, [permissions]);

  // Filtro por nombre de módulo con normalización para búsqueda más tolerante
  const normalizedModuleSearch = moduleSearch.trim().toLowerCase();
  const filteredGroupedPermissions = useMemo(() => {
    return Object.entries(groupedPermissions).filter(([module]) =>
      module.toLowerCase().includes(normalizedModuleSearch)
    );
  }, [groupedPermissions, normalizedModuleSearch]);

  const selectionCount = countPermissionSelection(
    selectedPermissions,
    permissions,
    filteredGroupedPermissions.flatMap(([, modulePermissions]) => modulePermissions)
  );

  // Alterna la inclusión de un permiso en la selección del rol
  const onTogglePermission = (permissionId: number, isSelected: boolean) => {
    setChanges((prev) => withPermissionChange(prev, assignedPermissions, permissionId, isSelected));
  };

  // Envía la selección completa, también lo que la búsqueda oculta, y notifica
  // al contenedor para cerrar el diálogo al éxito. El candado es síncrono:
  // `isSaving` llega un render tarde para un doble clic.
  const handleSave = () => {
    if (!saveLock.isIdle()) return;
    onSave?.();
    updatePermissions({ permisos: selectedPermissions }, { onSuccess: () => onUpdated?.() });
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/60 dark:bg-white/5 px-4 py-3">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Selecciona los permisos para el rol
          <span className="font-semibold text-slate-800 dark:text-slate-100"> {role.nombre}</span>.
        </p>
      </div>

      {/* Buscador por módulo con acción rápida para limpiar el texto */}
      <div className="relative">
        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
          <SearchIcon className="h-5 w-5" />
        </div>
        <input
          type="text"
          value={moduleSearch}
          onChange={(event) => setModuleSearch(event.target.value)}
          className="block w-full pl-10 pr-10 py-2 border border-slate-200 dark:border-white/10 rounded-xl leading-5 bg-white dark:bg-white/5 text-slate-900 dark:text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/50 focus:border-sky-500 sm:text-sm transition-shadow"
          placeholder="Buscar por módulo..."
        />
        {moduleSearch.length > 0 && (
          <button
            type="button"
            onClick={() => setModuleSearch("")}
            className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
            aria-label="Limpiar búsqueda"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Listado de módulos y permisos filtrados */}
      <fieldset
        disabled={isSaving}
        className="min-w-0 max-h-105 overflow-y-auto space-y-4 pr-1 disabled:opacity-60"
      >
        {filteredGroupedPermissions.map(([module, modulePermissions]) => (
          <div
            key={module}
            className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-zinc-900 p-4"
          >
            <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100 mb-3">
              {capitalize(module)}
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {modulePermissions.map((permission) => (
                <label
                  key={permission.id}
                  className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-white/10 hover:border-sky-500 dark:hover:border-sky-500 transition-colors cursor-pointer bg-slate-50/60 dark:bg-white/5"
                >
                  <input
                    type="checkbox"
                    checked={selectedPermissions.includes(permission.id)}
                    onChange={(event) => onTogglePermission(permission.id, event.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                      {permission.nombre}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {permission.clave}
                    </p>
                  </div>
                </label>
              ))}
            </div>
          </div>
        ))}
        {filteredGroupedPermissions.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-white/10 bg-slate-50/60 dark:bg-white/5 p-6 text-center text-sm text-slate-500 dark:text-slate-400">
            No se encontraron módulos con ese criterio.
          </div>
        )}
      </fieldset>

      {/* Conteo de lo que se guardará y acción principal */}
      <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 pt-2">
        <p aria-live="polite" className="text-xs text-slate-500 dark:text-slate-400">
          {permissionSelectionLabel(selectionCount)}
        </p>
        <button
          type="button"
          onClick={handleSave}
          disabled={isSaving}
          className="inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-medium cursor-pointer bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {isSaving ? "Guardando..." : "Guardar permisos"}
        </button>
      </div>
    </div>
  );
}
