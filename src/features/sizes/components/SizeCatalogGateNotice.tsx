"use client";

import { EmptyLines } from "@/src/components/DetailDialogPrimitives";
import { SectionErrorNotice } from "@/src/components/SectionErrorNotice";
import type { SizeCatalogGateState } from "../utils/sizeCatalogGate";

/**
 * Lo que una tabla de tallas muestra EN LUGAR de sus filas mientras el catálogo
 * de tallas no está listo (`sizeCatalogGateState`): un texto de carga o el aviso
 * de error con solo "Reintentar". Nunca filas en un orden que parezca válido.
 * Con `"ready"` no pinta nada.
 */
export function SizeCatalogGateNotice({
  state,
  onRetry,
  isRetrying,
}: {
  state: SizeCatalogGateState;
  onRetry: () => void;
  isRetrying: boolean;
}) {
  if (state === "loading") return <EmptyLines>Cargando tallas...</EmptyLines>;
  if (state === "error") {
    return (
      <SectionErrorNotice
        title="No se pudo cargar el catálogo de tallas"
        message="Sin él no se pueden mostrar las tallas en su orden."
        onRetry={onRetry}
        isRetrying={isRetrying}
      />
    );
  }
  return null;
}
