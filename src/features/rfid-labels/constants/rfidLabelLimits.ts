/** Tope PRÁCTICO de etiquetas por envío, en la impresión nueva y en la
 *  reimpresión del historial. El backend admite hasta 10000, pero un lote RFID
 *  real es de pocas decenas; capar aquí evita que un typo lance cientos de
 *  etiquetas físicas. No es un límite del backend. */
export const MAX_CANTIDAD_UI = 100;
