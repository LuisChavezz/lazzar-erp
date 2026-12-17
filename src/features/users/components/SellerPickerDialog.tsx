"use client";

import { MainDialog } from "@/src/components/MainDialog";
import { ServerSearchPickerDialogContent } from "@/src/components/ServerSearchPickerDialogContent";
import { InactiveRecordBadge } from "@/src/components/InactiveRecordBadge";
import { useUserSearchField, type UserSearchFilters } from "../hooks/useUserSelector";
import type { UserSelectorItem } from "../interfaces/user.interface";

interface SellerPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Vendedor ya elegido (fijo arriba al abrir), o `null`. */
  selected: UserSelectorItem | null;
  /** Se invoca al confirmar, con el vendedor elegido; el diálogo se cierra solo. */
  onSelect: (seller: UserSelectorItem) => void;
  /**
   * Sin él, solo vendedores activos; un filtro de listado pasa `"todos"` para
   * elegir también a los dados de baja con documentos históricos.
   */
  activo?: UserSearchFilters["activo"];
}

/**
 * Contenido del selector: se monta solo con el diálogo abierto, así que la
 * búsqueda (`GET /usuarios/selector/?es_vendedor=true&q=&limit=`) corre bajo
 * demanda y la selección tentativa se reinicia al reabrir.
 */
function SellerPickerContent({
  selected,
  activo,
  onConfirm,
  onCancel,
}: {
  selected: UserSelectorItem | null;
  activo?: UserSearchFilters["activo"];
  onConfirm: (seller: UserSelectorItem) => void;
  onCancel: () => void;
}) {
  const { users, ...search } = useUserSearchField({ es_vendedor: true, activo });

  return (
    <ServerSearchPickerDialogContent<UserSelectorItem>
      title="Seleccionar vendedor"
      subtitle="Busca por nombre o apellido"
      query={{ ...search, results: users }}
      searchPlaceholder="Buscar vendedor por nombre o apellido..."
      initialSelected={selected}
      getKey={(user) => user.id}
      renderContent={(user) => (
        <span className="flex items-center gap-2 min-w-0">
          <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
            {user.nombre_completo}
          </span>
          {!user.activo && <InactiveRecordBadge />}
        </span>
      )}
      emptyMessage="No hay vendedores disponibles."
      noResultsMessage="No se encontraron vendedores"
      errorMessage="Error al buscar los vendedores."
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

/**
 * SellerPickerDialog
 *
 * Selector ÚNICO de vendedor con búsqueda en el servidor (EC-1140): usuarios
 * de la empresa activa que son vendedor de alguna cotización o están asignados
 * a algún cliente (`usuarios/selector/?es_vendedor=true`). La selección es
 * tentativa: solo se propaga al pulsar "Confirmar selección".
 */
export function SellerPickerDialog({
  open,
  onOpenChange,
  selected,
  onSelect,
  activo,
}: SellerPickerDialogProps) {
  return (
    <MainDialog open={open} onOpenChange={onOpenChange} title="" maxWidth="520px" showCloseButton={false}>
      {open && (
        <SellerPickerContent
          selected={selected}
          activo={activo}
          onConfirm={(seller) => {
            onSelect(seller);
            onOpenChange(false);
          }}
          onCancel={() => onOpenChange(false)}
        />
      )}
    </MainDialog>
  );
}
