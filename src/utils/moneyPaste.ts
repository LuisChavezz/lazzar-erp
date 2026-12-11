/**
 * ¿Se acepta pegar `text` en un importe (`MoneyInput`, EC-1086)?
 *
 * La coma es separador de miles (regla es-MX) y el input la descarta. Un texto
 * cuya coma NO separa miles ("3,50", "1.250,50", "1,5") se convertiría en otro
 * importe sin aviso ("3,50" → 350), así que se rechaza: cada coma debe ir
 * seguida de exactamente 3 dígitos y luego el fin del texto, un "." u otra coma.
 * Sin comas siempre se acepta (el input filtra lo demás).
 */
export const isAcceptedMoneyPaste = (text: string): boolean =>
  !/,(?!\d{3}(?:$|[.,]))/.test(text.trim());
