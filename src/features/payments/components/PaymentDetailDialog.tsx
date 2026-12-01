"use client";

import { CancellationInfo } from "@/src/components/CancellationInfo";
import { MainDialog } from "@/src/components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { StatusBadge } from "@/src/components/StatusBadge";
import { ErrorState } from "@/src/components/ErrorState";
import { LoadingSkeleton } from "@/src/components/LoadingSkeleton";
import {
  EmptyLines,
  InfoTile,
  InfoTileGrid,
  LineItemsTable,
  SectionTitle,
  textOrDash,
} from "@/src/components/DetailDialogPrimitives";
import { ReceiptIcon } from "@/src/components/Icons";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { formatMoneyValueOrDash } from "@/src/utils/formatCurrency";
import { formatShortDate } from "@/src/utils/formatDate";
import {
  MOVIMIENTO_ESTATUS_CONFIG,
  TIPO_MOVIMIENTO_CONFIG,
} from "@/src/features/bank-accounts/constants/movimientoEstatus";
import { PAGO_ESTATUS_CONFIG } from "../constants/paymentStatus";
import { useMovimientosByPago } from "../hooks/useMovimientosByPago";
import type { Pago } from "../interfaces/payment.interface";
import { getLineaFacturaLabel, getPagoLabel, sortPagoLineas } from "../utils/pagoLabels";
import { PagoPdfButton } from "./PagoPdfButton";

