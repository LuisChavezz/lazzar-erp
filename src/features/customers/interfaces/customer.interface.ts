import { Company } from "../../companies/interfaces/company.interface";
import { RegimenFiscal, UsoCfdi } from "../../sat/interfaces/sat-info.interface";

/**
 * Campos del ERP que Facturama exige para dar de alta al cliente, en el orden
 * en que el backend los reporta (`terceros/facturama.py`, `faltantes()`).
 * `razon_social` falta si está vacía, aunque haya `nombre` (#672).
 */
export type FacturamaFaltante =
  | "correo"
  | "rfc"
  | "razon_social"
  | "sat_regimen_fiscal"
  | "sat_uso_cfdi"
  | "codigo_postal";

export interface Customer {
  id: string;
  empresa: Company["id"];
  razon_social: string;
  nombre: string;
  telefono: string;
  correo: string;
  rfc: string;
  direccion_fiscal: string;
  colonia: string;
  codigo_postal: string;
  ciudad: string;
  estado: string;
  /** Domicilio fiscal y CURP (EC-1113). Opcionales: una fila de otra lectura puede no traerlos. */
  numero_exterior?: string | null;
  numero_interior?: string | null;
  /** Municipio o demarcación territorial. */
  delegacion?: string | null;
  curp?: string | null;
  activo: boolean;
  sat_regimen_fiscal: RegimenFiscal["id_sat_regimen_fiscal"];
  sat_uso_cfdi: UsoCfdi["id_sat_uso_cfdi"];
  /**
   * NO es informativo: una factura de venta registrada sin fecha de vencimiento
   * vence (ella y su cuenta por cobrar) hoy + estos días.
   */
  dias_credito: number;
  /**
   * Decimal(14,2) como string. Solo informativo (nada en el backend lo lee) y
   * SIN moneda: no se pinta con símbolo ni se opera contra la cartera.
   */
  limite_credito: string;
  /**
   * Solo lectura (#659). `null`: la empresa DEL CLIENTE no usa Facturama.
   * `true`: el cliente está en Facturama y no le falta nada. `false`: no se ha
   * subido, falte algo (`facturama_faltantes`) o no. Sin faltantes es un cliente
   * heredado: anterior a la sincronización, o guardado sin `Id` antes de #675
   * (puede que ya exista en Facturama). Volver a guardarlo completo es lo único
   * que lo sube.
   */
  facturama_verificado: boolean | null;
  /** Lo que le falta para subirse a Facturama; `[]` cuando el verificado es `null`. */
  facturama_faltantes: FacturamaFaltante[];
}

/**
 * Fila del LISTADO de clientes (`GET /terceros/clientes/`, con o sin `limit`):
 * `Customer` más `fecha_ultima_compra` (EC-853), que el backend anota SOLO en
 * listado y detalle. Alta y edición (`POST`/`PATCH`) responden `Customer` sin
 * ella, así que nunca se arma una fila a partir de la respuesta de un guardado:
 * las mutaciones invalidan `["customers"]` y la fila se relee.
 */
export interface CustomerListItem extends Customer {
  /**
   * Día ("YYYY-MM-DD", calendario local del backend) del pedido más reciente
   * del cliente que es venta real (sin MUESTRA, PEDIDO DE ERROR, BORRADOR, POR
   * AUTORIZAR ni CANCELADO; la misma regla que Mesa de Control). `null`: el
   * cliente nunca ha comprado. Al ordenar por ella, los `null` van al final en
   * ambas direcciones.
   */
  fecha_ultima_compra: string | null;
  /** Persona de contacto (texto libre). No entra en la búsqueda del backend. */
  contacto: string | null;
  /** Celular; la búsqueda del backend lo incluye (EC-1048). */
  celular: string | null;
}

/**
 * Respuesta de `POST /terceros/clientes/`: el cliente más
 * `facturama_sincronizado`, `true` si quedó en el catálogo de clientes de
 * Facturama y `false` si no se subió (la empresa no usa Facturama o al cliente
 * le falta algo). Para el estado del cliente se lee `facturama_verificado`,
 * que distingue ambos casos.
 */
export interface CustomerCreateResponse extends Customer {
  facturama_sincronizado?: boolean;
}

/**
 * Pedido resumido dentro de `resumen_comercial` (`pedidos_recientes` y
 * `ultimo_pedido`). Lo arma el backend con `.values()` fuera de un serializer:
 * `gran_total` llega como número JSON (no string decimal), `estatus` es el
 * entero crudo del enum y `fecha` un datetime ISO completo con offset.
 */
export interface ResumenComercialPedido {
  id: number;
  folio: string;
  fecha: string;
  estatus: number;
  estatus_display: string;
  /**
   * AUSENTE (la clave no viene) para quien no ve importes de pedidos
   * (`resumen_comercial.puede_ver_importes: false`, EC-784): no es un cero.
   */
  gran_total?: number;
  /** Código ISO 4217 (p.ej. "MXN"). */
  moneda: string;
}

