export interface Size {
  id: number;
  nombre: string;
  /**
   * Clave de la talla en los SKU del catálogo oficial de Proscai: lo que sigue
   * al color (EC-1057). Casi siempre es `nombre`, pero no siempre (`2XCH` →
   * `2XC`). `null` = sin clave. Solo lectura aquí: el alta y la edición no la mandan.
   */
  cod_proscai?: string | null;
}

export interface SizeCreate {
  nombre: string;
}