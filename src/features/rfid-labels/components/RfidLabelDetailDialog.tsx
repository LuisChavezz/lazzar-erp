"use client";

import { useEffect, useState } from "react";
import Script from "next/script";
import toast from "react-hot-toast";
import {
  LabelsIcon,
  LoadingSpinnerIcon,
  PrinterIcon,
} from "@/src/components/Icons";
import { MainDialog } from "@/src/components/MainDialog";
import { Loader } from "@/src/components/Loader";
import { ErrorState } from "@/src/components/ErrorState";
import { StatusBadge } from "@/src/components/StatusBadge";
import { Button } from "@/src/components/Button";
import { FormSelect } from "@/src/components/FormSelect";
import { InfoField, SectionTitle, textOrDash } from "@/src/components/DetailDialogPrimitives";
import { formatShortDate, formatShortTime } from "@/src/utils/formatDate";
import { detailLoadErrorMessage, isRetryableLoadError } from "@/src/utils/detailLoadError";
import { RFID_LABEL_STATUS_CONFIG } from "../constants/rfidLabelStatus";
import {
  deviceKey,
  deviceLabel,
  DETECTION_TONE,
  detectionMessage,
  useBrowserPrintDevices,
} from "../hooks/useBrowserPrintDevices";
import { RfidLabelBarcodeGraphic } from "./RfidLabelBarcodeGraphic";
import { RfidLabelZplBlock } from "./RfidLabelZplBlock";
import { RfidLabelSelector } from "./RfidLabelSelector";
import { useRfidLabelDetail } from "../hooks/useRfidLabelDetail";
import { useRfidLabelReprint, type RfidLabelReprint } from "../hooks/useRfidLabelReprint";
import { LABEL_ZPL_REJECTION_MESSAGE, printedEpc } from "../utils/rebuildLabelZpl";
import type { EtiquetaRFID } from "../interfaces/rfid-label.interface";

const BROWSER_PRINT_SDK_SRC = "/vendor/browser-print/BrowserPrint-3.1.250.min.js";
const BROWSER_PRINT_ZEBRA_SDK_SRC =
  "/vendor/browser-print/BrowserPrint-Zebra-1.1.250.min.js";

/**
 * Sección de impresión Zebra: detección REAL de impresoras contra el agente
 * local de Browser Print (`127.0.0.1`), sin backend de por medio.
 *
 * "Imprimir" REPONE las etiquetas elegidas de ESTE evento histórico, cada una
 * con su propio EPC (`useRfidLabelReprint`, EC-1156); una impresión sin RFID
 * reenvía su ZPL guardado tal cual. No es una impresión nueva: no se registra
 * nada en el backend, no se generan EPCs y no se llama a
 * `POST /registrar-impresion/`. El caso de uso es "la etiqueta física se dañó,
 * sácala otra vez". Exige `C-WMS-ETIQUETAS`, igual que "Copiar".
 *
 * El ZPL de la sección de arriba con su botón de copiar sigue siendo la
 * salida manual cuando no hay agente —el mismo patrón de degradación que usaba
 * el workspace de QA en `nucleo-erp`.
 */
