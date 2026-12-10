"use client";

import { forwardRef, type ComponentPropsWithoutRef } from "react";
import { NumericFormat, type NumberFormatValues, type SourceInfo } from "react-number-format";
import { FormInput } from "./FormInput";

type FormInputProps = ComponentPropsWithoutRef<typeof FormInput>;

export interface MoneyInputProps
  extends Omit<
    FormInputProps,
    "value" | "defaultValue" | "onChange" | "type" | "inputMode" | "forceUppercase"
  > {
  /**
   * Valor del campo tal como lo guarda el formulario: string decimal sin comas
   * ("1250.5") o número. `null`/`undefined` se pintan vacíos.
   */
  value: string | number | null | undefined;
  /**
   * Recibe el valor CANÓNICO sin separadores ("1250.50", "12.", "" …): la misma
   * forma que el campo guardaba antes de mostrar comas, así que los esquemas y
   * los constructores de payload no cambian. Solo se llama por lo que teclea o
   * pega el usuario, nunca porque cambie `value`.
   */
  onValueChange: (raw: string) => void;
  /** Decimales máximos que se dejan teclear (sin rellenar con ceros). */
  decimals?: number;
  /** Deja escribir un `-` inicial (solo campos que admiten importes negativos). */
  allowNegative?: boolean;
  /**
   * Pinta un `<input>` sin el estilo de `FormInput`, para las celdas que ya
   * tienen el suyo (`className` completo). Sin `label`, `error` ni `leading`.
   */
  plain?: boolean;
}

/**
 * Input de importe con separador de miles mientras se escribe ("1,250,000.50",
 * EC-1086). Solo agrupa la parte entera: los decimales tecleados no se rellenan
 * ni se recortan por debajo de `decimals`, y una captura a medias ("12.", ".5")
 * se conserva. Al pegar, la coma es siempre separador de miles (regla es-MX):
 * "1,250.50" y "1250.50" dan lo mismo.
 *
 * El formulario nunca ve una coma: `onValueChange` entrega el valor canónico.
 * Los consumidores con estado numérico lo convierten con `Number(raw)`.
 */
export const MoneyInput = forwardRef<HTMLInputElement, MoneyInputProps>(
  (
    {
      value,
      onValueChange,
      decimals = 2,
      allowNegative = false,
      plain = false,
      label,
      error,
      variant,
      leading,
      ...inputProps
    },
    ref,
  ) => {
    const handleValueChange = (values: NumberFormatValues, source: SourceInfo) => {
      // Un cambio que viene de `value` (p. ej. redondeo a `decimals` de lo que
      // llega del backend) no se reescribe en el formulario: solo lo tecleado.
      if (source.source !== "event") return;
      onValueChange(values.value);
    };

    const common = {
      value: value ?? "",
      valueIsNumericString: true,
      onValueChange: handleValueChange,
      thousandSeparator: ",",
      decimalSeparator: ".",
      allowedDecimalSeparators: ["."],
      decimalScale: decimals,
      allowNegative,
      inputMode: "decimal" as const,
      getInputRef: ref,
    };

    if (plain) return <NumericFormat {...inputProps} {...common} />;
    return (
      <NumericFormat
        {...inputProps}
        {...common}
        label={label}
        error={error}
        variant={variant}
        leading={leading}
        customInput={FormInput}
      />
    );
  },
);

MoneyInput.displayName = "MoneyInput";
