import { useMutation } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { resolveResurtidoSkus } from "../services/actions";
import { lookupSkusInBatches } from "../utils/resolvePastedSkus";

/**
 * Resuelve los SKUs pegados en el alta de resurtido con
 * `catalogo-resurtido/?skus=`, en tandas de 200 en paralelo (EC-1035), en
 * lugar de bajar el catálogo de variantes completo. Es una lectura que dispara
 * un botón, por eso va como mutación: si una tanda falla, falla todo y el
 * texto pegado se queda como estaba.
 */
export const useResolveResurtidoSkus = () =>
  useMutation({
    mutationKey: ["pre-order-resolver-skus"],
    mutationFn: (skus: string[]) => lookupSkusInBatches(skus, resolveResurtidoSkus),
    onError: (error) => {
      toast.error(extractErrorMessage(error, "No se pudieron validar los SKUs. Intenta de nuevo."));
    },
  });