function BrowserPrintSection({ reprint }: { reprint: RfidLabelReprint }) {
  // El SDK de Zebra depende de que `BrowserPrint` ya exista (usa
  // `BrowserPrint.Device`), y `next/script` no garantiza orden entre dos
  // scripts: el segundo se monta hasta que el primero terminó de cargar.
  const [coreLoaded, setCoreLoaded] = useState(false);

  const {
    status,
    devices,
    selectedKey,
    selectDevice,
    selectedDevice,
    errorDetail,
    retry,
    handleSdkReady,
    handleSdkError,
  } = useBrowserPrintDevices();

  const { zpls, blockedReason, progress, failure, unconfirmed, send } = reprint;
  const isSending = progress !== null;
  const tone = DETECTION_TONE[status];
  const hasDevices = devices.length > 0;

  const printer = status === "detectado" ? selectedDevice : null;
  // Motivo por el que NO se puede imprimir, o `null` si sí se puede. Se usa
  // tanto para deshabilitar como para explicarlo.
  const printBlockedReason =
    blockedReason ?? (printer ? null : "Necesitas una impresora detectada por Browser Print.");

  return (
    <div>
      {/* `afterInteractive` y montados aquí dentro: el diálogo solo existe
          cuando el usuario lo abre, así que el SDK no se descarga en cada
          página de la app. `next/script` cachea la carga, de modo que reabrir
          el diálogo reutiliza el script ya cargado y vuelve a disparar
          `onReady`. */}
      <Script
        id="zebra-browser-print-core"
        src={BROWSER_PRINT_SDK_SRC}
        strategy="afterInteractive"
        onReady={() => {
          setCoreLoaded(true);
          handleSdkReady();
        }}
        onError={handleSdkError}
      />
      {coreLoaded && (
        <Script
          id="zebra-browser-print-zebra"
          src={BROWSER_PRINT_ZEBRA_SDK_SRC}
          strategy="afterInteractive"
        />
      )}

      <SectionTitle>Impresión Zebra</SectionTitle>
      <div className="rounded-xl border border-slate-100 dark:border-white/10 px-4 py-3">
        <div className="flex items-start gap-3">
          <PrinterIcon className="w-5 h-5 text-slate-400 shrink-0 mt-1" aria-hidden="true" />
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 flex-1 min-w-0 text-xs">
            <FormSelect
              label="Impresora detectada"
              value={selectedKey ?? ""}
              disabled={!hasDevices || isSending}
              onChange={(event) => selectDevice(event.target.value)}
              options={
                hasDevices
                  ? devices.map((device) => ({
                      value: deviceKey(device),
                      label: deviceLabel(device),
                    }))
                  : [{ value: "", label: detectionMessage(status, 0) }]
              }
            />
            <InfoField label="Conexión">
              {/* El agente no expone un campo de IP: para equipos de red el
                  `uid` ES la IP ("192.168.1.154"), y para USB es el identifi-
                  cador del dispositivo. Se muestra tal cual, con el tipo de
                  conexión al lado. */}
              <span className="font-mono">{textOrDash(selectedDevice?.uid ?? null)}</span>
              {selectedDevice?.connection && (
                <span className="ml-1.5 font-normal text-slate-400 dark:text-slate-500">
                  ({selectedDevice.connection})
                </span>
              )}
            </InfoField>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-white/10">
          <span className={`inline-flex items-center gap-2 text-xs font-medium ${tone.text}`}>
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${tone.dot}`} aria-hidden="true" />
            {detectionMessage(status, devices.length)}
          </span>
          <div className="flex items-center gap-3">
            {status !== "detectando" && status !== "cargando-sdk" && (
              <button
                type="button"
                onClick={retry}
                disabled={isSending}
                className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Reintentar detección
              </button>
            )}
            <Button
              variant="primary"
              onClick={() => {
                if (printer) void send(printer);
              }}
              disabled={printBlockedReason !== null || isSending}
              title={printBlockedReason ?? undefined}
              leftIcon={
                isSending ? (
                  <LoadingSpinnerIcon className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <PrinterIcon className="w-4 h-4" aria-hidden="true" />
                )
              }
            >
              {isSending
                ? progress.total > 1
                  ? `Enviando ${progress.current} de ${progress.total}...`
                  : "Enviando..."
                : zpls.length > 1
                  ? `Imprimir ${zpls.length} etiquetas`
                  : "Imprimir etiqueta"}
            </Button>
          </div>
        </div>

        {/* Motivo del bloqueo a la vista: el de "no hay impresora" ya lo
            explican los mensajes de estado, no se repite. */}
        {blockedReason !== null && !isSending && (
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            No se puede imprimir: {blockedReason}
          </p>
        )}

        {/* Aquí y no solo en la fila: el selector puede no estar mostrándola
            (tope de filas, búsqueda). */}
        {unconfirmed.length > 0 && (
          <div
            role="status"
            className="mt-3 rounded-xl border border-orange-200 dark:border-orange-500/25 bg-orange-50 dark:bg-orange-500/10 px-4 py-3 text-xs text-orange-800 dark:text-orange-300"
          >
            <p className="font-semibold">
              Sin confirmar: pudieron haber salido. Revisa la impresora antes de volver a enviarlas.
            </p>
            <ul className="mt-1 max-h-32 overflow-y-auto tabular-nums">
              {unconfirmed.map(({ numero, etiqueta: tag }) => (
                <li key={tag.id}>
                  Etiqueta {numero} · EPC: {printedEpc(tag.epc)}
                </li>
              ))}
            </ul>
          </div>
        )}

        {failure && (
          <p
            role="alert"
            className="mt-3 rounded-xl border border-amber-200 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300 break-words"
          >
            {failure}
          </p>
        )}

        {status === "no-detectado" && (
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            No se pudo contactar al agente local de Zebra Browser Print en este equipo.
            Verifica que esté instalado y en ejecución.
            {blockedReason === null &&
              " Mientras tanto puedes copiar el ZPL de arriba y enviarlo a la impresora por otro medio."}
            {errorDetail && (
              <span className="block mt-1 font-mono text-slate-400 dark:text-slate-500 break-all">
                {errorDetail}
              </span>
            )}
          </p>
        )}

        {status === "sin-impresoras" && (
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            El agente de Browser Print responde, pero no reporta ninguna impresora.
            Configura una impresora Zebra en Browser Print y vuelve a intentar.
          </p>
        )}
      </div>
    </div>
  );
}

/** Vista previa de la etiqueta: los datos reales disponibles de ESTE evento de
 *  impresión (su DETALLE), maquetados en HTML. `barcodeValue` viene de
 *  `etiquetas[0]`, que puede no existir (impresión registrada con
 *  `rfid_mode: false` no genera renglones en `etiquetas[]`, y el campo falta si
 *  el backend no lo manda) — ese caso lo muestra explícito
 *  `RfidLabelBarcodeGraphic`, sin inventar un valor de reemplazo. */
const RfidLabelPreview = ({ etiqueta }: { etiqueta: EtiquetaRFID }) => {
  const barcodeValue = etiqueta.etiquetas?.[0]?.barcode_value ?? null;

  return (
    <div className="rounded-xl border-2 border-dashed border-slate-200 dark:border-white/15 bg-white dark:bg-zinc-800/40 px-5 py-4">
      <p className="text-base font-bold leading-tight text-slate-800 dark:text-white truncate">
        {etiqueta.producto_nombre}
      </p>
      <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-1">
        SKU: {textOrDash(etiqueta.sku)}
      </p>
      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
        Variante: <span className="font-medium">{textOrDash(etiqueta.producto_variante_nombre)}</span>
      </p>

      <RfidLabelBarcodeGraphic barcodeValue={barcodeValue} />

      <p className="mt-3 text-sm font-bold text-slate-800 dark:text-white">
        {/* Como el ZPL del backend: `(codigo or cod_proscai).upper()` (catálogo oficial sin `codigo`). */}
        COD: {textOrDash((etiqueta.codigo_producto || etiqueta.producto_cod_proscai)?.toUpperCase())}
      </p>
    </div>
  );
};

/**
 * Elegir etiquetas, ver y copiar su ZPL, e imprimirlas. Las tres secciones
 * comparten la misma selección. El selector solo sale si hay algo que elegir:
 * sin RFID no hay EPC, y sin ZPL no hay de dónde reconstruir.
 */
function RfidLabelReprintPanel({
  etiqueta,
  onSendingChange,
}: {
  etiqueta: EtiquetaRFID;
  onSendingChange: (isSending: boolean) => void;
}) {
  const reprint = useRfidLabelReprint(etiqueta, onSendingChange);
  const { labels, selectedIds, preview, zpls, blockedReason } = reprint;

  const previewNote = () => {
    if (labels.length === 0) return null;
    if (preview.label) {
      const { numero, etiqueta: tag } = preview.label;
      return (
        `ZPL de la etiqueta ${numero} (EPC: ${printedEpc(tag.epc)})` +
        (selectedIds.size > 1 ? `, la primera de las ${selectedIds.size} seleccionadas.` : ".")
      );
    }
    return (
      "Es solo una muestra" +
      (preview.sampleNumber ? `: el ZPL de la etiqueta ${preview.sampleNumber}` : "") +
      ". Cada etiqueta sale con su propio EPC."
    );
  };
  const note = previewNote();

  return (
    <>
      {labels.length > 0 && etiqueta.zpl_enviado && <RfidLabelSelector reprint={reprint} />}

      <RfidLabelZplBlock
        zpl={preview.zpl}
        emptyMessage={LABEL_ZPL_REJECTION_MESSAGE["sin-zpl"]}
        note={
          note && (
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 italic">{note}</p>
          )
        }
        copy={{ zpls, blockedReason }}
      />

      <BrowserPrintSection reprint={reprint} />
    </>
  );
}

interface RfidLabelDetailDialogProps {
  /** Id de la impresión; `null` mantiene la consulta apagada. */
  etiquetaId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Detalle de un evento de impresión de etiqueta RFID: resumen + vista previa
 * + etiquetas a reimprimir + ZPL + detección de impresoras Zebra.
 *
 * Lee `GET /wms/etiquetas-rfid/{id}/` (`useRfidLabelDetail`): desde EC-989 el
 * listado ya no trae `etiquetas` ni `zpl_enviado`, así que `codigo_producto`,
 * el código de barras y el ZPL (el que se muestra y el que se reimprime) salen
 * SOLO del detalle, nunca de la fila.
 *
 * Las etiquetas elegidas se copian o se reimprimen con su propio EPC
 * (`RfidLabelReprintPanel`). Mientras se envían, el diálogo no se puede cerrar:
 * el usuario perdería de vista cuáles salieron y cuáles no.
 */
export function RfidLabelDetailDialog({
  etiquetaId,
  open,
  onOpenChange,
}: RfidLabelDetailDialogProps) {
  const id = etiquetaId ?? 0;
  const { data: etiqueta, isLoading, isFetching, isInitialError, isNotFound, error, refetch } =
    useRfidLabelDetail(id, open);
  const [isSending, setIsSending] = useState(false);

  // Recargar o cerrar la pestaña cortaría el envío sin dejar rastro de cuáles
  // salieron: el navegador pide confirmación mientras dure, como en "Nueva
  // impresión". "Atrás" no dispara `beforeunload`: de eso se encarga el aviso
  // de `useRfidLabelReprint` al desmontarse.
  useEffect(() => {
    if (!isSending) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Navegadores que aún exigen `returnValue` para mostrar el aviso.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isSending]);

  const handleOpenChange = (next: boolean) => {
    if (!next && isSending) {
      // `id` fijo: pulsar Esc/X varias veces reemplaza el aviso en vez de apilarlo.
      toast("Espera a que termine el envío a la impresora.", {
        id: "rfid-reprint-close-blocked",
        icon: "⏳",
      });
      return;
    }
    onOpenChange(next);
  };

  return (
    <MainDialog
      open={open}
      onOpenChange={handleOpenChange}
      maxWidth="720px"
      showCloseButton={true}
      title={
        <div className="flex items-center gap-2.5 pr-8">
          <LabelsIcon className="w-5 h-5 text-sky-500 shrink-0" />
          <div>
            <p className="text-base font-semibold leading-tight text-slate-800 dark:text-slate-100">
              Detalle de Impresión RFID
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono font-normal mt-0.5">
              {etiqueta ? etiqueta.folio : isInitialError || isNotFound ? "Error al cargar" : "Cargando…"}
            </p>
          </div>
        </div>
      }
    >
      {/* Sin datos ni error, no solo con `isLoading`: una carga sin conexión
          queda en pausa (pendiente, sin pedir) y el cuerpo quedaría vacío. */}
      {id > 0 && !etiqueta && !isInitialError && !isNotFound && (
        <Loader title="Cargando la impresión..." className="py-16" />
      )}
      {isNotFound && (
        <ErrorState
          title="Error al cargar la impresión"
          message="No tienes acceso a esta impresión o ya no existe."
        />
      )}
      {isInitialError && (
        <div className="space-y-3">
          <ErrorState
            title="Error al cargar la impresión"
            message={detailLoadErrorMessage(error, {
              subject: "la impresión",
              forbiddenFallback: "No tienes permiso para ver esta impresión.",
            })}
          />
          {/* Con el mismo criterio que el `retry` de la consulta: un 4xx
              (salvo 408 y 429) daría la misma respuesta. */}
          {isRetryableLoadError(error) && (
            <div className="flex justify-end">
              <Button variant="secondary" onClick={() => void refetch()} disabled={isFetching}>
                Reintentar
              </Button>
            </div>
          )}
        </div>
      )}

      {!isLoading && etiqueta && !isNotFound && (
        <div className="space-y-5">
          {/* Resumen */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3 px-4 py-3 rounded-xl bg-slate-50 dark:bg-white/5 text-xs">
            <InfoField label="Producto" className="col-span-2">
              {etiqueta.producto_nombre}
            </InfoField>
            <InfoField label="SKU">{textOrDash(etiqueta.sku)}</InfoField>
            <InfoField label="Estatus">
              <StatusBadge status={etiqueta.status} config={RFID_LABEL_STATUS_CONFIG} />
            </InfoField>
            <InfoField label="Variante" className="col-span-2">
              {textOrDash(etiqueta.producto_variante_nombre)}
            </InfoField>
            <InfoField label="Cantidad">{etiqueta.cantidad}</InfoField>
            <InfoField label="Fecha">
              {formatShortDate(etiqueta.created_at)} · {formatShortTime(etiqueta.created_at)}
            </InfoField>
          </div>

          {/* Vista previa */}
          <div>
            <SectionTitle>Vista previa de la etiqueta</SectionTitle>
            <RfidLabelPreview etiqueta={etiqueta} />
          </div>

          <RfidLabelReprintPanel
            key={etiqueta.id}
            etiqueta={etiqueta}
            onSendingChange={setIsSending}
          />
        </div>
      )}
    </MainDialog>
  );
}
