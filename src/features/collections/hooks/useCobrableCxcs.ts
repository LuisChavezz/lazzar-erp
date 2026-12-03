import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { getCuentasPorCobrar } from "@/src/features/accounts-receivable/services/actions";

/**
 * Estatus que admiten un cobro. `saldo_pendiente=true` ya excluye las
 * `Cancelada` en el backend (cancelar la factura no pone su saldo en 0, así que
 * `saldo > 0` sola las traería); este filtro es una red por si una cuenta llega
 * con otro estatus sin cobro posible. El filtro de servidor admite un solo
 * estatus por llamada.
 */
const ESTATUS_COBRABLES = new Set<string>(["Pendiente", "Parcial"]);

/** Llave y petición de las CxC de un cobro: las comparten el hook y la relectura. */
export const cobrableCxcsQuery = (clienteId: number, monedaId: number | undefined) => {
  const params = { cliente: clienteId, saldo_pendiente: true, moneda: monedaId ?? 0 };
  return {
    queryKey: ["accounts-receivable", params] as const,
    queryFn: () => getCuentasPorCobrar(params),
  };
};

interface CobrableCxcsParams {
  clienteId: number;
  /**
   * Moneda de la cuenta bancaria: el id filtra (en el servidor y aquí, como
   * compara el backend: nucleo-erp#1549); el código solo se muestra.
   */
  moneda: { id: number; codigo: string } | null;
}

/**
 * CxC que el selector del cobro OFRECE: del cliente, con saldo, en la moneda de
 * la cuenta bancaria y con estatus Pendiente o Parcial. Las que el CFDI de su
 * factura no deja cobrar SIGUEN en la lista: el selector las muestra
 * deshabilitadas con su motivo (`getCxcCobroEligibility`, EC-928; la causa
 * exacta sale de `motivo_no_cobrable`, EC-938). Por eso no se pide
 * `?cobrable=true`, y por eso `byId` tampoco.
 *
 * El SALDO tiene que ser fresco: es el importe con que se siembra cada línea y
 * el techo que valida el formulario. Por eso `refetchOnMount: "always"`: cada
 * apertura del selector (y el formulario al montarse) vuelve a pedirlo aunque
 * la caché tenga menos de 15 min. La llave cuelga del mismo prefijo
 * que `useCuentasPorCobrar` (`["accounts-receivable", ...]`), así que toda
 * invalidación de CxC la alcanza.
 *
 * `byId` incluye TODO lo que devolvió el servidor (no solo lo cobrable), para
 * que el formulario lea el saldo vigente y el estado del CFDI de las líneas ya
 * agregadas: una CxC que falta en él se da por liquidada (`saldoFor`).
 */
/** ¿El estatus admite un cobro? (Pendiente o Parcial; ver `ESTATUS_COBRABLES`). */
export const isCxcEstatusCobrable = (estatus: string): boolean => ESTATUS_COBRABLES.has(estatus);

export const useCobrableCxcs = ({ clienteId, moneda }: CobrableCxcsParams) => {
  const { data, isLoading, isInitialError, hasLoaded } = useGuardedQuery(
    {
      ...cobrableCxcsQuery(clienteId, moneda?.id),
      enabled: clienteId > 0 && moneda !== null,
      refetchOnMount: "always",
    },
    { toastId: "cobrable-cxcs-refetch-error" },
  );

  const cuentas = data ?? [];
  return {
    cobrables: cuentas.filter(
      (cuenta) => ESTATUS_COBRABLES.has(cuenta.estatus) && cuenta.moneda_id === moneda?.id,
    ),
    byId: new Map(cuentas.map((cuenta) => [cuenta.id, cuenta])),
    hasLoaded,
    isLoading,
    isInitialError,
  };
};
