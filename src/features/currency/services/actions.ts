import { v1_api } from "@/src/api/v1.api";
import { Currency, CurrencyCreate, CurrencyPatch } from "../interfaces/currency.interface";


export const getCurrencies = async (): Promise<Currency[]> => {
  const response = await v1_api.get("/nucleo/monedas/");

  return response.data;
};

export const createCurrency = async (currency: CurrencyCreate): Promise<Currency> => {
  const response = await v1_api.post("/nucleo/monedas/", currency);

  return response.data;
};

/**
 * `codigoIso` es el código con que se ABRIÓ la moneda: el backend la busca por él,
 * así que con otro se editaría otra moneda (EC-1174).
 *
 * Viaja siempre también en el cuerpo, aunque no cambie: no afecta a una edición
 * legítima y cubre un backend desplegado sin nucleo-erp#1966. Desde ese cambio, quien
 * no es superusuario recibe 403 al escribir en una moneda global, llegue o no
 * `codigo_iso`; antes solo se revisaba si llegaba.
 */
export const updateCurrency = async (
  codigoIso: string,
  changes: CurrencyPatch
): Promise<Currency> => {
  const response = await v1_api.patch(`/nucleo/monedas/${codigoIso}/`, {
    ...changes,
    codigo_iso: codigoIso,
  });

  return response.data;
};

export const deleteCurrency = async (currencyIso: string) => {
  const response = await v1_api.delete(`/nucleo/monedas/${currencyIso}/`);

  return response.data;
};
