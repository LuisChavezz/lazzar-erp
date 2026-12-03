import { useQuery } from "@tanstack/react-query";
import { getCuentasPorPagar } from "../services/actions";
import type { CuentaPorPagar } from "@/src/features/accounts-payable/interfaces/accounts-payable.interface";
import { CXP_ESTATUS_APLICABLES } from "../constants/paymentStatus";

/** Llave y petición de las CxP de un proveedor: las comparten el hook y la relectura. */
export const cuentasPorPagarQuery = (proveedorId: number | null) => ({
  queryKey: ["cuentas-por-pagar", proveedorId] as const,
  queryFn: () =>
    getCuentasPorPagar({ proveedor: proveedorId as number, saldo_pendiente: true }),
});

/**
 * Cuentas por pagar APLICABLES de un proveedor — las que el Paso 1 del alta de
 * pagos ofrece como líneas.
 *
 * `proveedorId` acepta `null` como centinela de "sin proveedor elegido" y la
 * consulta queda deshabilitada en ese caso: sin proveedor el listado completo de
 * CxP de la empresa no significa nada para un pago, así que no se pide. Mismo
 * criterio de centinela + `enabled` que `useCorteMangaOrderDetail` y
 * `useBankAccountSummary`.
 *
 * La clave incluye el proveedor, de modo que cambiar de proveedor consulta y
 * cachea por separado en vez de reusar las CxP del anterior.
 *
 * REPARTO DEL FILTRADO. `saldo_pendiente=true` se delega al SERVIDOR (se traduce
 * a `saldo__gt=0`), porque es exacto y reduce la carga. El filtro por estatus se
 * hace en CLIENTE: el `get_queryset` compara `estatus` contra UN solo valor, así
 * que "Pendiente O Parcial" no cabe en una sola llamada — pedirlo por servidor
 * exigiría dos consultas y unirlas.
 *
 * Expone el `isError` crudo A PROPÓSITO (no pasa por `useGuardedQuery`, #239):
 * su único consumidor, el Paso 1 del alta de pagos (`PaymentCxpStep`), trata
 * como error CUALQUIER lectura fallida después de montar, porque sembraría el
 * importe con un saldo viejo que el backend rechaza.
 */
export const useCuentasPorPagar = (
  proveedorId: number | null,
  /**
   * `refetchOnMount: "always"`: relee al montar aunque la caché tenga menos de
   * 15 min. El Paso 1 del alta de pagos lo pide: el importe de cada línea se
   * siembra con el saldo, y un saldo viejo sembraría un importe que el backend
   * rechaza. Sin la opción, el comportamiento de siempre.
   */
  { refetchOnMount }: { refetchOnMount?: "always" } = {},
) => {
  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
    isFetchedAfterMount,
    errorUpdatedAt,
    dataUpdatedAt,
  } = useQuery<CuentaPorPagar[]>({
    ...cuentasPorPagarQuery(proveedorId),
    enabled: proveedorId !== null && proveedorId > 0,
    ...(refetchOnMount ? { refetchOnMount } : {}),
    // Se descartan los estatus terminales que el servidor no puede excluir en
    // una sola llamada. `select` corre sobre la respuesta cacheada, así que el
    // recorte no se recalcula en cada render.
    select: (cuentas) =>
      cuentas.filter((cuenta) => CXP_ESTATUS_APLICABLES.includes(cuenta.estatus)),
  });

  return {
    cuentasPorPagar: data ?? [],
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
    isFetchedAfterMount,
    errorUpdatedAt,
    dataUpdatedAt,
  };
};
