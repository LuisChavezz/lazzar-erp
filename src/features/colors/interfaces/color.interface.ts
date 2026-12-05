export interface Color {
  id: number;
  nombre: string;
  /** Código corto (máx. 3). Forma parte del SKU generado por el backend. */
  codigo: string;
  /**
   * Clave del color en los SKU del catálogo oficial de Proscai (`MAR`, `M/R`):
   * los 3 caracteres que siguen al `cod_proscai` del producto (EC-1057). Casi
   * nunca es `codigo`. `null` = sin clave: el backend no arma el SKU oficial
   * con este color. Solo lectura aquí: el alta y la edición no la mandan.
   */
  cod_proscai?: string | null;
  /** Siempre con `#` (`#RRGGBB`): los consumidores lo pintan tal cual como color CSS. */
  codigo_hex: string;
}

/**
 * Cuerpo del alta y de la edición. La edición es un PUT, así que también lleva
 * `codigo` (el que ya tenía: no se edita, ver `useColorForm`).
 */
export interface ColorCreate {
  nombre: string;
  codigo: string;
  codigo_hex: string;
}
