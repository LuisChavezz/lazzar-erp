import type { ReactNode } from "react";
import { splitNumberedSteps, type NumberedSteps } from "../utils/invoiceCancelBlockedSteps";

/** Introducción, lista ordenada y cierre de los pasos numerados. */
function NumberedStepsList({ intro, steps, outro }: NumberedSteps) {
  return (
    <div className="space-y-2">
      {intro && <p>{intro}</p>}
      <ol className="list-decimal space-y-1 pl-5">
        {steps.map((step, index) => (
          <li key={index}>{step}</li>
        ))}
      </ol>
      {outro && <p>{outro}</p>}
    </div>
  );
}

/**
 * Contenido del banner de error de la cancelación de una factura, para
 * `FormErrorBanner`. Con los pasos numerados del `400 {"estatus"}` (documentos
 * vigentes que dependen de ella) devuelve introducción, lista y cierre; con
 * cualquier otro texto, el mismo texto (`splitNumberedSteps`), así que el
 * banner se pinta igual que antes.
 */
export const invoiceCancelErrorContent = (message: string | null): ReactNode => {
  if (!message) return null;
  const parsed = splitNumberedSteps(message);
  return parsed ? <NumberedStepsList {...parsed} /> : message;
};
