"use client";

import { SatCodeSelectorContent } from "@/src/features/sat/components/SatCodeSelectorContent";
import type { SatCodeOption } from "@/src/features/sat/interfaces/sat-code-option.interface";
import { useSatProdservSearchField } from "../hooks/useSatProdservSelector";

interface SatProdservSelectorContentProps {
  selected: SatCodeOption | null;
  onConfirm: (option: SatCodeOption) => void;
  onCancel: () => void;
}

/** Selector de clave SAT Prod/Serv con búsqueda en el servidor (EC-1041). */
export function SatProdservSelectorContent(props: SatProdservSelectorContentProps) {
  const query = useSatProdservSearchField();
  return (
    <SatCodeSelectorContent
      title="Seleccionar clave SAT Prod/Serv"
      subtitle="Busca por clave o descripción en el catálogo del SAT"
      query={query}
      noun="claves de producto o servicio"
      {...props}
    />
  );
}
