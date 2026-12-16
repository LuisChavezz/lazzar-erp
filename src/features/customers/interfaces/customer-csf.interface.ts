/**
 * Régimen VIGENTE (sin fecha fin) de la constancia, en el orden en que la
 * constancia los lista. Uno que el backend no reconoce llega con `id` y
 * `codigo` en `null` y la descripción tal como la trae la constancia: no está
 * en el catálogo SAT del ERP, coincide solo en parte o no aplica al tipo de
 * persona del RFC (nucleo-erp#1903). La respuesta no dice cuál.
 */
export interface CsfRegimenFiscal {
  id: number | null;
  codigo: string | null;
  descripcion: string;
  /** "YYYY-MM-DD". */
  fecha_inicio: string;
}

/**
 * Datos leídos de la Constancia de Situación Fiscal
 * (`POST /terceros/clientes/importar-csf/`, `datos`). Los textos ya vienen
 * recortados al `max_length` de `Cliente`; un texto ausente llega como `""` o
 * `null` según el campo.
 */
export interface CustomerCsfDatos {
  rfc: string;
  curp: string | null;
  razon_social: string;
  /** La misma razón social: la constancia no trae un nombre comercial. */
  nombre: string;
  /** Solo con un único régimen vigente y del catálogo; si no, `null`. */
  sat_regimen_fiscal: number | null;
  /** Código del régimen de arriba, o `""`. */
  sat_regimen_fiscal_codigo: string;
  regimenes_fiscales: CsfRegimenFiscal[];
  /** Tipo y nombre de la vialidad, sin números. */
  direccion_fiscal: string;
  numero_exterior: string | null;
  numero_interior: string | null;
  colonia: string;
  codigo_postal: string;
  /** Municipio o demarcación territorial. */
  delegacion: string | null;
  ciudad: string;
  estado: string;
  correo: string;
  pais: string;
}

/**
 * Respuesta de `POST /terceros/clientes/importar-csf/`. No crea ni guarda
 * nada (tampoco el PDF): el alta sigue siendo `POST /terceros/clientes/`.
 */
export interface CustomerCsfImport {
  datos: CustomerCsfDatos;
  /** Cliente activo con ese RFC entre los que el usuario VE; si no, `null`. */
  cliente_existente_id: number | null;
  /** El RFC ya existe en la empresa, aunque el usuario no vea ese cliente. */
  rfc_ya_registrado: boolean;
}
