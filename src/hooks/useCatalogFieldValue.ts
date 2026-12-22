"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { NO_CATALOG_VALUE, resolveCatalogFieldValue } from "@/src/utils/catalogFieldValue";

/**
 * Ajusta UN campo de catálogo de un formulario de edición cuando su catálogo
 * carga o se vuelve a pedir (`resolveCatalogFieldValue`). Los valores iniciales
 * del formulario se fijan al abrir y no dependen del catálogo: así un cambio
 * del catálogo nunca reinicia lo que el usuario ya escribió (EC-1165).
 *
 * - `availableIds`: `null` mientras el catálogo no carga, y siempre en un alta.
 * - `reapply` se llama después de un `form.reset`, que vuelve a poner el valor
 *   guardado: olvida lo vaciado antes y aplica la misma regla.
 * - `isEmptiedByCatalog` dice si el campo está vacío porque el catálogo dejó de
 *   traer su valor, no porque el usuario lo haya dejado así. En un campo
 *   opcional, el formulario debe impedir que ese vacío se guarde.
 */
export function useCatalogFieldValue({
  availableIds,
  read,
  write,
}: {
  availableIds: readonly number[] | null;
  read: () => number;
  write: (value: number) => void;
}): { reapply: () => void; isEmptiedByCatalog: () => boolean } {
  const clearedRef = useRef<number | null>(null);

  const resolve = () => {
    const current = read();
    const next = resolveCatalogFieldValue({ current, cleared: clearedRef.current, availableIds });
    clearedRef.current = next.cleared;
    if (next.value !== current) write(next.value);
  };

  const onCatalogChange = useEffectEvent(resolve);
  useEffect(() => {
    onCatalogChange();
  }, [availableIds]);

  return {
    reapply: () => {
      clearedRef.current = null;
      resolve();
    },
    isEmptiedByCatalog: () => clearedRef.current !== null && read() === NO_CATALOG_VALUE,
  };
}
