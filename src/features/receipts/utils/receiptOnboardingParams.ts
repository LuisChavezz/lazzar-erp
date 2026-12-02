import type { ReceiptOnboardingParams } from "../interfaces/receipt-onboarding.interface";

/** Los filtros de entrada: sin texto y con los dos tipos de compra. */
export const EMPTY_RECEIPT_ONBOARDING_PARAMS: ReceiptOnboardingParams = { q: "", tipoCompra: null };

/** `?q=&tipo_compra=` de los onboardings de recepción, sin los vacíos. */
export const receiptOnboardingQueryParams = ({ q, tipoCompra }: ReceiptOnboardingParams) => ({
  ...(q ? { q } : {}),
  ...(tipoCompra ? { tipo_compra: tipoCompra } : {}),
});

/** ¿Son los filtros de entrada? Su error ocupa el paso entero (no hay lista anterior). */
export const isInitialReceiptOnboardingParams = ({ q, tipoCompra }: ReceiptOnboardingParams) =>
  q === "" && tipoCompra === null;
