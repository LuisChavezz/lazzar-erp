import { forwardRef, useId } from "react";
import { SearchIcon } from "./Icons";
import type { FormFieldError } from "../utils/getFieldError";

interface FormInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: FormFieldError;
  variant?: "default" | "ghost" | "ghostSearch" | "compact";
  forceUppercase?: boolean;
  /**
   * Reescribe lo tecleado antes de `onChange`, conservando el cursor. Para reglas
   * que `forceUppercase` no cubre; a diferencia de este, no cambia cómo se ve.
   */
  transformValue?: (value: string) => string;
  leading?: React.ReactNode;
  /** Control dentro del campo, a la derecha (p. ej. mostrar la contraseña). */
  trailing?: React.ReactNode;
  /** `id` del texto de error, para citarlo en `aria-describedby`. */
  errorId?: string;
}

const toUpperCase = (value: string) => value.toUpperCase();

export const FormInput = forwardRef<HTMLInputElement, FormInputProps>(
  ({ label, error, className = "", variant = "default", forceUppercase = false, transformValue, leading, trailing, errorId, onChange, autoComplete = "off", ...props }, ref) => {
    // Sin `id` ni `name`, uno generado: sin él la etiqueta no nombra al campo.
    const fallbackId = useId();
    const inputId =
      props.id ?? (typeof props.name === "string" ? props.name : fallbackId);

    // Hueco a la izquierda para `leading` en la variante compacta: un solo
    // carácter ("$") cabe en `pl-5`; un código de moneda ("USD", EC-606) necesita
    // `pl-10` para que los dígitos nunca queden debajo.
    const compactLeadingPadding =
      typeof leading === "string" && leading.length > 1 ? "pl-10 pr-2" : "pl-5 pr-2";

    const baseInputStyles = "w-full outline-none transition-all placeholder-slate-400 disabled:opacity-50 disabled:cursor-not-allowed";
    
    // El rojo del error lleva `!`: entre dos clases de borde gana la que el CSS
    // compilado pone después, no la última de `className`, y ganaba la gris (EC-1171).
    const variants = {
      default: `
        bg-slate-50 dark:bg-black/20
        border border-slate-300 dark:border-slate-700
        rounded-xl px-4 py-3 text-sm font-medium
        text-slate-900 dark:text-white
        focus:ring-2 focus:ring-brand-500/20
        focus:border-brand-500
        focus:bg-white dark:focus:bg-black/40
        [--input-current-color:var(--color-slate-900)] 
        dark:[--input-current-color:white]
        ${error ? "border-red-500! focus:ring-red-500/20!" : ""}
      `,
      ghost: `
        bg-transparent border-b-2 border-slate-300 dark:border-slate-800
        focus:border-sky-500 dark:focus:border-sky-500
        px-1 py-2 text-2xl font-bold
        text-slate-900 dark:text-white
        placeholder-slate-300 dark:placeholder-slate-700
        [--input-current-color:var(--color-slate-900)] 
        dark:[--input-current-color:white]
        ${error ? "border-red-500!" : ""}
      `,
      ghostSearch: `
        bg-transparent border-b-2 border-slate-300 dark:border-slate-800
        focus:border-sky-500 dark:focus:border-sky-500
        px-1 py-2 pr-8 text-xl font-bold
        text-slate-900 dark:text-white
        placeholder-slate-300 dark:placeholder-slate-700
        [--input-current-color:var(--color-slate-900)] 
        dark:[--input-current-color:white]
        ${error ? "border-red-500!" : ""}
      `,
      compact: `
        bg-transparent
        border border-slate-300 dark:border-slate-700
        rounded-md py-1.5 text-xs font-medium
        text-slate-700 dark:text-slate-200
        focus:ring-1 focus:ring-sky-500
        focus:border-sky-500
        [--input-current-color:var(--color-slate-700)]
        dark:[--input-current-color:var(--color-slate-200)]
        ${error ? "border-rose-400! dark:border-rose-500! focus:ring-rose-500!" : ""}
      `
    };

    return (
      <div className={`group/field w-full ${variant === "ghost" ? "md:col-span-2" : ""}`}>
        {label && (
          <label
            htmlFor={inputId}
            className="text-[11px] font-bold text-slate-400 uppercase tracking-wider ml-1 mb-1 block transition-colors group-focus-within/field:text-brand-500"
          >
            {label}
          </label>
        )}
        <div className={variant === "ghostSearch" || !!leading || !!trailing ? "relative" : ""}>
          {leading && (
            <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-2 text-xs text-slate-400">
              {leading}
            </span>
          )}
          <input
            ref={ref}
            className={`
              ${baseInputStyles}
              ${variants[variant]}
              ${variant === "compact" ? (leading ? compactLeadingPadding : "px-2") : ""}
              ${forceUppercase ? "uppercase placeholder:normal-case" : ""}
              ${trailing ? "pr-12" : ""}
              ${className}
            `}
            {...props}
            // Después de `props`: un `id={undefined}` explícito lo borraría.
            id={inputId}
            onChange={(event) => {
              const transform = transformValue ?? (forceUppercase ? toUpperCase : undefined);
              if (transform) {
                const input = event.currentTarget;
                const value = input.value;
                const nextValue = transform(value);
                if (value !== nextValue) {
                  const delta = nextValue.length - value.length;
                  const selectionStart = input.selectionStart;
                  const selectionEnd = input.selectionEnd;
                  input.value = nextValue;
                  // `toUpperCase()` isn't always 1:1 in length (e.g. "ß" → "SS"), so the
                  // cursor is shifted by the resulting delta rather than left in place.
                  // `setSelectionRange` throws on input types without text selection
                  // support (email, number, date) — forceUppercase only targets
                  // free-text fields today, but this keeps the transform itself safe
                  // regardless of the input's `type`.
                  if (selectionStart !== null && selectionEnd !== null) {
                    try {
                      const clamp = (pos: number) => Math.min(Math.max(pos + delta, 0), nextValue.length);
                      input.setSelectionRange(clamp(selectionStart), clamp(selectionEnd));
                    } catch {
                      // input type doesn't support selection — nothing to restore
                    }
                  }
                }
              }
              onChange?.(event);
            }}
            autoComplete={autoComplete}
          />
          {trailing && (
            <div className="absolute inset-y-0 right-0 flex items-center pr-3">{trailing}</div>
          )}
          {variant === "ghostSearch" && (
            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center">
              <SearchIcon className="w-4 h-4 text-slate-400" />
            </div>
          )}
        </div>
        {error && (
          <p id={errorId} className={variant === "compact" ? "text-[10px] text-rose-600 dark:text-rose-400 mt-0.5" : "text-xs text-red-600 mt-1 font-medium animate-in slide-in-from-top-1 fade-in duration-200"}>
            {error.message}
          </p>
        )}
      </div>
    );
  }
);

FormInput.displayName = "FormInput";
