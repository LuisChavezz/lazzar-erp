// Funciones puras de derivación para Cuentas por Cobrar: mapeo de filas, KPIs y
// antigüedad de saldos. Operan sobre la respuesta del backend (`CuentaPorCobrar[]`)
// y NO consultan la hora por su cuenta: reciben `today` ("YYYY-MM-DD", el día del
// backend en `America/Mexico_City`, de `useBackendToday`) para que la vista lo
// calcule UNA sola vez y lo comparta entre las tarjetas KPI, la antigüedad y la
// tabla. Es el mismo día con el que el backend resuelve `?vencidas=`
// (`timezone.localdate()`), así que la marca y el filtro coinciden.

import { safeParseAmount } from "@/src/utils/formatCurrency";
import { createCurrencyTotals, groupByCurrency, sumAmounts } from "@/src/utils/currencyTotals";
import type {
  AgingBucket,
  AgingByCurrency,
  CuentaPorCobrar,
  CuentaPorCobrarList,
  CuentaPorCobrarRow,
  CxCKpis,
} from "../interfaces/accounts-receivable.interface";

const DIA_MS = 86_400_000;

/** Moneda de la cuenta para agrupar; `null` (sin símbolo) si llegara vacía. */
const monedaDe = (cuenta: Pick<CuentaPorCobrar, "moneda_codigo">): string | null =>
  cuenta.moneda_codigo || null;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Días con signo desde `today` hasta el vencimiento: `> 0` faltan por vencer,
 * `= 0` vence hoy, `< 0` ya venció. Las dos son fechas-calendario `YYYY-MM-DD`
 * que `Date.parse` lee como medianoche UTC, así que la resta es un entero exacto
 * sin importar la zona del navegador. `null` ante una fecha ausente o inválida.
 */
export const daysUntilDue = (fechaVencimiento: string | null, today: string): number | null => {
  if (fechaVencimiento === null || !ISO_DATE_RE.test(fechaVencimiento)) return null;
  const venc = Date.parse(fechaVencimiento);
  const hoy = Date.parse(today);
  if (Number.isNaN(venc) || Number.isNaN(hoy)) return null;
  return Math.round((venc - hoy) / DIA_MS);
};

/** Días de atraso (`hoy − vencimiento`), acotado a 0 cuando aún no vence o no hay fecha. */
export const diasVencido = (fechaVencimiento: string | null, today: string): number =>
  Math.max(0, -(daysUntilDue(fechaVencimiento, today) ?? 0));

/**
 * ¿La cuenta todavía representa dinero por cobrar? Conserva saldo (`saldo > 0`)
 * y no está `Pagada` ni `Cancelada`. Hace falta mirar el estatus porque cancelar
 * la factura pone la CxC en `Cancelada` SIN llevar su saldo a 0: ese saldo ya no
 * se cobra. Es el conjunto que suman "Total por Cobrar" y "Por Vencer", y la
 * base de `isCuentaVencida`.
 */
export const tieneSaldoPorCobrar = (
  cuenta: Pick<CuentaPorCobrar, "estatus" | "saldo">,
): boolean =>
  cuenta.estatus !== "Pagada" &&
  cuenta.estatus !== "Cancelada" &&
  safeParseAmount(cuenta.saldo) > 0;

/**
 * DEFINICIÓN ÚNICA DE "VENCIDA" — fuente de verdad compartida por TODAS las
 * superficies de vencido: KPI "Vencido" (`totalVencido`/`cuentasVencidas`),
 * antigüedad de saldos, alerta (banner) y la columna "Días venc." de la tabla.
 * Ninguna superficie debe usar otro criterio; si cambia, cambia aquí.
 *
 * Una cuenta está vencida cuando cumple LAS TRES:
 *   1. conserva saldo abierto (`saldo > 0`),
 *   2. no está `Pagada` ni `Cancelada` (estados terminales que ya no
 *      representan dinero por cobrar), y
 *   3. su fecha de vencimiento es ANTERIOR a hoy (`fecha_vencimiento < hoy`).
 *      Una cuenta que vence HOY todavía no está vencida: es "por vencer" (ver
 *      `porVencer30`) y la antigüedad empieza en "1–30 días". Mismo criterio que
 *      el filtro `?vencidas=` del backend (`fecha_vencimiento__lt=localdate()`)
 *      y que CxP. Sin `fecha_vencimiento` o con una inválida NO es vencida.
 *
 * Se deriva por FECHA en el cliente porque el backend no tiene un estatus
 * "Vencida": su enum es Pendiente/Parcial/Pagada/Cancelada y una cuenta vencida
 * sigue leyéndose `Pendiente` o `Parcial`. Vencida solo existe como el filtro
 * `?vencidas=` del backend, que también la calcula por fecha. `estatus` se usa
 * solo para descartar estados terminales (Pagada/Cancelada).
 */
