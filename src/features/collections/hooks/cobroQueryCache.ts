import type { QueryClient } from "@tanstack/react-query";
import { invalidatePedidoProgress } from "@/src/features/orders/hooks/invalidatePedidoProgress";
import { FINANCE_CANCELLED_FIELDS } from "@/src/features/finance-cancellation/utils/financeCancelAction";
import {
  mergeCachedRecord,
  patchCachedRowById,
  patchRowById,
  pickPresentFields,
} from "@/src/utils/cachedRows";
import { rereadQueries } from "@/src/utils/rereadQueries";
import type { Cobro } from "../interfaces/collection.interface";
import { getCobros } from "../services/actions";
import { cobrableCxcsQuery } from "./useCobrableCxcs";
import { cobroDetailKey } from "./cobroDetailOptions";

/**
 * Los cobros en caché: cada variante del listado (`["cobros", "list", filtros]`,
 * un arreglo de filas) y el detalle abierto (`cobroDetailKey`). Las respuestas de
 * las acciones NO traen los folios de factura de las líneas, así que nunca
 * reemplazan una fila: solo se escriben los campos de estado de cada acción.
 */
type CobroFields = readonly (keyof Cobro & string)[];

/** Lo que cambian timbrar y cancelar el REP. */
export const COBRO_REP_FIELDS = [
  "rep_uuid",
  "rep_facturama_id",
  "rep_fecha_timbrado",
  "rep_pendiente",
  "rep_cancelacion_solicitada",
  "rep_cancelacion_motivo",
  "rep_cancelacion_en_curso_desde",
  "rep_cancelado_uuid",
  "rep_fecha_cancelacion",
] as const satisfies CobroFields;

/** Lo que cambia aplicar un borrador: el folio se asigna ahí. */
export const COBRO_APPLY_FIELDS = ["estatus", "folio"] as const satisfies CobroFields;

/** Todos los campos de estado de un cobro. */
const COBRO_STATE_FIELDS: CobroFields = [
  ...new Set([...COBRO_APPLY_FIELDS, ...FINANCE_CANCELLED_FIELDS, ...COBRO_REP_FIELDS]),
];

/**
 * Escribe los `fields` de la RESPUESTA de una acción en cada lista y en el
 * detalle, para que el cobro no quede con el estado viejo si la relectura que
 * sigue falla (EC-927). Cancela antes lo que esté en vuelo, que es anterior a la
 * acción: después hay que llamar a `refreshCobro`.
 */
export const writeCobroResult = async (
  queryClient: QueryClient,
  cobroId: number,
  result: unknown,
  fields: CobroFields,
) => {
  const values = pickPresentFields<Cobro>(result, fields);
  if (Object.keys(values).length === 0) return;
  await patchCachedRowById<Cobro>(queryClient, ["cobros"], cobroId, (row) => ({ ...row, ...values }));
  await mergeCachedRecord(queryClient, cobroDetailKey(cobroId), cobroId, values);
};

/**
 * Escribe el estado que trajo la lectura PREVIA a una acción, más `facturas_ppd`
 * (EC-1108): si la lectura previa al timbrado lo encuentra en `false`, la fila
 * deja de ofrecer "Timbrar REP" aunque la relectura de las listas falle. Solo
 * esta lectura lo trae: las respuestas de escritura no, así que
 * `writeCobroResult` no lo escribe. No cancela nada: la
 * acción puede tardar (Facturama) y un filtro en su primera carga se quedaría
 * esperando hasta que termine.
 *
 * Solo trae UN cobro, así que no pone al día la lista: cada una conserva su fecha
 * y, si estaba invalidada, lo sigue estando (`setQueryData` la daría por
 * vigente). No todo error de una cancelación relee las listas (un 403, un 500), y
 * un filtro viejo se mostraría sin volver a pedirse.
 */
export const writeCobroRead = (queryClient: QueryClient, cobro: Cobro) => {
  const values = pickPresentFields<Cobro>(cobro, [...COBRO_STATE_FIELDS, "facturas_ppd"]);
  const patch = (row: Cobro): Cobro => ({ ...row, ...values });
  for (const [queryKey, data] of queryClient.getQueriesData({ queryKey: ["cobros"] })) {
    const next = patchRowById<Cobro>(data, cobro.id, patch);
    if (next === data) continue;
    const { dataUpdatedAt, isInvalidated } = queryClient.getQueryState(queryKey) ?? {};
    queryClient.setQueryData(queryKey, next, { updatedAt: dataUpdatedAt });
    if (isInvalidated) {
      void queryClient.invalidateQueries({ queryKey, exact: true, refetchType: "none" });
    }
  }
  queryClient.setQueryData<Cobro>(cobroDetailKey(cobro.id), (data) => data && patch(data));
};

