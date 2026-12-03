import { useRef, useState } from "react";

/** Relee lo que el envío pudo haber cambiado; rechaza si algo no se pudo leer. */
export type LostResponseReread = () => Promise<unknown>;

/**
 * Bloqueo de un formulario cuyo envío se quedó SIN RESPUESTA
 * (`isActionOutcomeUnknown`): el backend pudo guardarlo, y repetirlo con datos
 * viejos podría duplicarlo. No se puede volver a enviar hasta releerlo todo bien.
 *
 * - `check(reread)`: la primera relectura. Se espera DENTRO del envío, que así
 *   sigue ocupado. Si falla, el formulario queda bloqueado (`isBlocked`).
 * - `retry()`: "Volver a consultar" (`LostResponseNotice`). Si sale bien,
 *   desbloquea; un segundo clic mientras consulta no hace nada.
 */
export const useLostResponseCheck = () => {
  const [failedReread, setFailedReread] = useState<{ run: LostResponseReread } | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const checkingRef = useRef(false);

  const check = async (reread: LostResponseReread) => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    setIsChecking(true);
    try {
      await reread();
      setFailedReread(null);
    } catch {
      setFailedReread({ run: reread });
    }
    checkingRef.current = false;
    setIsChecking(false);
  };

  return {
    isBlocked: failedReread !== null,
    isChecking,
    check,
    retry: () => {
      if (failedReread) void check(failedReread.run);
    },
  };
};

/** El bloqueo de `useLostResponseCheck`, para pasarlo de un asistente a su paso. */
export type LostResponseCheck = ReturnType<typeof useLostResponseCheck>;
