/**
 * Cuenta bancaria que un Cobro o un Pago NUEVO preselecciona (EC-1069): la
 * ÚNICA cuenta ACTIVA en la moneda (por id) de sus facturas. Con varias, o con
 * ninguna, no hay una que sea "la" cuenta y no se elige nada; sin moneda
 * conocida (un cobro sin facturas, donde la cuenta es la que fija la moneda)
 * tampoco. Se compara por id y no por código: `codigo_iso` se repite entre una
 * moneda global y una de la empresa, y el backend exige el mismo id.
 */
export const pickSingleBankAccountId = (
  accounts: readonly { id: number; moneda: number; activo: boolean }[],
  monedaId: number | null | undefined,
): number | null => {
  if (monedaId === null || monedaId === undefined) return null;
  const matching = accounts.filter((account) => account.activo && account.moneda === monedaId);
  return matching.length === 1 ? matching[0].id : null;
};
