"use client";

import { CancellationInfo } from "@/src/components/CancellationInfo";
import { MainDialog } from "@/src/components/MainDialog";
import { StatusBadge } from "@/src/components/StatusBadge";
import {
  EmptyLines,
  InfoField,
  InfoGrid,
  InfoTile,
  InfoTileGrid,
  LineItemsTable,
  SectionTitle,
  textOrDash,
} from "@/src/components/DetailDialogPrimitives";
import { DialogHeader } from "@/src/components/DialogHeader";
import { Button } from "@/src/components/Button";
import {
  BanIcon,
  CheckCircleIcon,
  DeleteIcon,
  EditIcon,
  ExclamationTriangleIcon,
  ReceiptIcon,
  ShieldCheckIcon,
} from "@/src/components/Icons";
import { formatShortDate, formatShortDateTime } from "@/src/utils/formatDate";
import { useCuentasPorCobrar } from "@/src/features/accounts-receivable/hooks/useCuentasPorCobrar";
import {
  COBRO_ESTATUS_CONFIG,
  COBRO_METODO_PAGO_CONFIG,
  COBRO_REFERENCIA_LABELS,
} from "../constants/collectionStatus";
import {
  buildCxcIndex,
  cobroLabel,
  findMismatchedMonedas,
  isLineMonedaMismatch,
  type CobroRow,
} from "../utils/collection.utils";
import { getCobroRepPendingMessage, isCobroRepPending } from "../utils/cobroRepStamping";
import { getCobroCancelBlockReason } from "../utils/cobroCancellation";
import { getLineaFacturaLabel, sortCobroLineas } from "../utils/cobroLabels";
import { COBRO_REP_CANCELLATION_REQUESTED_HINT } from "../utils/cobroRepCancellation";
import { COBRO_REP_STATE_CONFIG, getCobroRepState } from "../utils/cobroRepState";
import {
  COBRO_DRAFT_APPLY_UNAVAILABLE_CXC_MESSAGE,
  COBRO_DRAFT_APPLY_WITHOUT_LINES_MESSAGE,
  COBRO_DRAFT_INACTIVE_ACCOUNT_MESSAGE,
} from "../utils/cobroDraft";
import { hasCobroRepFile } from "../utils/cobroRepDownload";
import { getCxcApplyBlockReason } from "../utils/cxcCobroEligibility";
import { CobroAmount } from "./CobroAmount";
import { CobroRepDownloadButtons } from "./CobroRepDownloadButtons";
import { CobroPdfButton } from "./CobroPdfButton";

interface CollectionDetailDialogProps {
  /**
   * El cobro, con sus líneas. Lo lee `CollectionList` de su detalle
   * (`useDialogRecord`), que lo abre al instante con su fila; este diálogo no
   * hace fetch del cobro. La moneda llega ya resuelta
   * (`CobroRow.moneda_codigo`); la moneda, el saldo y el estatus de cada CxC se
   * resuelven contra el listado de CxC, una sola consulta.
   */
  cobro: CobroRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Abre la confirmación de "Timbrar REP"; sin ella no se ofrece el botón. */
  onStampRep?: () => void;
  /**
   * Abre la confirmación de "Cancelar REP"; sin ella no se ofrece el botón
   * (sin permiso o sin REP cancelable, ver `canCancelCobroRep`).
   */
  onCancelRep?: () => void;
  /**
   * Abre la confirmación de "Cancelar cobro"; sin ella no se ofrece el botón
   * (sin permiso o cobro ya `Cancelado`, ver `canOfferCobroCancel`).
   */
  onCancel?: () => void;
  /**
   * Abre la edición del borrador; sin ella no se ofrece el botón (sin permiso o
   * cobro que no es `Borrador`, ver `canManageCobroDraft`).
   */
  onEdit?: () => void;
  /** Abre la confirmación de "Aplicar" el borrador (mismas condiciones que `onEdit`). */
  onApply?: () => void;
  /**
   * Abre la confirmación de "Eliminar" el borrador: solo un `Borrador` SIN folio
   * (`isDeletableCobroDraft`); con folio se ofrece "Cancelar cobro" (`onCancel`).
   */
  onDelete?: () => void;
}

