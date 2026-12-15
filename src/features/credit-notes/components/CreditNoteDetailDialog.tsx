"use client";

import { CancellationInfo } from "@/src/components/CancellationInfo";
import { MainDialog } from "@/src/components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { StatusBadge } from "@/src/components/StatusBadge";
import { ErrorState } from "@/src/components/ErrorState";
import { LoadingSkeleton } from "@/src/components/LoadingSkeleton";
import {
  EmptyLines,
  InfoField,
  InfoTile,
  InfoTileGrid,
  LineItemsTable,
  SectionTitle,
  textOrDash,
} from "@/src/components/DetailDialogPrimitives";
import { Button } from "@/src/components/Button";
import { FormErrorBanner } from "@/src/components/FormErrorBanner";
import { BanIcon, CheckCircleIcon, NotaCreditoIcon, ShieldCheckIcon, SyncIcon } from "@/src/components/Icons";
import { useSession } from "next-auth/react";
import { financeWriteBlock, getFinanceWriteState } from "@/src/utils/financeWrite";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import {
  formatMoneyValueOrDash,
  formatQuantityValue,
} from "@/src/utils/formatCurrency";
import { formatShortDate, formatShortDateTime } from "@/src/utils/formatDate";
import { useInvoiceRetrieveFresh } from "@/src/features/invoicing/hooks/useInvoiceRetrieveFresh";
import { DocumentActionWithDialog } from "@/src/features/invoicing/components/DocumentActionWithDialog";
import { NOTA_CREDITO_ESTATUS_CONFIG } from "../constants/creditNoteStatus";
import type { NotaCredito } from "../interfaces/credit-note.interface";
import {
  CREDIT_NOTE_EMIT_PERMISSION_REASON,
  CREDIT_NOTE_STAMP_PENDING_LABEL,
  CREDIT_NOTE_WRITE_PERMISSION_REASON,
  creditNoteStampPendingHint,
  canReconcileCreditNoteCfdi,
  canStampCreditNote,
  getCreditNoteStampBlockReason,
  isCreditNoteStampPending,
  type RelatedInvoiceStampState,
} from "../utils/creditNoteStamping";
import { getCreditNoteBreakdownBlockReason } from "../utils/creditNoteBreakdown";
import {
  CANCEL_CANCELLED_CREDIT_NOTE_CFDI_LABEL,
  getCancelledCreditNoteCfdiBlock,
  getCreditNoteCfdiCancellationStatus,
  isCancelledCreditNoteCfdiOffered,
} from "../utils/creditNoteCancellation";
import { CreditNoteStampDialog } from "./CreditNoteStampDialog";
import { CancelledCreditNoteCfdiCancelDialog } from "./CancelledCreditNoteCfdiCancelDialog";
import { CreditNoteCfdiReconcileDialog } from "./CreditNoteCfdiReconcileDialog";
import { CreditNoteDialogDescription } from "./CreditNoteDialogDescription";
import { CreditNotePdfActions } from "./CreditNotePdfActions";

interface CreditNoteDetailDialogProps {
  /**
   * La nota, con `nota_credito_detalles` anidado. La lee el listado
   * (`useCreditNoteDialogNota`), que la abre al instante con su fila; este
   * diálogo no la pide.
   */
  nota: NotaCredito;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Motivo con que Facturama rechazó la última emisión de este borrador desde el
   * listado (`getEmitRejectedDraftDetail`), o `null`. Solo se pinta mientras la
   * nota siga en `Borrador`.
   */
  emitRejection?: string | null;
  /**
   * "Emitir nota" desde el detalle, para reintentar tras un rechazo. Solo lo
   * pasa el listado, que es dueño de la confirmación y del candado por fila; sin
   * él (detalle por id) no se ofrece.
   */
  onEmitir?: () => void;
  /** La emisión de esta nota está en vuelo (candado por fila del listado). */
  isEmitting?: boolean;
}

