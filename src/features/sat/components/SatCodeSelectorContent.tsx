"use client";

import {
  ServerSearchPickerDialogContent,
  type ServerPickerSearch,
} from "@/src/components/ServerSearchPickerDialogContent";
import type { SatCodeOption } from "../interfaces/sat-code-option.interface";

interface SatCodeSelectorContentProps {
  title: string;
  subtitle: string;
  /** Búsqueda del catálogo (su hook `use…SearchField` corre en el componente que monta este). */
  query: ServerPickerSearch<SatCodeOption>;
  /** Clave elegida al abrir, o `null`: queda fija arriba aunque la búsqueda no la traiga. */
  selected: SatCodeOption | null;
  /** Sustantivo en plural para los mensajes ("claves de producto"). */
  noun: string;
  onConfirm: (option: SatCodeOption) => void;
  onCancel: () => void;
}

/**
 * Cuerpo común de los selectores de claves SAT (EC-1041): la búsqueda corre
 * en el servidor (`?q=` en código o descripción) en vez de pintar el catálogo
 * completo en un `<select>`. Cada catálogo pone su búsqueda y sus textos.
 */
export function SatCodeSelectorContent({
  title,
  subtitle,
  query,
  selected,
  noun,
  onConfirm,
  onCancel,
}: SatCodeSelectorContentProps) {
  return (
    <ServerSearchPickerDialogContent<SatCodeOption>
      title={title}
      subtitle={subtitle}
      statusColor="sky"
      query={query}
      searchPlaceholder="Buscar por clave o descripción..."
      initialSelected={selected}
      getKey={(option) => option.id}
      renderContent={(option) => (
        <>
          <p className="text-sm font-semibold font-mono text-slate-800 dark:text-slate-100 truncate">
            {option.codigo}
          </p>
          <p
            className="text-xs text-slate-500 dark:text-slate-400 truncate"
            title={option.descripcion}
          >
            {option.descripcion}
          </p>
        </>
      )}
      emptyMessage={`No hay ${noun} disponibles.`}
      noResultsMessage={`No se encontraron ${noun}`}
      errorMessage={`Error al buscar las ${noun}.`}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
