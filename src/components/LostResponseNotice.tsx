import { Button } from "./Button";

interface LostResponseNoticeProps {
  /** Para `aria-describedby` de los botones de envío. */
  id: string;
  /** Lo que no se pudo leer ("los cobros y las cuentas por cobrar"). */
  subject: string;
  isChecking: boolean;
  onRetry: () => void;
}

/**
 * Por qué no se puede volver a enviar un formulario que se quedó sin respuesta, y
 * "Volver a consultar" para desbloquearlo (ver `useLostResponseCheck`).
 */
export function LostResponseNotice({ id, subject, isChecking, onRetry }: LostResponseNoticeProps) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-3" aria-busy={isChecking}>
      <p
        id={id}
        role="alert"
        className="max-w-md text-right text-xs font-medium text-amber-700 dark:text-amber-400"
      >
        {`No se pudieron consultar ${subject}. Para no duplicar el registro, no se puede volver a enviar hasta consultarlos.`}
      </p>
      <Button type="button" variant="secondary" onClick={onRetry} disabled={isChecking}>
        {isChecking ? "Consultando…" : "Volver a consultar"}
      </Button>
    </div>
  );
}