/**
 * Título del diálogo: insignia del ícono, rótulo y folio (o `#id`), con
 * `DialogHeader` como el resto de los detalles de Finanzas. Lo comparten el
 * detalle del listado y el detalle por id.
 */
export function CreditNoteDialogTitle({ label }: { label: string }) {
  return (
    <DialogHeader
      title="Detalle de la Nota de Crédito"
      subtitle={label}
      statusColor="violet"
      icon={NotaCreditoIcon}
    />
  );
}

export function CreditNoteDetailDialog({
  nota,
  open,
  onOpenChange,
  emitRejection = null,
  onEmitir,
  isEmitting = false,
}: CreditNoteDetailDialogProps) {
  const isDraft = nota.estatus === "Borrador";
  return (
    <MainDialog
      open={open}
      onOpenChange={onOpenChange}
      maxWidth="900px"
      showCloseButton={true}
      title={<CreditNoteDialogTitle label={nota.folio || `#${nota.id}`} />}
      headerAction={<CreditNotePdfActions nota={nota} />}
    >
      <CreditNoteDialogDescription>
        Datos, CFDI y conceptos de la nota de crédito.
      </CreditNoteDialogDescription>
      {isDraft && onEmitir && (
        <CreditNoteEmitPanel
          notaId={nota.id}
          breakdownBlockReason={getCreditNoteBreakdownBlockReason(nota)}
          rejection={emitRejection}
          onEmitir={onEmitir}
          isEmitting={isEmitting}
        />
      )}
      <CreditNoteDetailBody nota={nota} />
    </MainDialog>
  );
}

/**
 * Emisión de un borrador desde su detalle: el motivo del último rechazo de
 * Facturama (si lo hubo) y "Emitir nota" para reintentar. No hay editor de
 * borradores: si el rechazo está en los importes de la nota, la corrección es
 * eliminar el borrador y capturarla de nuevo; si está en los datos fiscales de
 * la factura o del cliente, se corrigen allá y se reintenta aquí.
 */
