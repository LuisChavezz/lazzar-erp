import { AxiosError } from "axios";
import { firstDrfMessage } from "@/src/utils/firstDrfMessage";

/**
 * ¿El onboarding rechazó el surtido elegido (400 con la clave `picking`)? Ya no
 * está entre los que se pueden empacar. El backend responde lo mismo si se
 * empacó, se trasladó, se canceló, se retuvo su pedido o se perdió el acceso,
 * así que la causa no se puede saber desde aquí.
 */
export const isPickingUnavailableError = (error: unknown): boolean => {
  if (!(error instanceof AxiosError) || error.response?.status !== 400) return false;
  const data: unknown = error.response.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  return firstDrfMessage((data as Record<string, unknown>).picking) !== undefined;
};
