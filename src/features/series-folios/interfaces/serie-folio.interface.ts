import { Branch } from "../../branches/interfaces/branch.interface";
import { Company } from "../../companies/interfaces/company.interface";

export interface SerieFolio {
  id_serie_folio: number;
  tipo_documento: string;
  serie: string;
  folio_actual: number;
  /** `null` o 0: la serie empieza en 1. */
  folio_inicial: number | null;
  /** `null`: sin límite. */
  folio_final: number | null;
  /** Admite `{anio}`, que el backend cambia por el año en curso. */
  prefijo: string | null;
  /** Admite `{anio}`, como `prefijo`. */
  sufijo: string | null;
  relleno_ceros: number;
  separador: string;
  incluir_anio: boolean;
  reiniciar_anual: boolean;
  /** `null` hasta que la serie genera su primer folio. */
  ultimo_anio: number | null;
  activo: boolean;
  created_at: string;
  updated_at: string;
  empresa: Company["id"];
  sucursal: Branch["id"];
}

export interface SerieFolioCreate {
  tipo_documento: string;
  serie: string;
  folio_inicial: number | null;
  folio_final: number | null;
  prefijo: string;
  sufijo: string;
  relleno_ceros: number;
  separador: string;
  incluir_anio: boolean;
  reiniciar_anual: boolean;
  sucursal: Branch["id"];
}

/** Edición (PATCH): solo los campos que cambiaron. */
export type SerieFolioPatch = Partial<SerieFolioCreate>;