function CreditNoteEmitPanel({
  notaId,
  breakdownBlockReason,
  rejection,
  onEmitir,
  isEmitting,
}: {
  notaId: number;
  /** Borrador anterior a nucleo-erp#1549 que no cuadra: no se emite (`creditNoteBreakdown`). */
  breakdownBlockReason: string | null;
  rejection: string | null;
  onEmitir: () => void;
  isEmitting: boolean;
}) {
  const { data: session, status: sessionStatus } = useSession();
  // Mientras la sesión carga se bloquea SIN motivo (`financeWriteBlock`).
  const emitBlock = financeWriteBlock(
    getFinanceWriteState(session?.user, sessionStatus),
    CREDIT_NOTE_EMIT_PERMISSION_REASON,
  );
  const canEmit = !emitBlock.disabled && breakdownBlockReason === null;
  // El permiso manda sobre el desglose, como en el resto del módulo.
  const blockedNote = emitBlock.description ?? breakdownBlockReason;
  const rejectionId = `credit-note-${notaId}-emit-rejection`;
  const blockedNoteId = `credit-note-${notaId}-emit-blocked`;
  const describedBy = [rejection ? rejectionId : null, blockedNote ? blockedNoteId : null]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="mb-5 space-y-3">
      <FormErrorBanner message={rejection} id={rejectionId} />
      <div className="flex flex-col items-end gap-2">
        {/* Sin permiso: BLOQUEADO pero enfocable (`aria-disabled`, como
            `DocumentActionWithDialog`), descrito por su motivo. */}
        <Button
          type="button"
          variant="secondary"
          onClick={canEmit ? onEmitir : undefined}
          disabled={isEmitting}
          aria-disabled={!canEmit || undefined}
          aria-describedby={describedBy || undefined}
          className="aria-disabled:opacity-60 aria-disabled:cursor-not-allowed!"
        >
          <CheckCircleIcon className="w-4 h-4" aria-hidden="true" />
          {isEmitting ? "Emitiendo..." : rejection ? "Volver a emitir" : "Emitir nota"}
        </Button>
        {blockedNote && (
          <p id={blockedNoteId} className="text-xs text-slate-500 dark:text-slate-400 max-w-xs text-right">
            {blockedNote}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Timbre de la nota y su acción "Timbrar", compartidos por los dos diálogos de
 * detalle (desde el listado y por id).
 *
 * - Con `cfdi_uuid`: folio fiscal y fecha de timbrado, como la cabecera de la
 *   factura.
 * - Con `cfdi_pendiente`: el indicador de pendiente en el mismo lugar.
 * - "Timbrar" solo con `E-FIN-FACTURAS` y una `Emitida` sin CFDI ni timbrado
 *   pendiente (`canStampCreditNote`). Bloqueado y descrito por su nota mientras
 *   la factura relacionada carga, no se pudo consultar, no está timbrada o está
 *   cancelada (`getCreditNoteStampBlockReason`).
 * - "Conciliar con Facturama" solo con `E-FIN-FACTURAS` y el timbrado
 *   pendiente (`canReconcileCreditNoteCfdi`, EC-709), en el lugar de "Timbrar".
 * - Con CFDI, el estado de su cancelación ante el SAT (nucleo-erp#1885):
 *   cancelado, solicitada y pendiente de aceptar, o vigente en una nota ya
 *   cancelada (`getCreditNoteCfdiCancellationStatus`). En ese último caso,
 *   "Cancelar CFDI ante el SAT" (`isCancelledCreditNoteCfdiOffered`): bloqueado
 *   y descrito por su nota sin `E-FIN-FACTURAS` o con el timbrado pendiente.
 */
function CreditNoteCfdiSection({
  nota,
  invoice,
}: {
  nota: NotaCredito;
  invoice: RelatedInvoiceStampState;
}) {
  const { data: session, status: sessionStatus } = useSession();
  const canStamp = canStampCreditNote(nota, session?.user);
  // Una nota anterior a nucleo-erp#1549 que no cuadra no se timbra (`timbrar/`
  // responde 400): se dice por qué y cómo salir, antes que el estado de la factura.
  const stampBlockReason = canStamp
    ? (getCreditNoteBreakdownBlockReason(nota) ?? getCreditNoteStampBlockReason(invoice))
    : null;
  const pending = !nota.cfdi_uuid && isCreditNoteStampPending(nota);
  const canReconcile = canReconcileCreditNoteCfdi(nota, session?.user);
  const stampNoteId = `credit-note-${nota.id}-stamp-note`;
  const cancellationStatus = getCreditNoteCfdiCancellationStatus(nota);
  const cancelCfdiOffered = isCancelledCreditNoteCfdiOffered(nota);
  const cancelCfdiBlock = getCancelledCreditNoteCfdiBlock(
    nota,
    getFinanceWriteState(session?.user, sessionStatus),
    CREDIT_NOTE_WRITE_PERMISSION_REASON,
  );
  const cancelCfdiBlockReason = cancelCfdiOffered ? cancelCfdiBlock.reason : null;
  const cancelCfdiNoteId = `credit-note-${nota.id}-cancel-cfdi-note`;

  // Sin timbre, sin pendiente y sin acción no hay nada que mostrar, pero la
  // sección NO se desmonta: se oculta. Así `DocumentActionWithDialog` sigue
  // montado y una confirmación abierta se cierra normal aunque la nota deje de
  // ser timbrable (el precheck la encontró cancelada, p. ej.); el diálogo va en
  // un portal y no lo afecta el `hidden`.
  const hasContent = Boolean(nota.cfdi_uuid) || pending || canStamp;

  return (
    <div
      className={
        hasContent
          ? "flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 px-4 py-3 rounded-xl bg-slate-50 dark:bg-white/5 text-xs"
          : "hidden"
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 min-w-0">
        {nota.cfdi_uuid ? (
          <>
            <InfoField label="Folio fiscal (UUID)">
              <span className="font-mono break-all select-all">{nota.cfdi_uuid}</span>
            </InfoField>
            <InfoField label="Fecha de timbrado">
              {formatShortDateTime(nota.cfdi_fecha_timbrado)}
            </InfoField>
            {cancellationStatus && (
              <InfoField label="Estado ante el SAT">
                <span
                  className={
                    cancellationStatus.tone === "cancelled"
                      ? "text-orange-600 dark:text-orange-400 font-medium"
                      : cancellationStatus.tone === "pending"
                        ? "text-fuchsia-600 dark:text-fuchsia-400 font-medium"
                        : "text-amber-600 dark:text-amber-400 font-medium"
                  }
                >
                  {cancellationStatus.label}
                </span>
                {cancellationStatus.hint && (
                  <span className="block text-[11px] font-normal text-slate-500 dark:text-slate-400">
                    {cancellationStatus.hint}
                  </span>
                )}
              </InfoField>
            )}
          </>
        ) : pending ? (
          <InfoField label="Estado del CFDI">
            <span className="text-amber-600 dark:text-amber-400 font-medium">
              {CREDIT_NOTE_STAMP_PENDING_LABEL}
            </span>
            <span className="block text-[11px] font-normal text-slate-500 dark:text-slate-400">
              {creditNoteStampPendingHint(canReconcile)}
            </span>
          </InfoField>
        ) : (
          <InfoField label="Estado del CFDI">Sin timbrar</InfoField>
        )}
      </div>
      {/* Siempre montado (ver `hasContent`): cuando `canStamp` pasa a `false`,
          `DocumentActionWithDialog` retira el botón pero mantiene el diálogo
          abierto hasta que se cierre. */}
      <div className="flex flex-col gap-2 sm:items-end shrink-0">
        <DocumentActionWithDialog
          offered={canStamp}
          blockedNoteId={stampBlockReason ? stampNoteId : undefined}
          icon={ShieldCheckIcon}
          label="Timbrar"
          renderDialog={(dialog) => <CreditNoteStampDialog nota={nota} {...dialog} />}
        />
        <DocumentActionWithDialog
          offered={canReconcile}
          icon={SyncIcon}
          label="Conciliar con Facturama"
          renderDialog={(dialog) => <CreditNoteCfdiReconcileDialog nota={nota} {...dialog} />}
        />
        <DocumentActionWithDialog
          offered={cancelCfdiOffered}
          // Bloqueado también mientras la sesión carga, sin nota que lo describa.
          blockedNoteId={cancelCfdiBlock.blocked ? cancelCfdiNoteId : undefined}
          icon={BanIcon}
          label={CANCEL_CANCELLED_CREDIT_NOTE_CFDI_LABEL}
          className="text-rose-600! dark:text-rose-400!"
          renderDialog={(dialog) => <CancelledCreditNoteCfdiCancelDialog nota={nota} {...dialog} />}
        />
        {stampBlockReason && (
          <p id={stampNoteId} className="text-xs text-slate-500 dark:text-slate-400 max-w-xs sm:text-right">
            {stampBlockReason}
          </p>
        )}
        {cancelCfdiBlockReason && (
          <p id={cancelCfdiNoteId} className="text-xs text-slate-500 dark:text-slate-400 max-w-xs sm:text-right">
            {cancelCfdiBlockReason}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Contenido del detalle (sin el marco del diálogo), para que el envoltorio por
 * id (`CreditNoteDetailByIdDialog`) lo monte dentro de SU único `MainDialog`
 * sin cambiar de diálogo al terminar de cargar.
 */
export function CreditNoteDetailBody({ nota }: { nota: NotaCredito }) {
  /**
   * La FACTURA sí necesita su propia consulta, por dos razones que se resuelven
   * de una sola vez:
   *
   *  1. La línea de la nota solo expone `factura_detalle` como id. "Concepto
   *     #47" no le dice nada a nadie: el nombre del producto y lo que se facturó
   *     originalmente viven en `factura_detalles`.
   *  2. La moneda es la de la factura. El listado y el retrieve de la nota ya
   *     traen su `moneda_nombre`, pero este detalle la sigue tomando de la
   *     consulta que ya hacía falta por (1).
   *
   *  3. La regla de "Timbrar" depende de su timbre y de si está cancelada.
   *
   * Por (3) se lee FRESCA en cada apertura (`useInvoiceRetrieveFresh`, staleTime
   * 0): la factura pudo timbrarse o cancelarse en otra sesión, que no invalida
   * esta caché. Misma llave que `useInvoiceDetail` (`["invoice-detail", id]`),
   * así que mientras refresca se pinta la copia en caché.
   */
  const {
    data: factura,
    isLoading,
    isError,
    error,
    isFetching,
    isFetchedAfterMount,
  } = useInvoiceRetrieveFresh(nota.factura);

  // Timbre de la factura para la regla de "Timbrar". La copia en caché NO
  // decide mientras llega la lectura fresca de esta apertura (pudo cancelarse
  // en otra sesión); si esa lectura falla, se usa la copia; sin datos, no
  // disponible.
  const invoiceStampState: RelatedInvoiceStampState =
    isLoading || (isFetching && !isFetchedAfterMount)
      ? { status: "loading" }
      : factura
        ? { status: "loaded", invoice: factura }
        : { status: "unavailable" };

  const monedaCodigo = factura?.moneda_nombre ?? null;

  /**
   * Formatea un importe SIN comprometerse con una moneda que todavía no se
   * conoce.
   *
   * Mientras la factura carga —y PARA SIEMPRE si su consulta falla— no hay
   * código: una nota sobre una factura en USD no puede pintarse con símbolo de
   * pesos. Con `null` el helper pinta el número con dos decimales y sin
   * símbolo, igual que con un código que `Intl` no reconozca.
   */
  const money = (value: string) => formatMoneyValueOrDash(value, monedaCodigo);

  /** Concepto de la factura al que apunta una línea, si la factura ya cargó. */
  const conceptoDe = (facturaDetalleId: number) =>
    factura?.factura_detalles.find((detalle) => detalle.id === facturaDetalleId);

  return (
      <div className="space-y-5">
        {nota.estatus === "Cancelada" && (
          <CancellationInfo
            title="Nota de crédito cancelada"
            motivo={nota.motivo_cancelacion}
            fecha={nota.fecha_cancelacion}
            canceladoPor={nota.cancelado_por_nombre}
          />
        )}
        {/* Cabecera en mosaicos. */}
        <InfoTileGrid>
          <InfoTile label="Estatus">
            <StatusBadge status={nota.estatus} config={NOTA_CREDITO_ESTATUS_CONFIG} />
          </InfoTile>
          <InfoTile label="Cliente">{textOrDash(nota.cliente_nombre)}</InfoTile>
          <InfoTile label="Factura">
            {textOrDash(nota.factura_folio) === "—" ? `#${nota.factura}` : nota.factura_folio}
          </InfoTile>
          <InfoTile label="Fecha de emisión">
            {/* `timeZone: "UTC"`: fecha-calendario "YYYY-MM-DD". La fija el
                backend (`auto_now_add`) y es nullable en el modelo. */}
            {nota.fecha_emision ? formatShortDate(nota.fecha_emision, { timeZone: "UTC" }) : "—"}
          </InfoTile>
          <InfoTile label="Motivo">{textOrDash(nota.motivo)}</InfoTile>
          <InfoTile label="Subtotal">
            <span className="tabular-nums">{money(nota.subtotal)}</span>
          </InfoTile>
          <InfoTile label="Impuestos">
            <span className="tabular-nums">{money(nota.impuestos)}</span>
          </InfoTile>
          <InfoTile label="Total acreditado">
            <span className="tabular-nums">{money(nota.total)}</span>
          </InfoTile>
        </InfoTileGrid>

        <CreditNoteCfdiSection nota={nota} invoice={invoiceStampState} />

        {/* La moneda vive en la factura, no en la nota. Si la consulta ya
            terminó y aun así no se conoce —falló, o la factura no la expone—,
            los importes quedan sin símbolo para siempre; se dice por qué, en
            lugar de dejar al usuario mirando números pelones. Durante la carga
            no se avisa nada: el estado es momentáneo. */}
        {!isLoading && !factura?.moneda_nombre && (
          <p className="text-xs text-amber-600 dark:text-amber-400 px-1">
            Importes sin símbolo de moneda: no se pudo determinar la moneda de la
            factura.
          </p>
        )}

        {/* Qué significa el estatus en términos de saldo, que es lo que el
            usuario necesita saber al abrir el documento. */}
        <p className="text-xs text-slate-500 dark:text-slate-400 px-1">
          {nota.estatus === "Emitida"
            ? `Esta nota descontó ${money(nota.total)} del saldo por cobrar de la factura.`
            : nota.estatus === "Borrador"
              ? "Este borrador no ha tocado el saldo por cobrar de la factura."
              : "Esta nota está cancelada; si había acreditado un importe, ya se devolvió al saldo de la factura."}
        </p>

        {nota.observaciones && (
          <div>
            <SectionTitle>Observaciones</SectionTitle>
            <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-line">
              {nota.observaciones}
            </p>
          </div>
        )}

        {/* ── Conceptos acreditados ───────────────────────────────────── */}
        <div>
          <SectionTitle>Conceptos acreditados</SectionTitle>
          {nota.nota_credito_detalles.length === 0 ? (
            <EmptyLines>
              Esta nota no desglosa conceptos. El importe acreditado es el total del
              documento.
            </EmptyLines>
          ) : (
            <>
              {/* Los tres estados de la consulta de la factura se resuelven DENTRO
                  de la sección: el diálogo (y su cabecera, que ya tiene todos sus
                  datos) nunca se desmonta por un fallo de esta consulta
                  secundaria. Ante un error se pinta el aviso y la tabla igual,
                  con los ids en lugar de los nombres. */}
              {isError && (
                <div className="mb-3">
                  <ErrorState
                    title="No se pudo cargar la factura"
                    message={extractErrorMessage(
                      error,
                      "Los conceptos se muestran sin nombre de producto.",
                    )}
                  />
                </div>
              )}
              {isLoading ? (
                <LoadingSkeleton className="h-24" />
              ) : (
                <LineItemsTable
                  head={
                    <>
                      <th className="px-3 py-2 font-medium">Concepto</th>
                      <th className="px-3 py-2 font-medium text-right">Cantidad</th>
                      <th className="px-3 py-2 font-medium text-right">
                        Precio unitario
                      </th>
                      <th className="px-3 py-2 font-medium text-right">Impuesto</th>
                      <th className="px-3 py-2 font-medium text-right">Subtotal</th>
                      <th className="px-3 py-2 font-medium text-right">Total</th>
                    </>
                  }
                >
                  {nota.nota_credito_detalles.map((linea) => {
                    const concepto = conceptoDe(linea.factura_detalle);
                    return (
                      <tr
                        key={linea.id}
                        className="hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
                      >
                        <td className="px-3 py-2 text-slate-700 dark:text-slate-200">
                          {concepto?.producto_nombre ?? (
                            <span className="font-mono text-xs">
                              {`Concepto #${linea.factura_detalle}`}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                          {formatQuantityValue(linea.cantidad)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                          {money(linea.precio_unitario)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                          {money(linea.impuesto)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                          {money(linea.subtotal)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-800 dark:text-white">
                          {money(linea.total)}
                        </td>
                      </tr>
                    );
                  })}
                </LineItemsTable>
              )}
              {/* El desglose es DOCUMENTAL: el importe que movió el saldo es
                  `nota.total`, no esta suma. Se dice explícitamente para que
                  nadie lea la tabla como el origen del crédito. */}
              <p className="mt-2 text-xs text-slate-400 dark:text-slate-500">
                Los conceptos describen qué se acredita. El importe acreditado a la
                factura es el total de la nota.
              </p>
            </>
          )}
        </div>
      </div>
  );
}
