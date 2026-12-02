import type { ReceiptOnboardingParams } from "../interfaces/receipt-onboarding.interface";

/** Los filtros de entrada: sin texto y con los dos tipos de compra. */
export const EMPTY_RECEIPT_ONBOARDING_PARAMS: ReceiptOnboardingParams = { q: "", tipoCompra: null };

/**
 * `?q=&tipo_compra=` de los onboardings de recepción, sin los vacíos, y la
 * orden puntual (`orden_compra_id` / `orden_produccion_id`, EC-985) si se pide.
 */
export const receiptOnboardingQueryParams = ({
  q,
  tipoCompra,
  ordenCompraId,
  ordenProduccionId,
}: ReceiptOnboardingParams) => ({
  ...(q ? { q } : {}),
  ...(tipoCompra ? { tipo_compra: tipoCompra } : {}),
  ...(ordenCompraId ? { orden_compra_id: ordenCompraId } : {}),
  ...(ordenProduccionId ? { orden_produccion_id: ordenProduccionId } : {}),
});

/** ¿Son los filtros de entrada? Su error ocupa el paso entero (no hay lista anterior). */
export const isInitialReceiptOnboardingParams = ({
  q,
  tipoCompra,
  ordenCompraId,
  ordenProduccionId,
}: ReceiptOnboardingParams) =>
  q === "" && tipoCompra === null && !ordenCompraId && !ordenProduccionId;
