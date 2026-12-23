"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { plural } from "@/src/utils/plural";
import { useApplyCobroDraft } from "../hooks/useApplyCobroDraft";
import { isCobroWritePending, useCobroWritePending } from "../hooks/useCobroWritePending";
import { COBRO_APPLY_CHANGED_MESSAGE, COBRO_WRITE_PENDING_MESSAGE } from "../utils/cobroDraft";
import { getLineaFacturaLabel, sortCobroLineas } from "../utils/cobroLabels";
import {
  cobroLabel,
  formatCobroAmount,
  toCobroRow,
  type CobroRow,
} from "../utils/collection.utils";
import { CobroActionConfirmDialog } from "./CobroActionConfirmDialog";

interface CobroDraftApplyDialogProps {
  cobro: CobroRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Confirmación de "Aplicar" un borrador desde su detalle (PATCH con el cobro
 * guardado y `estatus: "Aplicado"`, ver `useApplyCobroDraft`). El cobro objetivo
 * es la copia tomada al ABRIR (`useDialogSession`): al aplicarse la fila cambia
 * de estatus y el texto debe seguir hablando del mismo cobro mientras se cierra.
 *
 * Si al confirmar el borrador ya no es ese (cambió el total, la cuenta o las
 * líneas), el hook no hace el PATCH (`needs-confirmation`): el diálogo sigue
 * abierto con los datos actuales y pide confirmar de nuevo. Esa segunda
 * confirmación se compara con lo que muestra ahora. El cobro fresco es estado de
 * ESTA apertura (lleva el `session.id`), como en `CobroRepCancelDialog`.
 *
 * Con OTRA escritura del cobro en curso (un guardado de antes de salir de la
 * ruta) no se puede confirmar: la lectura previa traería las líneas de antes y
 * el PATCH las aplicaría encima de las nuevas (EC-1167). Al terminar no se
 * confirma solo: el usuario confirma y la comparación de arriba detecta el
 * cambio. Mientras solo espera, se puede cerrar.
 *
 * El ciclo de cierre es el de `CobroActionConfirmDialog`.
 */
export function CobroDraftApplyDialog({ cobro, open, onOpenChange }: CobroDraftApplyDialogProps) {
  const session = useDialogSession(open, cobro);
  // Cobro fresco de ESTA apertura cuando hubo que reconfirmar (`needs-confirmation`).
  const [fresh, setFresh] = useState<{ sessionId: number; cobro: CobroRow } | null>(null);
  const changed = fresh !== null && fresh.sessionId === session.id ? fresh.cobro : null;
  const target = changed ?? session.snapshot;
  const { apply, isApplying } = useApplyCobroDraft(target?.id ?? 0);
  const queryClient = useQueryClient();
  // La propia cuenta como escritura en curso, pero no se bloquea a sí misma.
  const isWaiting = useCobroWritePending(target?.id ?? null) && !isApplying;
  // Candado del cierre, síncrono: solo lo toma la aplicación de este diálogo.
  const applyLockRef = useRef(false);

  const lineCount = target?.cobro_detalles.length ?? 0;
  // El código explícito: "$" solo no distingue MXN de USD.
  const amount = target
    ? [formatCobroAmount(target.total_cobrado, target.moneda_codigo), target.moneda_codigo].filter(Boolean).join(" ")
    : "";
  const description = target
    ? `${changed ? `${COBRO_APPLY_CHANGED_MESSAGE} ` : ""}El cobro ${cobroLabel(target)} se aplicará por ${amount} contra ${lineCount} ${plural(lineCount, "cuenta por cobrar", "cuentas por cobrar")}: baja su saldo, suma a la cuenta bancaria, registra el movimiento bancario y, con la contabilidad activa, genera la póliza. Después ya no se podrá editar; para corregirlo habrá que cancelarlo.`
    : "";

  return (
    <CobroActionConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Aplicar cobro"
      description={description}
      confirmText="Aplicar cobro"
      busyText="Aplicando…"
      confirmColor="green"
      run={
        target
          ? (options) => {
              // `isWaiting` llega un render tarde: se revisa también aquí.
              if (isCobroWritePending(queryClient, target.id)) return;
              applyLockRef.current = true;
              const sessionId = session.id;
              apply({
                variables: { confirmed: target },
                // Sin PATCH el diálogo sigue abierto con los datos actuales; con
                // cualquier otro resultado se cierra como siempre.
                onSettled: (result) => {
                  applyLockRef.current = false;
                  if (result?.outcome === "needs-confirmation") {
                    setFresh({ sessionId, cobro: toCobroRow(result.cobro) });
                  } else {
                    options.onSettled?.();
                  }
                },
              });
            }
          : null
      }
      isRunning={isApplying}
      isIdle={() => !applyLockRef.current}
      confirmDisabled={isWaiting}
    >
      {isWaiting && (
        <p role="status" className="text-xs font-medium text-amber-700 dark:text-amber-400">
          {COBRO_WRITE_PENDING_MESSAGE} Podrás aplicarlo cuando termine.
        </p>
      )}
      {changed && (
        <div
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
        >
          <p>
            Cuenta bancaria: {changed.cuenta_bancaria_alias || `Cuenta #${changed.cuenta_bancaria}`}
          </p>
          <ul className="mt-1 space-y-0.5">
            {sortCobroLineas(changed.cobro_detalles).map((linea) => (
              <li key={linea.id} className="flex justify-between gap-3">
                <span className="font-mono">{getLineaFacturaLabel(linea)}</span>
                <span className="tabular-nums">
                  {formatCobroAmount(linea.importe_aplicado, changed.moneda_codigo)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </CobroActionConfirmDialog>
  );
}
