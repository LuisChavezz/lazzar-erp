import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { createCuentaPorPagar } from "../services/actions";
import {
  parseCuentaPorPagarActionError,
  type ParsedCuentaPorPagarError,
} from "../utils/parseCuentaPorPagarError";

/**
 * useCreateCuentaPorPagar
 *
 * Mutación de alta manual (`POST /finanzas/cuentas-por-pagar/`). Estándar, no
 * optimista —mismo molde que `useCreatePago`—: la cuenta creada trae valores que
 * decide el servidor (`id`, `saldo`, `estatus`, `fecha_emision`, el vencimiento
 * copiado de la factura), así que no hay fila optimista honesta que pintar.
 *
 * `onServerError` recibe el error ya normalizado para que el formulario lo
 * reparta entre el banner y los campos; su `kind` distingue un 400 (corregir)
 * de un 409 (reintentar).
 *
 * Invalida `["cuentas-por-pagar"]` por PREFIJO: refresca el listado de CxP y, de
 * paso, los selectores de CxP que `payments` haya cacheado por proveedor, donde
 * la cuenta nueva también debe aparecer. Y `["facturas-proveedor"]`: el Paso 1
 * del alta lee de ahí las facturas sin CxP (`sin_cxp=true`), así que la factura
 * que ya tiene una sale de la lista.
 */
/** Llave del alta: con ella en vuelo el asistente no se cierra (`StepWizardDialog`). */
export const createCuentaPorPagarMutationKey = ["create-cuenta-por-pagar"] as const;

export const useCreateCuentaPorPagar = (
  onServerError?: (parsed: ParsedCuentaPorPagarError) => void,
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: createCuentaPorPagarMutationKey,
    mutationFn: createCuentaPorPagar,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cuentas-por-pagar"] });
      queryClient.invalidateQueries({ queryKey: ["facturas-proveedor"] });
      toast.success("Cuenta por pagar registrada correctamente");
    },
    onError: (error) => {
      // También en el fallo: un 400 de duplicado significa que la lista de
      // facturas sin CxP del Paso 1 (`["facturas-proveedor"]`, `sin_cxp=true`)
      // estaba rancia (otra pantalla generó la CxP). Sin refrescarla, la misma
      // factura seguiría ofreciéndose y fallando igual. El listado de CxP se
      // refresca por la misma razón. No toca el formulario abierto.
      void queryClient.invalidateQueries({ queryKey: ["cuentas-por-pagar"] });
      void queryClient.invalidateQueries({ queryKey: ["facturas-proveedor"] });

      // Sin respuesta (`unconfirmed`) la cuenta pudo registrarse: el aviso lo
      // dice y manda a revisar el listado, que se acaba de invalidar.
      const parsed = parseCuentaPorPagarActionError(error, "create");
      onServerError?.(parsed);

      toast.error(
        parsed.messages.length > 0
          ? parsed.messages.join("\n")
          : parsed.formError ?? "Error al registrar la cuenta por pagar",
      );
    },
  });
};
