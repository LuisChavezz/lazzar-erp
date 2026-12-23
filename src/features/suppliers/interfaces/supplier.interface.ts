import { Company } from "../../companies/interfaces/company.interface";
import {
  RegimenFiscal,
  FormaPago,
  MetodoPago,
} from "../../sat/interfaces/sat-info.interface";
import { Currency } from "../../currency/interfaces/currency.interface";

export interface Supplier {
  id: number;
  empresa: Company["id"];
  codigo: string;
  nombre: string;
  razon_social: string;
  rfc: string;
  /** Correo, teléfono y contacto son opcionales: vacíos llegan como `""`. */
  email: string;
  telefono: string;
  contacto_principal: string;
  dias_credito: number;
  limite_credito: string;
  sat_regimen_fiscal: RegimenFiscal["id_sat_regimen_fiscal"];
  sat_forma_pago: FormaPago["id_sat_forma_pago"];
  sat_metodo_pago: MetodoPago["id_sat_metodo_pago"];
  moneda: Currency["id"];
  /** Tipos (EC-1173): puede tener varios o ninguno. Ver `constants/supplierTypes`. */
  es_proveedor_mp: boolean;
  es_proveedor_pt: boolean;
  /** Centro de bordado: puede recibir la SM de una OB. */
  es_bordador: boolean;
  /** Confecciona órdenes de producción (centro de confección externo). */
  es_maquilero: boolean;
  /** Exige `pais` y al menos una de las tres casillas `internacional_*`. */
  es_internacional: boolean;
  internacional_telas: boolean;
  internacional_avios: boolean;
  internacional_prendas: boolean;
  /** Nombre del país (texto libre en el backend); `""` si no es internacional. */
  pais: string;
  /** Identificación fiscal en su país; `""` si no se conoce. */
  tax_id: string;
}

/**
 * Cuerpo del POST. Sin `codigo`: el backend lo genera (`PROV00001`, consecutivo
 * por empresa) y lo ignora si se envía, también al editar.
 */
export type SupplierCreate = Omit<Supplier, "id" | "codigo">;

/**
 * Cuerpo del PATCH: solo los campos que cambiaron (`buildSupplierUpdatePayload`).
 * Sin `empresa`: omitirla conserva la guardada.
 */
export type SupplierUpdate = Partial<Omit<SupplierCreate, "empresa">>;
