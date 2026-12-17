"use client";

import { useState } from "react";
import {
  EntityPickerFilterField,
  type EntityFilterPickerProps,
} from "@/src/components/EntityPickerFilterField";
import { useUsersByIds } from "../hooks/useUserSelector";
import type { UserSelectorItem } from "../interfaces/user.interface";
import { SellerPickerDialog } from "./SellerPickerDialog";

/**
 * Filtro "Vendedor" de un listado (EC-1140), para `DocumentListFilters`
 * (`picker`). El vendedor aplicado se resuelve con `?ids=` (también inactivo)
 * y el selector busca vendedores (`es_vendedor=true`) con `activo=todos`, para
 * elegir también a los dados de baja con documentos históricos. Un id que no
 * se resuelve (de otra empresa o inexistente) se muestra como "Vendedor #id".
 */
export function SellerFilterPicker({ value, onChange }: EntityFilterPickerProps) {
  const [open, setOpen] = useState(false);
  // Lo recién elegido, para no decir "Cargando…" mientras `?ids=` lo confirma.
  const [picked, setPicked] = useState<UserSelectorItem | null>(null);
  const { usersById, isResolved, isInitialError } = useUsersByIds(value === undefined ? [] : [value]);
  const applied =
    value === undefined
      ? undefined
      : (usersById.get(value) ?? (picked?.id === value ? picked : undefined));
  const isResolving = value !== undefined && !applied && !isResolved && !isInitialError;
  const fallbackLabel = value === undefined ? undefined : `Vendedor #${value}`;
  // Sin fila resuelta (de otra empresa, inexistente o el `?ids=` falló), el
  // diálogo fija igual el filtro activo con su texto de respaldo, para que se vea
  // y se pueda quitar.
  const pinned: UserSelectorItem | null =
    applied ??
    (value === undefined || isResolving ? null : { id: value, nombre_completo: `Vendedor #${value}`, activo: true });

  return (
    <>
      <EntityPickerFilterField
        label="Vendedor"
        allLabel="Todos los vendedores"
        appliedLabel={applied?.nombre_completo ?? fallbackLabel}
        appliedInactive={applied ? !applied.activo : false}
        isResolving={isResolving}
        error={isInitialError && !applied ? "No se pudo cargar el vendedor del filtro." : undefined}
        onOpen={() => setOpen(true)}
        onClear={() => onChange(undefined)}
      />
      <SellerPickerDialog
        open={open}
        onOpenChange={setOpen}
        selected={pinned}
        activo="todos"
        onSelect={(seller) => {
          setPicked(seller);
          onChange(seller.id);
        }}
      />
    </>
  );
}