export interface ResumenComercialMonto {
  /** Código ISO 4217 (p.ej. "MXN"). */
  moneda: string;
  total: number;
}

/**
 * Antigüedad de saldos de UNA moneda (`resumen_comercial.cartera`). Excluye
 * cuentas por cobrar canceladas y las de saldo cero. A diferencia del resto del
 * resumen, aquí los importes llegan como STRING con 2 decimales.
 */
export interface CarteraMoneda {
  /** Código ISO 4217 (p.ej. "MXN"). */
  moneda: string;
  saldo_total: string;
  por_vencer: string;
  vencido_1_30: string;
  vencido_31_60: string;
  vencido_61_90: string;
  vencido_91_120: string;
  vencido_mas_120: string;
}

/**
 * Bloque de solo lectura que `GET /terceros/clientes/{id}/` agrega al
 * `ClienteSerializer`. NO viene en el listado ni en la respuesta del PATCH.
 */
export interface ResumenComercial {
  /** Pedidos activos del cliente, INCLUIDOS los cancelados. */
  total_pedidos: number;
  total_cotizaciones: number;
  /**
   * `{ <label de estatus del backend>: conteo }` — p.ej. `{ "AUTORIZADA": 18 }`.
   * Disperso: un estatus sin pedidos no aparece (no viene en 0).
   */
  pedidos_por_estatus: Record<string, number>;
  /**
   * Suma de `gran_total` por moneda, EXCLUYENDO pedidos cancelados. AUSENTE (la
   * clave no viene) para quien no ve importes de pedidos (`puede_ver_importes`).
   */
  montos_por_moneda?: ResumenComercialMonto[];
  /**
   * Regla de importes de pedidos (contabilidad de ventas o de compras, EC-784).
   * Sin ella el backend quita `montos_por_moneda` y el `gran_total` de
   * `pedidos_recientes` y `ultimo_pedido`; conteos, folios y fechas quedan.
   * Opcional por defensa: solo un `true` explícito muestra importes.
   */
  puede_ver_importes?: boolean;
  ultimo_pedido: ResumenComercialPedido | null;
  /** Hasta 5, del más reciente al más antiguo. */
  pedidos_recientes: ResumenComercialPedido[];
  /** Una entrada por moneda; `[]` si el cliente no tiene saldo pendiente. */
  cartera: CarteraMoneda[];
}

/**
 * Respuesta de `GET /terceros/clientes/{id}/`. `resumen_comercial` es opcional
 * porque mientras llega el detalle se muestra la fila del listado como
 * `placeholderData`, que no lo trae.
 */
export interface CustomerDetail extends Customer {
  /**
   * Viene en el detalle real (EC-853). Opcional porque el placeholder puede ser
   * una fila de otra lectura; el detalle no la pinta.
   */
  fecha_ultima_compra?: string | null;
  resumen_comercial?: ResumenComercial;
}

export interface CustomerCreate {
  empresa: Company["id"];
  razon_social: string;
  nombre: string;
  telefono: string;
  correo: string;
  rfc: string;
  direccion_fiscal: string;
  colonia: string;
  codigo_postal: string;
  ciudad: string;
  estado: string;
  sat_regimen_fiscal: RegimenFiscal["id_sat_regimen_fiscal"];
  sat_uso_cfdi: UsoCfdi["id_sat_uso_cfdi"];
  /** Vacío = `null`. */
  numero_exterior?: string | null;
  numero_interior?: string | null;
  delegacion?: string | null;
  curp?: string | null;
  /** Opcionales: omitidos, el alta usa 0. */
  dias_credito?: number;
  limite_credito?: string;
}

/**
 * Cuerpo de `PATCH /terceros/clientes/{id}/` (EC-1118): solo los campos que el
 * usuario cambió (ver `buildCustomerUpdatePayload`); lo omitido conserva lo
 * guardado. Sin `empresa`, que el backend no deja cambiar.
 */
export type CustomerUpdate = Partial<Omit<CustomerCreate, "empresa">>;

/** Parámetros de `GET /terceros/clientes/verificar-rfc/`. */
export interface VerifyCustomerRfcParams {
  rfc: string;
  /** Solo al editar: aplica la regla de la empresa de ESE cliente. */
  cliente?: number;
}

/**
 * Resultado de `GET /terceros/clientes/verificar-rfc/`: el mismo veredicto y el
 * mismo mensaje que daría guardar ese RFC. No revisa duplicados ni el estatus
 * en el SAT.
 */
export interface CustomerRfcVerification {
  /** RFC normalizado (sin espacios, en mayúsculas). */
  rfc: string;
  valido: boolean;
  /** Mensaje con el que el guardado rechazaría el campo `rfc`; `null` si es válido. */
  error: string | null;
  /**
   * `true` si se revisaron formato y dígito verificador (la empresa usa
   * Facturama); `false` si solo se revisó la longitud.
   */
  formato_verificado: boolean;
}