"use client";

import { ACTIONABLE_TEXT_CLASS } from "./folioStyles";

interface FolioButtonProps {
  folio: string | null | undefined;
  onClick: () => void;
  /** Tooltip y acción ("Ver detalle", "Inspeccionar"). */
  title?: string;
  /** Nombre accesible; por defecto "<title> <folio>". */
  ariaLabel?: string;
  /**
   * Tipografía, SIN color. Por defecto la del folio de un listado (mono, 13px,
   * negritas) con "›"; con `className` propio no se pinta el "›".
   */
  className?: string;
}

const DEFAULT_TYPOGRAPHY = "font-mono text-[13px] font-bold whitespace-nowrap";

/**
 * Folio (o nombre) que abre un diálogo de detalle (EC-1071): un `<button>` con
 * el estilo de texto accionable (`ACTIONABLE_TEXT_CLASS`). No revisa permisos de
 * ruta: el diálogo vive en la página que el usuario ya abrió.
 */
export function FolioButton({ folio, onClick, title = "Ver detalle", ariaLabel, className }: FolioButtonProps) {
  const text = folio || "—";
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={ariaLabel ?? `${title} ${text}`}
      className={`group inline-flex items-center gap-1 text-left ${className ?? DEFAULT_TYPOGRAPHY} ${ACTIONABLE_TEXT_CLASS}`}
    >
      {text}
      {className === undefined && (
        <span aria-hidden="true" className="text-sky-500/70 transition-transform group-hover:translate-x-0.5">
          ›
        </span>
      )}
    </button>
  );
}
