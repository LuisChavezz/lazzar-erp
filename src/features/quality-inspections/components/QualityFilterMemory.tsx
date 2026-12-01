"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import type { ColumnFilterOption } from "@/src/components/ColumnHeaderFilter";

interface QualityFilterMemory {
  /** Última opción vista con el valor activo de cada filtro. */
  options: Readonly<Record<string, ColumnFilterOption>>;
  remember: (filter: string, option: ColumnFilterOption) => void;
}

const QualityFilterMemoryContext = createContext<QualityFilterMemory>({
  options: {},
  remember: () => undefined,
});

/**
 * Recuerda el nombre del valor elegido en cada filtro de "Inspeccionadas".
 * `filtros/` puede dejar de traerlo (por la búsqueda o los demás filtros) y
 * `ColumnHeaderFilter` lo olvida al desmontarse: por eso va sobre las pestañas.
 * No sobrevive a una recarga de la página.
 */
export function QualityFilterMemoryProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<QualityFilterMemory["options"]>({});
  // `useCallback` explícito: es dependencia de un efecto, también donde no corre
  // el React Compiler (las pruebas).
  const remember = useCallback((filter: string, option: ColumnFilterOption) => {
    setOptions((current) =>
      current[filter]?.value === option.value && current[filter]?.label === option.label
        ? current
        : { ...current, [filter]: option },
    );
  }, []);
  return (
    <QualityFilterMemoryContext.Provider value={{ options, remember }}>
      {children}
    </QualityFilterMemoryContext.Provider>
  );
}

export const useQualityFilterMemory = () => useContext(QualityFilterMemoryContext);
