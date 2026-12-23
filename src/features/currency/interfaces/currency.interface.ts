export interface Currency {
  id: number;
  codigo_iso: string;
  nombre: string;
  /** `null` en monedas guardadas sin símbolo. */
  simbolo: string | null;
  decimales: number;
  activo: boolean;
  created_at: string;
  updated_at: string;
}

export interface CurrencyCreate {
  codigo_iso: string;
  nombre: string;
  simbolo: string;
  decimales: number;
}

/** Edición (PATCH): solo los campos que cambiaron. El código se define en el alta. */
export type CurrencyPatch = Partial<Omit<CurrencyCreate, "codigo_iso">>;
