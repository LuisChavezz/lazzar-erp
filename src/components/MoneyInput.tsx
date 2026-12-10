"use client";

import {
  forwardRef,
  useState,
  type ClipboardEvent,
  type ComponentPropsWithoutRef,
  type FocusEvent,
} from "react";
import { NumericFormat, type NumberFormatValues, type SourceInfo } from "react-number-format";
import { FormInput } from "./FormInput";
import { isAcceptedMoneyPaste } from "../utils/moneyPaste";
import { echoFormsOf, moneyValueText, normalizeMoneyValue } from "../utils/moneyInputEcho";

/**
 * Lo que el campo recuerda entre renders: el texto que se está escribiendo
 * (`text`, sin comas), el último `value` visto (normalizado) y las formas
 * normalizadas de todo lo emitido en esta edición (`emitted`, ver
 * `echoFormsOf`). La edición termina al salir del campo.
 */
interface EditState {
  text: string;
  external: string;
  emitted: string[];
}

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
 * "1,250.50" y "1250.50" dan lo mismo, y un pegado cuya coma no separa miles
 * ("3,50", "1.250,50") se rechaza y el campo conserva su valor. Una coma
 * TECLEADA se descarta; el agrupado visible muestra el resultado al momento.
 *
 * El formulario nunca ve una coma: `onValueChange` entrega el valor canónico.
 * Los consumidores con estado numérico lo convierten con `Number(raw)`.
 *
 * El texto en edición es estado propio del campo. En un formulario pesado el
 * `value` puede volver con retraso, cuando ya se tecleó la siguiente tecla: un
 * `value` que es el ECO de algo que el campo emitió (comparado normalizado:
 * `75` es eco de `"75."`) no reescribe lo tecleado. Cualquier otro `value` sí
 * se adopta: la carga de datos, un reinicio, o lo que otro control escriba
 * ("Mismo precio para todas", "Usar" el total). La lista de ecos se olvida al
 * adoptar un cambio así y al salir del campo: entonces el texto se iguala con
 * lo que guarda el formulario (salvo que ya valga lo mismo, p. ej. "1,250,000.00"
 * con `1250000`). Un eco que llegue justo después de salir se adopta: lo último
 * que guarda el formulario es lo que queda.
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
      onPaste,
      onBlur,
      ...inputProps
    },
    ref,
  ) => {
    const external = normalizeMoneyValue(value);
    const [edit, setEdit] = useState<EditState>(() => ({
      text: moneyValueText(value),
      external,
      emitted: [],
    }));

    // Se decide en el render (patrón "guardar información de renders previos"):
    // un `value` nuevo que no es eco reemplaza el texto; el eco solo se anota.
    let next = edit;
    if (external !== next.external) {
      next = next.emitted.includes(external)
        ? { ...next, external }
        : { ...next, text: moneyValueText(value), external, emitted: [] };
    }
    if (next !== edit) setEdit(next);

    const handleValueChange = (values: NumberFormatValues, source: SourceInfo) => {
      // Un cambio que viene de `value` (p. ej. redondeo a `decimals` de lo que
      // llega del backend) no se reescribe en el formulario: solo lo tecleado.
      if (source.source !== "event") return;
      const forms = echoFormsOf(values.value);
      setEdit((prev) => ({ ...prev, text: values.value, emitted: [...prev.emitted, ...forms] }));
      onValueChange(values.value);
    };

    // Al salir termina la edición: se olvidan los ecos y el texto se iguala con
    // lo que guarda el formulario, sea lo que sea lo que haya guardado.
    const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
      const formValue = normalizeMoneyValue(value);
      setEdit((prev) => ({
        text: normalizeMoneyValue(prev.text) === formValue ? prev.text : moneyValueText(value),
        external: formValue,
        emitted: [],
      }));
      onBlur?.(event);
    };

    // Un pegado con una coma que no separa miles ("3,50", "1.250,50") se
    // cancela y el campo conserva su valor (`isAcceptedMoneyPaste`).
    const handlePaste = (event: ClipboardEvent<HTMLInputElement>) => {
      if (!isAcceptedMoneyPaste(event.clipboardData.getData("text"))) {
        event.preventDefault();
        return;
      }
      onPaste?.(event);
    };

    const common = {
      onPaste: handlePaste,
      onBlur: handleBlur,
      value: next.text,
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
