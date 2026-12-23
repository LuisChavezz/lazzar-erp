import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { getMaquileros, getMaquilerosYBordadores } from "../services/actions";

/**
 * Prefijo de las listas de proveedores que reciben trabajo de maquila. Alta,
 * edición y baja de un proveedor lo invalidan, así que las dos se refrescan.
 */
export const MAQUILEROS_KEY = ["maquileros"] as const;

const MAQUILEROS_QUERY = { queryKey: [...MAQUILEROS_KEY], queryFn: getMaquileros };
const MAQUILEROS_Y_BORDADORES_QUERY = {
  queryKey: [...MAQUILEROS_KEY, "bordadores"],
  queryFn: getMaquilerosYBordadores,
};

/** Proveedores maquileros (`?es_maquilero=true`). Llave `["maquileros"]`. */
export const useMaquileros = () => {
  const { data, isLoading, isInitialError } = useGuardedQuery(MAQUILEROS_QUERY, {
    toastId: "maquileros-refetch-error",
  });
  return { maquileros: data ?? [], isLoading, isInitialError };
};

/**
 * Proveedores que pueden recibir una salida a maquila: los maquileros y, con
 * `includeBordadores`, también los bordadores (una OB acepta los dos; OP y OR,
 * solo maquileros). Pide solo la lista que toca.
 */
export const useMaquilaSuppliers = ({ includeBordadores }: { includeBordadores: boolean }) => {
  const { data, isLoading, isInitialError } = useGuardedQuery(
    includeBordadores ? MAQUILEROS_Y_BORDADORES_QUERY : MAQUILEROS_QUERY,
    { toastId: includeBordadores ? "maquileros-bordadores-refetch-error" : "maquileros-refetch-error" },
  );
  return { suppliers: data ?? [], isLoading, isInitialError };
};
