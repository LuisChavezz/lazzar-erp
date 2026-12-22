//
// ─── Lista de materiales (BOM) por variante de producto ─────────────────────
//

/**
 * Renglón de materia prima dentro de la lista de materiales.
 *
 * Corresponde a cada elemento de `materia_prima_detalle`. El valor
 * decimal (`cantidad`) llega como string desde el backend
 * (DRF serializa los `DecimalField` como cadenas para no perder precisión).
 */
export interface BomDetalle {
  bom_detalle_id: number;
  /** Cantidad de componente requerida — decimal como string, e.g. "1.58" */
  cantidad: string;
  obligatorio: boolean;
  observaciones: string | null;
  activo: boolean;
  /** Identificador de la BOM a la que pertenece este renglón */
  bom: number;
  variante_produccion: number | null;
  /** Identificador del componente (producto-variante consumido) */
  componente: number;
  /** Nombre legible del componente — resuelto por el backend */
  componente_nombre: string | null;
  /** Color del material (variante del `componente`, nucleo-erp#1930); `null` sin color. */
  componente_variante: number | null;
  componente_variante_sku: string | null;
  /** Nombre del color. `componente_nombre` no lo incluye (`materialNameWithColor`). */
  componente_variante_color: string | null;
  /** Identificador de la unidad de medida */
  unidad: number;
  /** Clave legible de la unidad de medida — resuelta por el backend */
  unidad_clave: string | null;
}

/** OP abierta que usa la BOM (nucleo-erp#1945). */
export interface BomOpAbierta {
  op_id: number;
  folio_op: string;
}

/**
 * Lista de materiales (Bill of Materials) de una variante de producto.
 *
 * Respuesta del endpoint `GET /produccion/lista-material`. El endpoint
 * devuelve un arreglo de `Bom` (ver {@link getBom}).
 */
export interface Bom {
  bom_id: number;
  /** Renglones de materia prima que componen la lista de materiales */
  materia_prima_detalle: BomDetalle[];
  version: number;
  activo: boolean;
  observaciones: string | null;
  empresa: number;
  producto_variante: number;
  variante_produccion: number | null;
  /**
   * OP abiertas de esta BOM que el usuario puede ver, incluidas las de muestra.
   * Solo viene en `lista-material/?producto_variante_id=`, igual que la siguiente.
   */
  ops_abiertas?: BomOpAbierta[];
  /** Cuántas hay en sucursales que el usuario no puede ver. */
  ops_abiertas_otras_sucursales?: number;
}

//
// ─── Payloads de escritura (POST) ─────────────────────────────────────────────
//

/** Renglón de materia prima en el cuerpo del POST `lista-material`. */
export interface MateriaPrimaDetalleCreate {
  variante_produccion: number | null;
  componente: number;
  /** Color del material (variante del `componente`). Se omite sin color. */
  componente_variante?: number;
  cantidad: number;
  unidad: number;
  obligatorio: boolean;
  observaciones: string;
}

/** Cuerpo completo para crear una lista de materiales (`POST /produccion/lista-material/`). */
export interface ListaMaterialCreate {
  empresa: number;
  producto_variante: number;
  variante_produccion: number | null;
  version: number;
  observaciones: string;
  materia_prima_detalle: MateriaPrimaDetalleCreate[];
}

//
// ─── BOM Bulk ─────────────────────────────────────────────────────────────────
//

/** Renglón de detalle en la respuesta del endpoint bulk de listas de materiales. */
export interface BomBulkDetalle {
  bom_detalle_id: number;
  componente_nombre: string;
  unidad_clave: string;
  cantidad: string;
  obligatorio: boolean;
  observaciones: string;
  activo: boolean;
  bom: number;
  variante_produccion: number | null;
  componente: number;
  /** Color del material (variante del `componente`, nucleo-erp#1930); `null` sin color. */
  componente_variante: number | null;
  componente_variante_sku: string | null;
  /** Nombre del color. `componente_nombre` no lo incluye (`materialNameWithColor`). */
  componente_variante_color: string | null;
  unidad: number;
}

/** Respuesta por variante en el endpoint `GET /produccion/lista-material/bulk/`. */
export interface BomBulkItem {
  producto_variante_id: number;
  bom_id: number;
  detalles: BomBulkDetalle[];
}
