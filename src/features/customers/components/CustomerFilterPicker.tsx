"use client";

import { useState } from "react";
import {
  EntityPickerFilterField,
  type EntityFilterPickerProps,
} from "@/src/components/EntityPickerFilterField";
import { useCustomersByIds } from "../hooks/useCustomerSelector";
import type { CustomerSelectorItem } from "../interfaces/customer-selector.interface";
import { CustomerPickerDialog } from "./CustomerPickerDialog";

/** Los filtros de listado eligen también clientes dados de baja con documentos históricos. */
const FILTER_SEARCH = { activo: "todos" } as const;

/**
 * Filtro "Cliente" de un listado (EC-1140), para `DocumentListFilters`
 * (`picker`). El cliente aplicado se resuelve con `?ids=` (también dado de
 * baja) y el selector busca en el servidor con `activo=todos`, en el alcance
 * del usuario (`clientes_visibles`). Un id que no se resuelve (fuera de alcance
 * o inexistente) se muestra como "Cliente #id".
 */
export function CustomerFilterPicker({ value, onChange }: EntityFilterPickerProps) {
  const [open, setOpen] = useState(false);
  // Lo recién elegido, para no decir "Cargando…" mientras `?ids=` lo confirma.
  const [picked, setPicked] = useState<CustomerSelectorItem | null>(null);
  const { customersById, isResolved, isInitialError } = useCustomersByIds(
    value === undefined ? [] : [value],
  );
  const applied =
    value === undefined
      ? undefined
      : (customersById.get(value) ?? (picked?.id === value ? picked : undefined));
  const isResolving = value !== undefined && !applied && !isResolved && !isInitialError;
  const fallbackLabel = value === undefined ? undefined : `Cliente #${value}`;
  // Sin fila resuelta (fuera de alcance, inexistente o el `?ids=` falló), el
  // diálogo fija igual el filtro activo con su texto de respaldo, para que se vea
  // y se pueda quitar.
  const pinned: CustomerSelectorItem | null =
    applied ??
    (value === undefined || isResolving
      ? null
      : { id: value, nombre: `Cliente #${value}`, razon_social: "", rfc: "", clave: null, activo: true });

  return (
    <>
      <EntityPickerFilterField
        label="Cliente"
        allLabel="Todos los clientes"
        appliedLabel={applied?.nombre ?? fallbackLabel}
        appliedInactive={applied ? !applied.activo : false}
        isResolving={isResolving}
        error={isInitialError && !applied ? "No se pudo cargar el cliente del filtro." : undefined}
        onOpen={() => setOpen(true)}
        onClear={() => onChange(undefined)}
      />
      <CustomerPickerDialog
        open={open}
        onOpenChange={setOpen}
        selected={pinned}
        filters={FILTER_SEARCH}
        subtitle="Filtra el listado por cliente"
        onSelect={(customer) => {
          setPicked(customer);
          onChange(customer.id);
        }}
      />
    </>
  );
}
