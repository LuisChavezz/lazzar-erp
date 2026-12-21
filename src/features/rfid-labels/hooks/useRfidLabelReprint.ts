import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import { hasPermission } from "@/src/utils/permissions";
import { showReprintInterruptedToast } from "../components/reprintInterruptedToast";
import { MAX_CANTIDAD_UI } from "../constants/rfidLabelLimits";
import type { EtiquetaRFID } from "../interfaces/rfid-label.interface";
import {
  LABEL_ZPL_REJECTION_MESSAGE,
  numberLabels,
  printedEpc,
  readZplEpc,
  rebuildSelectedLabels,
  type NumberedLabel,
} from "../utils/rebuildLabelZpl";
import { sendZplBatch, type SendZplBatchResult } from "../utils/sendZplBatch";
import { deviceLabel } from "./useBrowserPrintDevices";

const isCancelled = ({ etiqueta }: NumberedLabel) => etiqueta.estado === "CANCELADO";

const labelName = ({ numero, etiqueta }: NumberedLabel) =>
  `etiqueta ${numero} (EPC ${printedEpc(etiqueta.epc)})`;

/** Aviso de un envío que no terminó. `label` es la que falló; `null` = impresión
 *  sin RFID, que es una sola etiqueta sin EPC. */
const failureMessage = (
  { sent, total, failure }: SendZplBatchResult,
  label: NumberedLabel | null,
): string => {
  const name = label ? `la ${labelName(label)}` : "la etiqueta";
  const pending = total - sent - 1;
  const progress = total > 1 ? `Enviadas: ${sent} de ${total}. ` : "";
  if (failure?.timedOut) {
    return (
      `${progress}Browser Print no confirmó ${name}: pudo haber salido. Revisa la impresora antes de volver a enviarla.` +
      (pending > 0 ? ` Siguen seleccionadas las que no se enviaron (${pending}).` : "")
    );
  }
  return (
    `${progress}No se pudo enviar ${name}. ` +
    (failure?.detail ? `Error: ${failure.detail.replace(/\.+$/, "")}. ` : "Revisa Browser Print y la impresora. ") +
    (pending > 0
      ? `Siguen seleccionadas esa y las que no se enviaron (${pending + 1} en total).`
      : label
        ? "Sigue seleccionada."
        : "")
  ).trim();
};

/**
 * Reimpresión de una impresión del historial (EC-1156): qué etiquetas se
 * eligieron, su ZPL y el envío a la impresora. Reimprimir REPONE etiquetas
 * dañadas con su mismo EPC: no genera EPC ni registra nada en el backend.
 *
 * Se monta con el detalle ya cargado y una vez por apertura del diálogo, así
 * que la selección arranca limpia. `onSendingChange` avisa al diálogo para que
 * no se cierre a medio envío.
 */
