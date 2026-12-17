import {
  mutationOptions,
  useMutation,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import toast from "react-hot-toast";
import { invalidatePreOrderSync } from "@/src/features/pre-orders/hooks/invalidatePreOrderSync";
import { createSampleSkuOnboarding } from "../services/actions";
import type {
  SampleProductionVariant,
  SampleSkuOnboardingPayload,
} from "../interfaces/special-order.interface";
import {
  parseSampleSkuOnboardingError,
  type ParsedSampleSkuOnboardingError,
} from "../utils/parseSampleSkuOnboardingError";

/**
 * Llave de la mutación. La lee `SampleSkuOnboardingDialog` con
 * `useIsMutating` para no dejarse cerrar con el alta en curso.
 */
export const SAMPLE_SKU_ONBOARDING_MUTATION_KEY = ["special-order-sample-sku-onboarding"] as const;

/**
 * Alta de SKU de producción + lista de materiales de una línea de muestra.
 * `onServerError` recibe el error ya normalizado para que el formulario lo
 * reparta entre el aviso del diálogo y los campos.
 *
 * Invalida el detalle del pedido (donde cada talla gana su `sku_produccion` y
 * la línea cambia de "Generar" a "SKU generados") y el listado. Un rechazo por
 * `pedido_detalle_id` también invalida el detalle: significa que la línea que
 * se ve en pantalla ya no es la real.
 *
 * El backend sincroniza en la misma petición la pre-orden del pedido (la crea
 * con las tallas que ya tienen BOM, o la recalcula) y la respuesta no la trae:
 * sin `invalidatePreOrderSync`, la sección "Pre-orden" de la página, la bandeja
 * y el badge del menú lateral no la mostraban hasta recargar (EC-1129).
 */
export const sampleSkuOnboardingMutationOptions = (
  queryClient: QueryClient,
  pedidoId: number,
  onServerError?: (parsed: ParsedSampleSkuOnboardingError) => void,
) =>
  mutationOptions<SampleProductionVariant[], unknown, SampleSkuOnboardingPayload>({
    mutationKey: SAMPLE_SKU_ONBOARDING_MUTATION_KEY,
    mutationFn: (payload: SampleSkuOnboardingPayload) =>
      createSampleSkuOnboarding(pedidoId, payload),
    // Sin toast de éxito: el asistente muestra lo creado en su pantalla de resultado.
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["special-order-detail", pedidoId] });
      queryClient.invalidateQueries({ queryKey: ["special-orders"] });
      // El pedido especial ES el pedido de ventas (mismo id) y el alta escribe
      // en su línea cuando le asigna color: el detalle que leen picking,
      // programación y Mesa de Control también cambió.
      queryClient.invalidateQueries({ queryKey: ["pedido-detail", pedidoId] });
      // El alta crea variantes de producción (las muestras que lista el alta de
      // OP) y, con `alta_catalogo`, también variantes de catálogo con su BOM.
      queryClient.invalidateQueries({ queryKey: ["production-variants"] });
      queryClient.invalidateQueries({ queryKey: ["product-variants"] });
      // La pre-orden que el backend creó o recalculó en la misma petición.
      void invalidatePreOrderSync(queryClient);
    },
    onError: (error) => {
      const parsed = parseSampleSkuOnboardingError(error);
      onServerError?.(parsed);
      if (parsed.staleLine) {
        queryClient.invalidateQueries({ queryKey: ["special-order-detail", pedidoId] });
      }
      toast.error(parsed.toastMessage);
    },
  });

/** Hook de `sampleSkuOnboardingMutationOptions` (ahí el detalle). */
export const useCreateSampleSkuOnboarding = (
  pedidoId: number,
  onServerError?: (parsed: ParsedSampleSkuOnboardingError) => void,
) => {
  const queryClient = useQueryClient();
  return useMutation(sampleSkuOnboardingMutationOptions(queryClient, pedidoId, onServerError));
};