interface PaymentDetailDialogProps {
  /**
   * El pago, con sus líneas. Lo lee `PaymentList` de su detalle
   * (`useDialogRecord`), que lo abre al instante con su fila; este diálogo no
   * hace fetch de la cabecera ni de las líneas. Los movimientos bancarios sí
   * llevan su consulta aparte (ver `useMovimientosByPago`).
   */
  pago: Pago;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function PaymentDetailDialog({
  pago,
  open,
  onOpenChange,
}: PaymentDetailDialogProps) {
  const { movimientos, isLoading, isInitialError, error } = useMovimientosByPago(pago.id);

  // La moneda del pago es la de su cuenta bancaria (EC-904), que también es la
  // de sus movimientos. Los importes aplicados van en la misma, como en el PDF.
  // Sin ella, sin símbolo (un "$" afirmaría pesos).
  const money = (value: string) => formatMoneyValueOrDash(value, pago.moneda_nombre || null);

  return (
    <MainDialog
      open={open}
      onOpenChange={onOpenChange}
      maxWidth="900px"
      showCloseButton={true}
      title={
        <DialogHeader
          title="Detalle del Pago"
          subtitle={getPagoLabel(pago)}
          statusColor="emerald"
          icon={ReceiptIcon}
        />
      }
      headerAction={<PagoPdfButton pago={pago} />}
    >
      <div className="space-y-5">
        {pago.estatus === "Cancelado" && (
          <CancellationInfo
            title="Pago cancelado"
            motivo={pago.motivo_cancelacion}
            fecha={pago.fecha_cancelacion}
            canceladoPor={pago.cancelado_por_nombre}
          />
        )}
        <InfoTileGrid>
          <InfoTile label="Estatus">
            <StatusBadge status={pago.estatus} config={PAGO_ESTATUS_CONFIG} />
          </InfoTile>
          <InfoTile label="Proveedor">{textOrDash(pago.proveedor_nombre)}</InfoTile>
          <InfoTile label="Total pagado">
            <span className="tabular-nums">{money(pago.total_pagado)}</span>
          </InfoTile>
          <InfoTile label="Moneda">{textOrDash(pago.moneda_nombre)}</InfoTile>
          <InfoTile label="Fecha de pago">
            {/* `timeZone: "UTC"`: fecha-calendario "YYYY-MM-DD". Sin esto un
                navegador al oeste de Greenwich pinta el día anterior. */}
            {formatShortDate(pago.fecha_pago, { timeZone: "UTC" })}
          </InfoTile>
          <InfoTile label="Sucursal">{textOrDash(pago.sucursal_nombre)}</InfoTile>
          <InfoTile label="Método">{pago.metodo_pago}</InfoTile>
          <InfoTile label="Cuenta bancaria">{textOrDash(pago.cuenta_bancaria_alias)}</InfoTile>
          <InfoTile label="Referencia">{textOrDash(pago.referencia)}</InfoTile>
          <InfoTile label="Referencia de operación">
            {textOrDash(pago.referencia_operacion)}
          </InfoTile>
        </InfoTileGrid>

        {pago.observaciones && (
          <div>
            <SectionTitle>Observaciones</SectionTitle>
            <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-line">
              {pago.observaciones}
            </p>
          </div>
        )}

        {/* ── Facturas pagadas ────────────────────────────────────────── */}
        <div>
          <SectionTitle>Facturas pagadas</SectionTitle>
          {pago.pago_detalles.length === 0 ? (
            <EmptyLines>Este pago no tiene facturas aplicadas.</EmptyLines>
          ) : (
            <LineItemsTable
              head={
                <>
                  <th className="px-3 py-2 font-medium">Factura de proveedor</th>
                  <th className="px-3 py-2 font-medium text-right">Importe aplicado</th>
                  <th className="px-3 py-2 font-medium">Observaciones</th>
                </>
              }
            >
              {sortPagoLineas(pago.pago_detalles).map((linea) => (
                <tr
                  key={linea.id}
                  className="hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
                >
                  {/* Con folio, la CxP va debajo; sin folio, el rótulo ya es la CxP. */}
                  <td className="px-3 py-2 font-mono text-xs text-slate-700 dark:text-slate-200">
                    {getLineaFacturaLabel(linea)}
                    {linea.factura_proveedor_folio?.trim() && (
                      <span className="block text-slate-500 dark:text-slate-400">
                        {`CxP #${linea.cxp}`}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-800 dark:text-white">
                    {money(linea.importe_aplicado)}
                  </td>
                  <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                    {textOrDash(linea.observaciones)}
                  </td>
                </tr>
              ))}
            </LineItemsTable>
          )}
        </div>

        {/* ── Movimientos bancarios ligados ───────────────────────────── */}
        <div>
          <SectionTitle>Movimientos bancarios ligados</SectionTitle>
          {/* Los tres estados se resuelven DENTRO de la sección: el diálogo (y su
              cabecera, que ya tiene todos sus datos) nunca se desmonta por un
              fallo de esta consulta secundaria. */}
          {isInitialError ? (
            <ErrorState
              title="Error al cargar los movimientos"
              message={extractErrorMessage(error, "No se pudo cargar la información.")}
            />
          ) : isLoading ? (
            <LoadingSkeleton className="h-24" />
          ) : movimientos.length === 0 ? (
            <EmptyLines>Este pago no generó movimientos bancarios.</EmptyLines>
          ) : (
            <LineItemsTable
              head={
                <>
                  <th className="px-3 py-2 font-medium">Fecha</th>
                  <th className="px-3 py-2 font-medium">Concepto</th>
                  <th className="px-3 py-2 font-medium">Tipo</th>
                  <th className="px-3 py-2 font-medium text-right">Importe</th>
                  <th className="px-3 py-2 font-medium">Estatus</th>
                </>
              }
            >
              {movimientos.map((movimiento) => (
                <tr
                  key={movimiento.id}
                  className="hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
                >
                  <td className="px-3 py-2 whitespace-nowrap text-slate-600 dark:text-slate-300">
                    {formatShortDate(movimiento.fecha, { timeZone: "UTC" })}
                  </td>
                  <td className="px-3 py-2 text-slate-700 dark:text-slate-200">
                    {textOrDash(movimiento.concepto)}
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge
                      status={movimiento.tipo_movimiento}
                      config={TIPO_MOVIMIENTO_CONFIG}
                    />
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-800 dark:text-white">
                    {money(movimiento.importe)}
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge
                      status={movimiento.estatus}
                      config={MOVIMIENTO_ESTATUS_CONFIG}
                    />
                  </td>
                </tr>
              ))}
            </LineItemsTable>
          )}
        </div>
      </div>
    </MainDialog>
  );
}
