"use client";

import { useId } from "react";
import { MoneyInput } from "@/src/components/MoneyInput";
import { COMPACT_FIELD_CLS } from "@/src/constants/formStyles";
import { tipoCambioInputValue } from "@/src/features/invoicing/utils/invoiceCurrency";
import { sanitizeDecimalInput } from "@/src/utils/decimal";
import type { FormFieldError } from "@/src/utils/getFieldError";
import { requiresTipoCambio } from "@/src/utils/tipoCambio";
import { tipoCambioLabel } from "@/src/utils/tipoCambioLabel";

interface SupplierInvoiceTipoCambioFieldProps {
  /** Código ISO de la moneda de la factura. */
  monedaCodigo: string | null;
  name: string;
  value: string;
  /** Valor canónico, sin separadores y con hasta 6 decimales. */
  onValueChange: (raw: string) => void;
  error?: FormFieldError;
  /**
   * Tasa de la OC elegida, como referencia: se copia solo si el usuario lo pide.
   * Sin ella (edición, u OC sin tasa) no se ofrece.
   */
  ocTipoCambio?: string | null;
  /**
   * Borrador guardado SIN tipo de cambio: vacío no se resuelve solo y hay que
   * capturarlo para registrar (`faltaTipoCambioGuardado`).
   */
  requeridoAlRegistrar?: boolean;
}

/**
 * Tipo de cambio de la factura de proveedor (nucleo-erp#1854): pesos por unidad
 * de su moneda, OPCIONAL. Solo aparece fuera de MXN.
 */
export function SupplierInvoiceTipoCambioField({
  monedaCodigo,
  name,
  value,
  onValueChange,
  error,
  ocTipoCambio = null,
  requeridoAlRegistrar = false,
}: SupplierInvoiceTipoCambioFieldProps) {
  const id = useId();
  const helpId = useId();
  if (!requiresTipoCambio(monedaCodigo)) return null;

  return (
    <div>
      <MoneyInput
        decimals={6}
        id={id}
        label={`Tipo de cambio (MXN por ${monedaCodigo || "unidad"})`}
        aria-describedby={helpId}
        placeholder="0.000000"
        className={COMPACT_FIELD_CLS}
        name={name}
        autoComplete="off"
        value={value}
        error={error}
        onValueChange={(raw) => onValueChange(sanitizeDecimalInput(raw, 6))}
      />
      <p id={helpId} className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        {requeridoAlRegistrar
          ? "Captura el que aparece en el CFDI del proveedor. Opcional en borrador; requerido para registrar."
          : "Opcional. Captura el que aparece en el CFDI del proveedor; si lo dejas vacío, se intentará usar el del DOF (solo USD) o el de la orden de compra."}
      </p>
      {ocTipoCambio && (
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="tabular-nums">
            Orden de compra: {tipoCambioLabel(monedaCodigo, ocTipoCambio)}
          </span>
          <button
            type="button"
            onClick={() => onValueChange(tipoCambioInputValue(ocTipoCambio))}
            className="font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
          >
            Usar tasa de la OC
          </button>
        </p>
      )}
    </div>
  );
}
