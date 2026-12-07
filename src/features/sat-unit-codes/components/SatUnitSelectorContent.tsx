"use client";

import { SatCodeSelectorContent } from "@/src/features/sat/components/SatCodeSelectorContent";
import type { SatCodeOption } from "@/src/features/sat/interfaces/sat-code-option.interface";
import { useSatUnitSearchField } from "../hooks/useSatUnitSelector";

interface SatUnitSelectorContentProps {
  selected: SatCodeOption | null;
  onConfirm: (option: SatCodeOption) => void;
  onCancel: () => void;
}

/** Selector de clave SAT de Unidad con búsqueda en el servidor (EC-1041). */
export function SatUnitSelectorContent(props: SatUnitSelectorContentProps) {
  const query = useSatUnitSearchField();
  return (
    <SatCodeSelectorContent
      title="Seleccionar clave SAT de Unidad"
      subtitle="Busca por clave o descripción en el catálogo del SAT"
      query={query}
      noun="claves de unidad"
      {...props}
    />
  );
}