/** Quita de todas las listas un borrador ya eliminado. */
export const removeCobroFromLists = async (queryClient: QueryClient, cobroId: number) => {
  await queryClient.cancelQueries({ queryKey: ["cobros"] });
  queryClient.setQueriesData({ queryKey: ["cobros"] }, (data: unknown) =>
    Array.isArray(data) && (data as Cobro[]).some((row) => row.id === cobroId)
      ? (data as Cobro[]).filter((row) => row.id !== cobroId)
      : undefined,
  );
};

/**
 * Relee TODAS las variantes del listado, también un filtro que sigue en su
 * PRIMERA carga: `invalidateQueries` sola no la reinicia (espera a la que ya
 * está en vuelo, que pudo salir antes del cambio). Mismo caso que
 * `refreshPagoLists`. Una variante ya cargada conserva sus filas mientras se
 * relee.
 */
export const refreshCobroLists = async (queryClient: QueryClient) => {
  await queryClient.cancelQueries({ queryKey: ["cobros"] });
  await queryClient.invalidateQueries({ queryKey: ["cobros"] });
};

/** Relee el detalle de un cobro. Lo que estuviera en vuelo salió antes: se cancela. */
export const refreshCobroDetail = async (queryClient: QueryClient, cobroId: number) => {
  const queryKey = cobroDetailKey(cobroId);
  await queryClient.cancelQueries({ queryKey });
  await queryClient.invalidateQueries({ queryKey });
};

/**
 * Relee las listas y el detalle de un cobro. No se usa tras ELIMINARLO: su
 * detalle respondería `404`.
 */
export const refreshCobro = async (queryClient: QueryClient, cobroId: number) => {
  await Promise.all([refreshCobroLists(queryClient), refreshCobroDetail(queryClient, cobroId)]);
};

/**
 * Relee, por PREFIJO, todo lo que un cobro APLICADO mueve (o devuelve al
 * cancelarse): los cobros, el saldo y estatus de cada CxC, el saldo de la cuenta
 * bancaria y su movimiento, la póliza, el desglose de la factura, el resumen del
 * cliente y el `cobrado_pct` de la trazabilidad del pedido. Mismo conjunto para
 * registrar, aplicar y cancelar. Con `cobroId`, también su detalle.
 */
export const refreshCobroEffects = async (queryClient: QueryClient, cobroId?: number) => {
  await Promise.all([
    cobroId === undefined ? refreshCobroLists(queryClient) : refreshCobro(queryClient, cobroId),
    ...[
      ["cobros-resumen"],
      ["accounts-receivable"],
      ["accounts-receivable-detail"],
      ["bank-accounts"],
      ["bank-account-summary"],
      ["polizas"],
      ["invoice-desglose"],
      ["customer"],
    ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    invalidatePedidoProgress(queryClient),
  ]);
};

/**
 * Tras guardar un cobro y quedarse sin respuesta: lee los cobros y las CxC del
 * formulario (de ahí salen los saldos de sus líneas) y RECHAZA si alguna lectura
 * falla. Lo demás se relee aparte, con cualquier resultado.
 */
export const rereadCobroAfterLostResponse = async (
  queryClient: QueryClient,
  { cobroId, cliente, monedaId }: { cobroId?: number; cliente: number; monedaId?: number },
) => {
  const cxcs = cobrableCxcsQuery(cliente, monedaId);
  try {
    await rereadQueries(queryClient, [
      { queryKey: ["cobros", "list", {}], read: () => getCobros() },
      { queryKey: cxcs.queryKey, read: cxcs.queryFn },
    ]);
  } finally {
    void refreshCobroEffects(queryClient, cobroId);
  }
};

/**
 * Llaves de Cobros que llevan datos de la cuenta bancaria embebidos (EC-746):
 * el listado (`cuenta_bancaria_moneda_codigo`, `cuenta_bancaria_activo`) y el
 * resumen (una entrada por moneda de las cuentas de la empresa). El detalle no
 * va aquí: se relee en cada apertura (`cobroDetailOptions`).
 */
export const COBRO_BANK_ACCOUNT_QUERY_KEYS = [["cobros"], ["cobros-resumen"]] as const;

/**
 * Invalida lo que Cobros muestra de las cuentas bancarias. Lo llama toda
 * mutación de cuentas bancarias que puede cambiar su moneda o su estado (alta,
 * edición, activar/desactivar): antes Cobros los leía de `["bank-accounts"]`,
 * que esas mutaciones ya invalidaban.
 */
export const invalidateCobroBankAccountData = (queryClient: QueryClient) =>
  Promise.all(
    COBRO_BANK_ACCOUNT_QUERY_KEYS.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );
