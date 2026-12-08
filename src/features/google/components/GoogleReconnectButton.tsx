"use client";

import { Button } from "@/src/components/Button";
import { RefreshIcon } from "@/src/components/Icons";
import { useGoogleConnect } from "../hooks/useGoogleConnect";

/**
 * "Reconectar Google": en lugar de "Reintentar" cuando el backend responde
 * `reconnect_required` (`isGoogleReconnectRequired`, nucleo-erp#1773).
 * Inicia el mismo flujo OAuth que "Conectar" y vuelve a esta página.
 * `shortLabelOnMobile`: "Reconectar" bajo `md`, para que quepa junto al título
 * del aviso compacto del calendario.
 */
export function GoogleReconnectButton({
  rounded,
  shortLabelOnMobile = false,
}: {
  rounded?: "full";
  shortLabelOnMobile?: boolean;
}) {
  const { mutate: connect, isPending } = useGoogleConnect();
  return (
    <Button
      type="button"
      variant="secondary"
      rounded={rounded}
      onClick={() => connect(window.location.href)}
      disabled={isPending}
    >
      <RefreshIcon className="w-3.5 h-3.5" aria-hidden="true" />
      {isPending ? (
        "Redirigiendo..."
      ) : shortLabelOnMobile ? (
        <>
          <span className="md:hidden">Reconectar</span>
          <span className="hidden md:inline">Reconectar Google</span>
        </>
      ) : (
        "Reconectar Google"
      )}
    </Button>
  );
}
