import toast from "react-hot-toast";
import type { NumberedLabel } from "../utils/rebuildLabelZpl";
import type { SendZplBatchResult } from "../utils/sendZplBatch";

const epcEnding = (label: NumberedLabel | undefined) => (label ? `EPC ...${label.etiqueta.epc.slice(-8)}` : null);

/**
 * Aviso de una reimpresión que se cortó porque el detalle se desmontó a medio
 * envío (p. ej. "atrás" del navegador). La reimpresión no se registra en ningún
 * lado: esto es lo único que dice dónde retomarla, así que dura hasta que el
 * usuario lo cierra. `batch` va vacío en una impresión sin RFID, que no tiene EPC.
 */
export const showReprintInterruptedToast = (
  folio: string,
  { sent, total, failure }: SendZplBatchResult,
  batch: readonly NumberedLabel[],
) => {
  const lastConfirmed = epcEnding(batch[sent - 1]);
  // La que iba en camino, si no se confirmó.
  const inFlight = epcEnding(batch[sent]);
  const timedOut = failure?.timedOut === true;
  const notSent = total - sent - (timedOut ? 1 : 0);

  toast(
    (current) => (
      <span className="flex items-start gap-3 text-sm">
        <span className="space-y-1">
          <span className="block font-semibold">Reimpresión interrumpida ({folio})</span>
          <span className="block">
            Enviadas: {sent} de {total}.{lastConfirmed && ` Última confirmada: ${lastConfirmed}.`}
          </span>
          {timedOut && (
            <span className="block">
              Sin confirmar: {inFlight ?? "1"}. Pudo haber salido: revisa la impresora antes de volver a enviarla.
            </span>
          )}
          {notSent > 0 && (
            <span className="block">
              No enviadas: {notSent}.{failure && !timedOut && inFlight && ` Falló el envío de ${inFlight}.`}
            </span>
          )}
        </span>
        <button
          type="button"
          onClick={() => toast.dismiss(current.id)}
          className="shrink-0 font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
        >
          Entendido
        </button>
      </span>
    ),
    { icon: "⚠️", duration: Infinity },
  );
};
