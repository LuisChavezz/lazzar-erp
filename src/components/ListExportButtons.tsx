"use client";

import { Button } from "@/src/components/Button";
import { ExportCsvIcon, ExportPdfIcon } from "@/src/components/Icons";

interface ListExportButtonsProps {
  /** Qué se exporta, para el nombre accesible ("recepciones"). */
  subject: string;
  onExcel: () => void;
  onPdf: () => void;
  /**
   * Desactiva los dos botones, p. ej. mientras la tabla aún muestra las filas
   * de otro filtro. Por defecto, activos.
   */
  disabled?: boolean;
}

/** Botones Excel (verde) y PDF (rojo) del toolbar de un listado. */
export function ListExportButtons({ subject, onExcel, onPdf, disabled }: ListExportButtonsProps) {
  return (
    <>
      <Button
        variant="success"
        size="icon"
        onClick={onExcel}
        disabled={disabled}
        title="Exportar a Excel con los filtros aplicados"
        aria-label={`Exportar ${subject} a Excel`}
      >
        <ExportCsvIcon className="w-4 h-4 shrink-0" />
      </Button>
      <Button
        variant="danger"
        size="icon"
        onClick={onPdf}
        disabled={disabled}
        title="Exportar a PDF con los filtros aplicados"
        aria-label={`Exportar ${subject} a PDF`}
      >
        <ExportPdfIcon className="w-4 h-4 shrink-0" />
      </Button>
    </>
  );
}
