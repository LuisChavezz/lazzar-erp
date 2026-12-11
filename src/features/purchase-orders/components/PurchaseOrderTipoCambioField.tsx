"use client";

import { useId } from "react";
import { MoneyInput } from "@/src/components/MoneyInput";
import { sanitizeDecimalInput } from "@/src/utils/decimal";
import type { FormFieldError } from "@/src/utils/getFieldError";
import { purchaseOrderRequiresTipoCambio } from "../utils/purchaseOrderTipoCambio";

interface PurchaseOrderTipoCambioFieldProps {
  /** Código ISO de la moneda elegida; `null` = todavía no se conoce. */
  monedaCodigo: string | null;
  name: string;
  value: string;
  /** Valor canónico, sin separadores y con hasta 6 decimales. */
  onValueChange: (raw: string) => void;
  onBlur: () => void;
  error?: FormFieldError;
  className?: string;
}

/**
 * Tipo de cambio de la orden de compra (#809): pesos por unidad de su moneda.
 * Solo aparece fuera de MXN, donde el backend lo exige; en MXN no se pinta (y
 * el encabezado no lo envía). Misma etiqueta y captura que el de "Emitir
 * factura" (`InvoiceEmitDialog`).
 */
export function PurchaseOrderTipoCambioField({
  monedaCodigo,
  name,
  value,
  onValueChange,
  onBlur,
  error,
  className,
}: PurchaseOrderTipoCambioFieldProps) {
  const id = useId();
  const helpId = useId();
  if (!purchaseOrderRequiresTipoCambio(monedaCodigo)) return null;
  const moneda = monedaCodigo || "unidad";

  return (
    <div>
      <MoneyInput
        decimals={6}
        id={id}
        label={`Tipo de cambio (MXN por ${moneda})`}
        aria-describedby={helpId}
        placeholder="0.000000"
        className={className}
        name={name}
        autoComplete="off"
        value={value}
        error={error}
        onValueChange={(raw) => onValueChange(sanitizeDecimalInput(raw, 6))}
        onBlur={onBlur}
      />
      <p id={helpId} className="mt-1 ml-1 text-xs text-slate-500 dark:text-slate-400">
        Pesos por cada {moneda}. Convierte los precios de la orden al costo en pesos del
        inventario que se reciba.
      </p>
    </div>
  );
}
