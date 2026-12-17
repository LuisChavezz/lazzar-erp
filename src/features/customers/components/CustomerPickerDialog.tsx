"use client";

import { MainDialog } from "@/src/components/MainDialog";
import { ServerSearchPickerDialogContent } from "@/src/components/ServerSearchPickerDialogContent";
import { InactiveRecordBadge } from "@/src/components/InactiveRecordBadge";
import { useCustomerSearchField, type CustomerSearchFilters } from "../hooks/useCustomerSelector";
import type { CustomerSelectorItem } from "../interfaces/customer-selector.interface";

interface CustomerPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Cliente ya elegido (fijo arriba al abrir), o `null`. */
  selected: CustomerSelectorItem | null;
  /** Se invoca al confirmar, con el cliente elegido; el diálogo se cierra solo. */
  onSelect: (customer: CustomerSelectorItem) => void;
  /**
   * Filtros fijos de la búsqueda. Sin ellos, solo clientes activos; un filtro
   * de listado pasa `activo: "todos"` para elegir también a los dados de baja.
   */
  filters?: Omit<CustomerSearchFilters, "q">;
  subtitle?: string;
}

/**
 * Contenido del selector: se monta solo con el diálogo abierto, así que la
 * búsqueda (`GET /terceros/clientes/selector/?q=&limit=`) corre bajo demanda y
 * la selección tentativa se reinicia al reabrir.
 */
function CustomerPickerContent({
  selected,
  filters,
  subtitle,
  onConfirm,
  onCancel,
}: {
  selected: CustomerSelectorItem | null;
  filters?: Omit<CustomerSearchFilters, "q">;
  subtitle: string;
  onConfirm: (customer: CustomerSelectorItem) => void;
  onCancel: () => void;
}) {
  const { customers, ...search } = useCustomerSearchField(filters);

  return (
    <ServerSearchPickerDialogContent<CustomerSelectorItem>
      title="Seleccionar cliente"
      subtitle={subtitle}
      query={{ ...search, results: customers }}
      searchPlaceholder="Buscar por nombre, razón social, RFC o clave..."
      initialSelected={selected}
      getKey={(customer) => customer.id}
      renderContent={(customer) => (
        <>
          <span className="flex items-center gap-2 min-w-0">
            <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
              {customer.nombre}
            </span>
            {!customer.activo && <InactiveRecordBadge />}
          </span>
          {customer.rfc && (
            <span className="block text-xs text-slate-500 dark:text-slate-400 truncate">
              RFC {customer.rfc}
            </span>
          )}
        </>
      )}
      emptyMessage="No hay clientes disponibles."
      noResultsMessage="No se encontraron clientes"
      errorMessage="Error al buscar los clientes."
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

/**
 * CustomerPickerDialog
 *
 * Selector ÚNICO de cliente con búsqueda en el servidor (EC-1140), sobre
 * `ServerSearchPickerDialogContent`. La selección es tentativa: solo se
 * propaga al pulsar "Confirmar selección"; cerrar o cancelar no cambia nada.
 */
export function CustomerPickerDialog({
  open,
  onOpenChange,
  selected,
  onSelect,
  filters,
  subtitle = "Busca por nombre, razón social, RFC o clave",
}: CustomerPickerDialogProps) {
  return (
    <MainDialog open={open} onOpenChange={onOpenChange} title="" maxWidth="520px" showCloseButton={false}>
      {open && (
        <CustomerPickerContent
          selected={selected}
          filters={filters}
          subtitle={subtitle}
          onConfirm={(customer) => {
            onSelect(customer);
            onOpenChange(false);
          }}
          onCancel={() => onOpenChange(false)}
        />
      )}
    </MainDialog>
  );
}