export function CollectionDetailDialog({
  cobro,
  open,
  onOpenChange,
  onStampRep,
  onCancelRep,
  onCancel,
  onEdit,
  onApply,
  onDelete,
}: CollectionDetailDialogProps) {
  // Sin parámetros: la MISMA entrada de caché que la pantalla de CxC, y con las
  // `Pagada`/`Cancelada` incluidas (las líneas de cobros viejos apuntan ahí).
  const {
    cuentas,
    isLoading: isLoadingCxc,
    isInitialError: isErrorCxc,
    hasLoaded: hasLoadedCxc,
  } = useCuentasPorCobrar();

  const moneda = cobro.moneda_codigo;
  const cxcIndex = buildCxcIndex(cuentas);
  const mismatched = findMismatchedMonedas(cobro, moneda, cxcIndex);
  const cxcUnavailable = isErrorCxc;
  // Timbrado sin confirmar: la nota sustituye al botón (el backend rechaza
  // timbrar de nuevo mientras siga marcado).
  const repState = getCobroRepState(cobro);
  // Con la cancelación ya solicitada (EC-1126: sin UUID) lo explica el estado.
  const repPending = isCobroRepPending(cobro) && repState !== "cancelacion_solicitada";
  // REP timbrado (UUID e id de Facturama): descargas con permiso, nota sin él.
  // Excluye a "Timbrar REP", que exige un cobro sin `rep_uuid`.
  const repHasFile = hasCobroRepFile(cobro);
  // "Cancelar cobro": mientras las CxC cargan se muestra deshabilitado; si no se
  // pudieron cargar, se bloquea (no se puede saber si alguna factura se canceló).
  const isCxcPending = isLoadingCxc && !hasLoadedCxc;
  const cancelBlockReason = isCxcPending
    ? null
    : getCobroCancelBlockReason(cobro, hasLoadedCxc ? cxcIndex : null);
  const cancelNoteId = `cobro-${cobro.id}-cancel-note`;
  // Un borrador sin líneas se guarda, pero no se aplica: el backend pide al menos
  // una. Tampoco con su cuenta bancaria desactivada: el backend la rechaza. Ni
  // con una línea cuyo CFDI ya no admite cobros (EC-928), leída del listado de
  // CxC que este detalle ya carga. Igual que "Cancelar cobro": mientras ese
  // listado carga, deshabilitado (sin motivo, con la nota de consulta); si no se
  // pudo cargar, bloqueado (no se puede saber si alguna factura lo admite).
  const applyBlockReason =
    cobro.cobro_detalles.length === 0
      ? COBRO_DRAFT_APPLY_WITHOUT_LINES_MESSAGE
      : cobro.cuenta_bancaria_activa === false
        ? COBRO_DRAFT_INACTIVE_ACCOUNT_MESSAGE
        : isCxcPending
          ? null
          : !hasLoadedCxc
            ? COBRO_DRAFT_APPLY_UNAVAILABLE_CXC_MESSAGE
            : // Aquí las líneas no llevan aviso propio: se listan todos los motivos.
          [
            ...new Set(
              cobro.cobro_detalles.flatMap((linea) => {
                const cxc = cxcIndex.get(linea.cxc);
                const reason = cxc ? getCxcApplyBlockReason(cxc, "savedDraft") : null;
                return reason ? [reason] : [];
              }),
            ),
          ].join(" ") || null;
  const isApplyPending = applyBlockReason === null && isCxcPending;
  const canApply = applyBlockReason === null && !isCxcPending;
  const applyNoteId = `cobro-${cobro.id}-apply-note`;

  return (
    <MainDialog
      open={open}
      onOpenChange={onOpenChange}
      maxWidth="900px"
      showCloseButton={true}
      title={
        <DialogHeader
          title="Detalle del Cobro"
          subtitle={cobroLabel(cobro)}
          statusColor="emerald"
          icon={ReceiptIcon}
        />
      }
      headerAction={<CobroPdfButton cobro={cobro} />}
    >
      <div className="space-y-5">
        {cobro.estatus === "Cancelado" && (
          <CancellationInfo
            title="Cobro cancelado"
            motivo={cobro.motivo_cancelacion}
            fecha={cobro.fecha_cancelacion}
            canceladoPor={cobro.cancelado_por_nombre}
          />
        )}
        {/* Encabezado: lo que se busca primero al abrir el cobro. */}
        <InfoTileGrid>
          <InfoTile label="Estatus">
            <StatusBadge status={cobro.estatus} config={COBRO_ESTATUS_CONFIG} />
          </InfoTile>
          <InfoTile label="Cliente">{textOrDash(cobro.cliente_nombre)}</InfoTile>
          <InfoTile label="Total cobrado">
            <span className="tabular-nums">
              <CobroAmount value={cobro.total_cobrado} moneda={moneda} />
            </span>
          </InfoTile>
          <InfoTile label="Fecha de cobro">
            {/* `timeZone: "UTC"`: fecha-calendario "YYYY-MM-DD". */}
            {formatShortDate(cobro.fecha_cobro, { timeZone: "UTC" })}
          </InfoTile>
          {/* La deriva el backend de las facturas de las líneas: «—» en un Borrador sin líneas. */}
          <InfoTile label="Sucursal">{textOrDash(cobro.sucursal_nombre)}</InfoTile>
          <InfoTile label="Cuenta bancaria">{textOrDash(cobro.cuenta_bancaria_alias)}</InfoTile>
          <InfoTile label="Método">
            <StatusBadge status={cobro.metodo_pago} config={COBRO_METODO_PAGO_CONFIG} />
          </InfoTile>
          <InfoTile label="Referencia">
            {COBRO_REFERENCIA_LABELS[cobro.referencia] ?? cobro.referencia}
          </InfoTile>
          <InfoTile label="Referencia de operación">
            {textOrDash(cobro.referencia_operacion)}
          </InfoTile>
          <InfoTile label="Moneda">{textOrDash(moneda)}</InfoTile>
        </InfoTileGrid>
        {/* Acciones del borrador y "Cancelar cobro": solo aquí, no en el menú de
            la fila. Cada diálogo vive en `CollectionList`. */}
        {(onEdit || onApply || onDelete) && (
          <div className="flex flex-col items-end gap-1.5">
            <div className="flex flex-wrap items-center justify-end gap-2">
              {onDelete && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={onDelete}
                  className="text-rose-600! dark:text-rose-400!"
                >
                  <DeleteIcon className="w-4 h-4" aria-hidden="true" />
                  Eliminar
                </Button>
              )}
              {onEdit && (
                <Button type="button" variant="secondary" onClick={onEdit}>
                  <EditIcon className="w-4 h-4" aria-hidden="true" />
                  Editar
                </Button>
              )}
              {onApply && (
                <Button
                  type="button"
                  variant="primary"
                  onClick={onApply}
                  disabled={!canApply}
                  aria-describedby={canApply ? undefined : applyNoteId}
                >
                  <CheckCircleIcon className="w-4 h-4" aria-hidden="true" />
                  Aplicar
                </Button>
              )}
            </div>
            {onApply && !canApply && (
              <p id={applyNoteId} className="max-w-md text-right text-xs text-slate-500 dark:text-slate-400">
                {isApplyPending ? "Consultando las cuentas por cobrar del cobro…" : applyBlockReason}
              </p>
            )}
          </div>
        )}

        {onCancel && (
          <div className="flex flex-col items-end gap-1.5">
            <Button
              type="button"
              variant="secondary"
              onClick={onCancel}
              disabled={isCxcPending || cancelBlockReason !== null}
              aria-describedby={isCxcPending || cancelBlockReason ? cancelNoteId : undefined}
              className="text-rose-600! dark:text-rose-400!"
            >
              <BanIcon className="w-4 h-4" aria-hidden="true" />
              Cancelar cobro
            </Button>
            {(isCxcPending || cancelBlockReason) && (
              <p id={cancelNoteId} className="max-w-md text-right text-xs text-slate-500 dark:text-slate-400">
                {isCxcPending ? "Consultando las cuentas por cobrar del cobro…" : cancelBlockReason}
              </p>
            )}
          </div>
        )}

        {mismatched.length > 0 && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
          >
            <ExclamationTriangleIcon className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              {`La cuenta bancaria del cobro está en ${moneda}, pero hay facturas aplicadas en ${mismatched.join(", ")}. Las líneas marcadas abajo muestran cada importe con su moneda: el importe aplicado va en ${moneda}, la moneda de la cuenta, y el saldo en la moneda de su factura.`}
            </p>
          </div>
        )}

        {cobro.observaciones && (
          <div>
            <SectionTitle>Observaciones</SectionTitle>
            <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-line">
              {cobro.observaciones}
            </p>
          </div>
        )}

        {/* ── Complemento de pago (REP) ───────────────────────────────── */}
        <div>
          <div className="flex items-start justify-between gap-3">
            <SectionTitle>Complemento de pago (REP)</SectionTitle>
            {/* Solo con permiso y un cobro timbrable (`canStampCobroRep`, lo
                decide `CollectionList`); el diálogo vive allá. */}
            {onStampRep && (
              <Button type="button" variant="primary" onClick={onStampRep} className="mb-2">
                <ShieldCheckIcon className="w-4 h-4" aria-hidden="true" />
                Timbrar REP
              </Button>
            )}
            {/* Con permiso y un REP cancelable (`canCancelCobroRep`, en
                cualquier estatus del cobro); el diálogo vive en `CollectionList`. */}
            {onCancelRep && (
              <Button
                type="button"
                variant="secondary"
                onClick={onCancelRep}
                className="mb-2 text-rose-600! dark:text-rose-400!"
              >
                <BanIcon className="w-4 h-4" aria-hidden="true" />
                Cancelar REP
              </Button>
            )}
          </div>
          {/* Sin permiso aparte (EC-859): basta ver el cobro. */}
          {repHasFile && <CobroRepDownloadButtons cobro={cobro} />}
          {repPending && (
            <div
              role="status"
              className="mb-2 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
            >
              <ExclamationTriangleIcon className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <p>{getCobroRepPendingMessage(cobro)}</p>
            </div>
          )}
          <div className="px-4 py-3 rounded-xl bg-slate-50 dark:bg-white/5">
            <InfoGrid>
              <InfoField label="Estado">
                <span
                  title={
                    repState === "cancelacion_solicitada"
                      ? COBRO_REP_CANCELLATION_REQUESTED_HINT
                      : undefined
                  }
                >
                  <StatusBadge status={repState} config={COBRO_REP_STATE_CONFIG} />
                </span>
              </InfoField>
              <InfoField label="UUID">
                <span className="font-mono text-[11px] break-all">{textOrDash(cobro.rep_uuid)}</span>
              </InfoField>
              <InfoField label="Fecha de timbrado">
                {cobro.rep_fecha_timbrado ? formatShortDateTime(cobro.rep_fecha_timbrado) : "—"}
              </InfoField>
              {repState === "cancelado_sat" && (
                <>
                  <InfoField label="UUID cancelado">
                    <span className="font-mono text-[11px] break-all">
                      {textOrDash(cobro.rep_cancelado_uuid)}
                    </span>
                  </InfoField>
                  <InfoField label="Fecha de cancelación">
                    {cobro.rep_fecha_cancelacion
                      ? formatShortDateTime(cobro.rep_fecha_cancelacion)
                      : "—"}
                  </InfoField>
                </>
              )}
            </InfoGrid>
          </div>
        </div>

        {/* ── Facturas aplicadas ──────────────────────────────────────── */}
        <div>
          <SectionTitle>Facturas aplicadas</SectionTitle>
          {cxcUnavailable && (
            <p className="mb-2 text-xs text-amber-700 dark:text-amber-400">
              No se pudieron cargar las cuentas por cobrar: no se muestran la moneda ni el saldo de cada factura.
            </p>
          )}
          {cobro.cobro_detalles.length === 0 ? (
            <EmptyLines>Este cobro no tiene facturas aplicadas.</EmptyLines>
          ) : (
            <LineItemsTable
              head={
                <>
                  <th className="px-3 py-2 font-medium">Factura</th>
                  <th className="px-3 py-2 font-medium">Moneda</th>
                  <th className="px-3 py-2 font-medium text-right">Saldo actual</th>
                  <th className="px-3 py-2 font-medium text-right">Importe aplicado</th>
                  <th className="px-3 py-2 font-medium">Observaciones</th>
                </>
              }
            >
              {sortCobroLineas(cobro.cobro_detalles).map((linea) => {
                const cxc = cxcIndex.get(linea.cxc);
                const pending = !cxc && isLoadingCxc;
                const lineMoneda = cxc?.moneda_codigo || null;
                // La misma regla que alimenta el aviso (`findMismatchedMonedas`).
                // Una línea así lleva su marca y el código junto a cada importe;
                // las que coinciden conservan su aspecto.
                const isMismatch = isLineMonedaMismatch(moneda, cxc);
                return (
                  <tr
                    key={linea.id}
                    className={`transition-colors ${
                      isMismatch
                        ? // Fondo + filete izquierdo (sombra interior: un `border-left` en
                          // un `<tr>` no se pinta con bordes colapsados), visible
                          // en claro y en oscuro.
                          "bg-amber-100 hover:bg-amber-100/80 dark:bg-amber-500/20 dark:hover:bg-amber-500/25 shadow-[inset_3px_0_0_var(--color-amber-500)]"
                        : "hover:bg-slate-50 dark:hover:bg-white/5"
                    }`}
                  >
                    <td className="px-3 py-2 font-mono text-xs text-slate-700 dark:text-slate-200">
                      <span className="inline-flex items-center gap-1.5">
                        {isMismatch && (
                          <ExclamationTriangleIcon
                            className="h-3.5 w-3.5 shrink-0 text-amber-500"
                            role="img"
                            aria-label={`Factura en ${lineMoneda}, distinta de la moneda del cobro (${moneda})`}
                          >
                            <title>{`Factura en ${lineMoneda}, distinta de la moneda del cobro (${moneda})`}</title>
                          </ExclamationTriangleIcon>
                        )}
                        {getLineaFacturaLabel(linea)}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
                      {pending ? "…" : cxc?.moneda_codigo ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                      {/* El saldo es de la CxC: va en la moneda de SU factura. */}
                      {pending ? (
                        "…"
                      ) : cxc ? (
                        <CobroAmount value={cxc.saldo} moneda={lineMoneda} showCode={isMismatch} />
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-800 dark:text-white">
                      <CobroAmount value={linea.importe_aplicado} moneda={moneda} showCode={isMismatch} />
                    </td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                      {textOrDash(linea.observaciones)}
                    </td>
                  </tr>
                );
              })}
            </LineItemsTable>
          )}
        </div>
      </div>
    </MainDialog>
  );
}
