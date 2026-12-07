import { createCurrencyTotals, type CurrencyTotal } from "@/src/utils/currencyTotals";
import { safeParseAmount } from "@/src/utils/formatCurrency";
import type { QuoteKpiMoneda, QuoteKpis } from "../interfaces/quote-list.interface";
import { PENDING_AUTHORIZATION_QUOTE_STATUS, REJECTED_QUOTE_STATUS } from "./quoteStatusRules";

/**
 * Lecturas de `kpis/` para las tarjetas de cotizaciones (QuoteStats, el
 * dashboard de `/sales` y, con `mesa-control/kpis/`, el de Mesa de Control). Puras: todo el cálculo es del backend salvo la
 * suma por moneda sin las rechazadas, que se hace en centavos enteros.
 */

/** Conteo de un estatus del catálogo; 0 si el bloque no viene. */
export const getQuoteKpiStatusCount = (kpis: QuoteKpis, estatus: number): number =>
  kpis.por_estatus.find((block) => block.estatus === estatus)?.total ?? 0;

/** Cotizaciones "Por autorizar" (estatus 2). */
export const getPendingAuthorizationCount = (kpis: QuoteKpis): number =>
  getQuoteKpiStatusCount(kpis, PENDING_AUTHORIZATION_QUOTE_STATUS);

/**
 * `por_moneda` del backend como `CurrencyTotal` (lo que pintan
 * `CurrencyTotalsValue` y `formatCurrencyTotalsInline`): un importe por moneda,
 * en el orden en que llega (por código, sin moneda al final), sin sumar nada.
 */
const toCurrencyTotals = (entries: QuoteKpiMoneda[]): CurrencyTotal[] =>
  entries.map((entry) => ({ moneda: entry.moneda, total: safeParseAmount(entry.gran_total) }));

/** Importe por moneda de UN estatus (`por_estatus[].por_moneda`); vacío si el bloque no viene. */
export const getQuoteKpiStatusAmounts = (kpis: QuoteKpis, estatus: number): CurrencyTotal[] =>
  toCurrencyTotals(kpis.por_estatus.find((block) => block.estatus === estatus)?.por_moneda ?? []);

/** Importe por moneda de todas las cotizaciones del conjunto (`por_moneda`). */
export const getQuoteKpiAmounts = (kpis: QuoteKpis): CurrencyTotal[] => toCurrencyTotals(kpis.por_moneda);

/** Importe y conteo de UNA moneda (`moneda: null` = sin moneda). */
export interface QuoteCurrencyAmount {
  moneda: string | null;
  /** Suma de `gran_total`, con 2 decimales exactos (sumada en centavos). */
  monto: number;
  /** Cotizaciones que aportan a ese importe. */
  cotizaciones: number;
}

/**
 * Importe por moneda de las cotizaciones SIN contar las rechazadas: la suma de
 * `por_estatus[].por_moneda` de todos los estatus salvo el 4, agrupada por
 * código y ordenada por código (sin moneda al final). Importes de monedas
 * distintas nunca se suman entre sí. Un estatus fuera del catálogo no trae
 * bloque y no entra.
 */
export const getQuoteAmountsExcludingRejected = (kpis: QuoteKpis): QuoteCurrencyAmount[] => {
  // Importes con el acumulador de EC-601 (centavos enteros, orden por código);
  // el conteo por moneda va aparte: `createCurrencyTotals` solo suma importes.
  const totals = createCurrencyTotals();
  const counts = new Map<string | null, number>();
  for (const block of kpis.por_estatus) {
    if (block.estatus === REJECTED_QUOTE_STATUS) continue;
    for (const entry of block.por_moneda) {
      totals.add(entry.moneda, safeParseAmount(entry.gran_total));
      counts.set(entry.moneda, (counts.get(entry.moneda) ?? 0) + entry.total);
    }
  }
  return totals.list().map(({ moneda, total }) => ({
    moneda,
    monto: total,
    cotizaciones: counts.get(moneda) ?? 0,
  }));
};
