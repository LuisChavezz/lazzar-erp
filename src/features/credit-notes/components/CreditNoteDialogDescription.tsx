"use client";

import { Dialog } from "@radix-ui/themes";

/**
 * Descripción de un diálogo de notas de crédito solo para lectores de pantalla:
 * va dentro de `MainDialog`, cuyo `description` se vería además del encabezado.
 * Sin una descripción, Radix avisa en la consola.
 */
export function CreditNoteDialogDescription({ children }: { children: string }) {
  return <Dialog.Description className="sr-only">{children}</Dialog.Description>;
}