export function useRfidLabelReprint(
  etiqueta: EtiquetaRFID,
  onSendingChange: (isSending: boolean) => void,
) {
  const { data: session } = useSession();
  const labels = etiqueta.rfid_mode ? numberLabels(etiqueta.etiquetas) : [];

  // Con una sola etiqueta no hay nada que elegir: llega seleccionada.
  const [tickedIds, setTickedIds] = useState<ReadonlySet<number>>(
    () => new Set(labels.length === 1 ? [labels[0].etiqueta.id] : []),
  );
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // Etiquetas que la impresora no confirmó: pudieron haber salido. Aparte de
  // `failure` porque deben sobrevivir a los envíos siguientes; se guarda la
  // etiqueta y no su id para que una relectura del detalle tampoco las pierda.
  const [unconfirmed, setUnconfirmed] = useState<readonly NumberedLabel[]>([]);

  // Lo marcado que una relectura quitó o canceló deja de contar.
  const selected = labels.filter((label) => tickedIds.has(label.etiqueta.id) && !isCancelled(label));
  const selectedIds: ReadonlySet<number> = new Set(selected.map((label) => label.etiqueta.id));
  const isAtLimit = selected.length >= MAX_CANTIDAD_UI;

  const zplEnviado = etiqueta.zpl_enviado;
  const rebuilt = rebuildSelectedLabels(zplEnviado, etiqueta.etiquetas, selectedIds);

  /** Los ZPL que salen, en orden, o el motivo por el que no puede salir ninguno. */
  const resolveJob = (): { zpls: string[]; blockedReason: string | null } => {
    const blocked = (blockedReason: string) => ({ zpls: [], blockedReason });
    if (!hasPermission("C-WMS-ETIQUETAS", session?.user)) {
      return blocked("No tienes permiso para reimprimir etiquetas ni copiar su ZPL.");
    }
    if (!zplEnviado) return blocked(LABEL_ZPL_REJECTION_MESSAGE["sin-zpl"]);
    if (!etiqueta.rfid_mode) return { zpls: [zplEnviado], blockedReason: null };
    if (labels.length === 0) return blocked(LABEL_ZPL_REJECTION_MESSAGE["sin-etiquetas"]);
    if (selected.length === 0) return blocked("Selecciona al menos una etiqueta.");
    if (!rebuilt.ok) {
      return blocked(
        `No se puede reconstruir la ${labelName(rebuilt.label)}: ${LABEL_ZPL_REJECTION_MESSAGE[rebuilt.reason]}`,
      );
    }
    return { zpls: rebuilt.labels.map(({ zpl }) => zpl), blockedReason: null };
  };
  const { zpls, blockedReason } = resolveJob();

  // El bloque de ZPL enseña la primera elegida; sin selección utilizable, el
  // ZPL guardado, que es solo una muestra.
  const previewLabel = rebuilt.ok ? (rebuilt.labels[0] ?? null) : null;
  const storedEpc = zplEnviado ? readZplEpc(zplEnviado) : null;
  const preview = {
    zpl: previewLabel?.zpl ?? zplEnviado,
    label: previewLabel,
    /** Número de la etiqueta a la que pertenece el ZPL guardado, si se sabe. */
    sampleNumber: labels.find((label) => label.etiqueta.epc === storedEpc)?.numero ?? null,
  };

  const toggle = ({ etiqueta: { id } }: NumberedLabel) => {
    const next = new Set(selectedIds);
    if (!next.delete(id)) {
      if (isAtLimit) return;
      next.add(id);
    }
    setTickedIds(next);
  };

  // `aliveRef`: los callbacks del SDK no se pueden cancelar, y el detalle puede
  // desmontarse a medio envío (p. ej. una relectura que responde 404).
  // `sendingRef`: `disabled` solo surte efecto tras el re-render, así que dos
  // clics en el mismo tick pasarían los dos.
  const aliveRef = useRef(true);
  const sendingRef = useRef(false);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const send = async (device: BrowserPrintDevice) => {
    if (sendingRef.current || blockedReason !== null) return;
    sendingRef.current = true;
    const batch = selected;
    setFailure(null);
    setProgress({ current: 1, total: zpls.length });
    onSendingChange(true);

    const result = await sendZplBatch(device, zpls, {
      onProgress: (current, total) => setProgress({ current, total }),
      shouldStop: () => !aliveRef.current,
    });

    sendingRef.current = false;
    onSendingChange(false);
    if (result.stopped && result.sent < result.total) {
      showReprintInterruptedToast(etiqueta.folio, result, batch);
      return;
    }
    setProgress(null);

    // Solo una confirmación quita la marca de "Sin confirmar"; un reenvío que
    // falla o que tampoco se confirma la deja.
    const confirmedIds = new Set(batch.slice(0, result.sent).map((label) => label.etiqueta.id));
    const timedOutLabel = result.failure?.timedOut ? batch[result.sent] : undefined;
    setUnconfirmed((previous) =>
      [
        ...previous.filter(
          ({ etiqueta: { id } }) => !confirmedIds.has(id) && id !== timedOutLabel?.etiqueta.id,
        ),
        ...(timedOutLabel ? [timedOutLabel] : []),
      ].sort((a, b) => a.numero - b.numero),
    );

    // Salen de la selección las confirmadas y, si la hubo, la que no se
    // confirmó: pudo haber salido, y reenviarla sin revisar daría dos etiquetas
    // con el mismo EPC. La que falló y las no intentadas se quedan.
    const done = result.sent + (result.failure?.timedOut ? 1 : 0);
    setTickedIds(new Set(batch.slice(done).map((label) => label.etiqueta.id)));

    if (result.failure) {
      setFailure(failureMessage(result, batch[result.sent] ?? null));
      return;
    }
    toast.success(
      result.total === 1
        ? `Etiqueta enviada a ${deviceLabel(device)}`
        : `${result.total} etiquetas enviadas a ${deviceLabel(device)}`,
    );
  };

  return {
    labels,
    selectedIds,
    isAtLimit,
    toggle,
    zpls,
    blockedReason,
    preview,
    progress,
    failure,
    unconfirmed,
    send,
  };
}

export type RfidLabelReprint = ReturnType<typeof useRfidLabelReprint>;
