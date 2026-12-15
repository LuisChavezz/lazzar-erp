import type { ReactNode } from "react";

/**
 * Banner de error dentro de un diálogo de formulario: el motivo de un rechazo
 * del backend que no pertenece a un campo. No pinta nada sin `message`.
 * Extraído del diálogo de estatus de OP (`ProductionOrderStatusDialog`) sin
 * cambiar su markup; lo usa también el traslado de picking.
 *
 * `id` (opcional) deja que un control lo cite con `aria-describedby`.
 *
 * Un `message` de texto se pinta en un `<p>`, como siempre. Uno que ya es
 * marcado (p. ej. una lista: `InvoiceCancelErrorMessage`) va en un `<div>` con
 * los mismos estilos, porque un `<p>` no puede contener bloques.
 */
const BANNER_CLASS =
  "rounded-xl border border-red-200 dark:border-red-500/20 bg-red-50/60 dark:bg-red-500/5 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-400";

export const FormErrorBanner = ({ message, id }: { message: ReactNode; id?: string }) => {
  if (!message) return null;
  if (typeof message === "string") {
    return (
      <p id={id} role="alert" className={BANNER_CLASS}>
        {message}
      </p>
    );
  }
  return (
    <div id={id} role="alert" className={BANNER_CLASS}>
      {message}
    </div>
  );
};