export const isCuentaVencida = (
  cuenta: Pick<CuentaPorCobrar, "estatus" | "saldo" | "fecha_vencimiento">,
  today: string,
): boolean => {
  if (!tieneSaldoPorCobrar(cuenta)) return false;
  const dias = daysUntilDue(cuenta.fecha_vencimiento, today);
  return dias !== null && dias < 0;
};

/** Folio de presentación derivado del `id` real (el backend no expone folio de CxC). */
export const formatFolioCxc = (id: number): string =>
  `CXC-${String(id).padStart(5, "0")}`;

/** Enriquece una cuenta con los campos derivados que consume la tabla. */
export const mapCuentaToRow = (
  cuenta: CuentaPorCobrarList,
  today: string,
): CuentaPorCobrarRow => ({
  ...cuenta,
  folio_cxc: formatFolioCxc(cuenta.id),
  dias_vencido: diasVencido(cuenta.fecha_vencimiento, today),
  // Mismo criterio (`isCuentaVencida`) que alimenta KPIs, antigüedad y alerta,
  // de modo que la fila y los agregados nunca se contradicen.
  esta_vencida: isCuentaVencida(cuenta, today),
});

/** Mapea toda la lista a filas de tabla contra un mismo "hoy". */
export const mapCuentasToRows = (
  cuentas: CuentaPorCobrarList[],
  today: string,
): CuentaPorCobrarRow[] => cuentas.map((c) => mapCuentaToRow(c, today));

/** ¿La fecha `YYYY-MM-DD` cae en el mismo mes y año que `today`? Compara el texto, sin zonas. */
const esMismoMes = (fecha: string, today: string): boolean =>
  ISO_DATE_RE.test(fecha) && fecha.slice(0, 7) === today.slice(0, 7);

/**
 * Calcula los KPIs del encabezado.
 *
 * - `totalPorCobrar`: suma de `saldo` de las cuentas con saldo por cobrar
 *   (`tieneSaldoPorCobrar`), la semántica del filtro `saldo_pendiente=true` del
 *   backend. Una `Cancelada` conserva su saldo (cancelar la factura no lo pone
 *   en 0) y NO aporta: ese dinero ya no se cobra.
 * - `totalVencido` / `cuentasVencidas`: cuentas vencidas según la definición
 *   ÚNICA `isCuentaVencida` (por fecha, no por `estatus`; ver su docstring). Es
 *   el mismo criterio que usan la antigüedad, la alerta y la columna de la
 *   tabla, así que todos los indicadores de vencido concuerdan.
 * - `porVencer30`: saldo por cobrar (`tieneSaldoPorCobrar`) cuyo vencimiento cae entre HOY
 *   y los próximos 30 días (`0 <= dias <= 30`). Es el complemento sin traslape
 *   de lo vencido: una cuenta que vence HOY (`dias = 0`) todavía no es vencida,
 *   así que cuenta aquí. Requiere aritmética de fechas (no hay estatus ni
 *   parámetro del backend equivalente).
 * - `cobradoEsteMes`: APROXIMACIÓN. La respuesta no trae historial de pagos,
 *   solo `fecha_ultimo_pago`, `total` y `saldo`. Para las cuentas cuyo último
 *   pago cae en el mes en curso se toma `total − saldo` como proxy del monto
 *   cobrado. Es exacto solo para cuentas de un único pago; en cuentas con pagos
 *   en varios meses sobreestima (imputa todo el abono al mes del último pago).
 */
export const computeCxcKpis = (
  cuentas: CuentaPorCobrar[],
  today: string,
): CxCKpis => {
  // Por moneda (EC-601): cada indicador registra la moneda de TODA cuenta (con
  // 0 si no aporta), así que los cuatro listan las mismas monedas.
  const totalPorCobrar = createCurrencyTotals();
  const totalVencido = createCurrencyTotals();
  const porVencer30 = createCurrencyTotals();
  const cobradoEsteMes = createCurrencyTotals();
  let cuentasVencidas = 0;

  for (const c of cuentas) {
    const moneda = monedaDe(c);
    const saldo = safeParseAmount(c.saldo);
    const porCobrar = tieneSaldoPorCobrar(c);
    totalPorCobrar.add(moneda, porCobrar ? saldo : 0);
    totalVencido.add(moneda);
    porVencer30.add(moneda);
    cobradoEsteMes.add(moneda);

    if (isCuentaVencida(c, today)) {
      totalVencido.add(moneda, saldo);
      cuentasVencidas += 1;
    }

    if (porCobrar) {
      // 0..30: lo que vence HOY (dias = 0) aún no está vencido.
      const dias = daysUntilDue(c.fecha_vencimiento, today);
      if (dias !== null && dias >= 0 && dias <= 30) porVencer30.add(moneda, saldo);
    }

    if (c.fecha_ultimo_pago && esMismoMes(c.fecha_ultimo_pago, today)) {
      const abonado = safeParseAmount(c.total) - saldo;
      if (abonado > 0) cobradoEsteMes.add(moneda, abonado);
    }
  }

  return {
    totalPorCobrar: totalPorCobrar.list(),
    totalVencido: totalVencido.list(),
    porVencer30: porVencer30.list(),
    cobradoEsteMes: cobradoEsteMes.list(),
    cuentasVencidas,
  };
};

// Rangos de antigüedad (días de atraso). El último es abierto (91 → ∞).
const AGING_DEFS: Array<{ key: string; label: string; min: number; max: number }> = [
  { key: "1-30", label: "1–30 días", min: 1, max: 30 },
  { key: "31-60", label: "31–60 días", min: 31, max: 60 },
  { key: "61-90", label: "61–90 días", min: 61, max: 90 },
  { key: "90+", label: "+90 días", min: 91, max: Infinity },
];

/** Los rangos de antigüedad en 0, para una distribución sin cuentas. */
export const emptyAgingBuckets = (): AgingBucket[] =>
  AGING_DEFS.map(({ key, label }) => ({ key, label, count: 0, amount: 0 }));

/**
 * Distribuye el saldo vencido por antigüedad, UNA distribución por moneda
 * (EC-601) para cada moneda del conjunto —también las que no tienen nada
 * vencido—, en el orden de `currencyTotals`. El conjunto de "vencidas" usa la
 * MISMA definición `isCuentaVencida` que el KPI "Vencido" y la alerta, de modo
 * que el total de cada moneda coincide EXACTAMENTE con su `totalVencido`: toda
 * cuenta vencida tiene `diasVencido >= 1` (vencer hoy aún no es vencida) y los
 * rangos cubren `[1, ∞)` sin huecos, así que cada cuenta cae en exactamente
 * uno. Cada cuenta se ubica según sus días de atraso (`hoy − fecha_vencimiento`).
 */
export const computeAgingBuckets = (
  cuentas: CuentaPorCobrar[],
  today: string,
): AgingByCurrency[] =>
  groupByCurrency(cuentas, monedaDe).map(({ moneda, items }) => {
    const vencidas = items.filter((c) => isCuentaVencida(c, today));
    const buckets = AGING_DEFS.map(({ key, label, min, max }) => {
      const enRango = vencidas.filter((c) => {
        const dias = diasVencido(c.fecha_vencimiento, today);
        return dias >= min && dias <= max;
      });
      const amount = sumAmounts(enRango.map((c) => safeParseAmount(c.saldo)));
      return { key, label, count: enRango.length, amount };
    });
    return { moneda, total: sumAmounts(buckets.map((b) => b.amount)), buckets };
  });

/**
 * ¿La lectura de ESTA instancia falló después de montarse? Es decir, ya vio una
 * respuesta propia (`isFetchedAfterMount`) y el último error es posterior a los
 * últimos datos. Para un consumidor que relee al montarse
 * (`refetchOnMount: "always"`) y no debe decidir con la copia en caché si esa
 * relectura falla: el selector de facturas de notas de crédito.
 */
export const readFailedAfterMount = (state: {
  isFetchedAfterMount: boolean;
  errorUpdatedAt: number;
  dataUpdatedAt: number;
}): boolean => state.isFetchedAfterMount && state.errorUpdatedAt > state.dataUpdatedAt;
