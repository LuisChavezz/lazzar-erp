import type {
  TipoCompra,
  UpdatePurchaseOrderResponse,
} from "./purchase-order.interface";

export interface PurchaseOrderOnboardingUser {
  id: number;
  email: string;
}

/**
 * Sucursal del catálogo del onboarding. La dirección y el teléfono son
 * columnas `null=True, blank=True` del backend: pueden llegar `null` o `""`.
 * `direccion` es la dirección completa en una línea, armada por el backend
 * (`direccion_sucursal`); `null` si la sucursal no tiene ninguna capturada.
 */
export interface PurchaseOrderOnboardingSucursal {
  id_sucursal: number;
  codigo: string;
  nombre: string;
  direccion: string | null;
  direccion_linea1: string | null;
  direccion_linea2: string | null;
  ciudad: string | null;
  estado: string | null;
  cp: string | null;
  pais: string | null;
  telefono: string | null;
}

/**
 * Almacén del catálogo del onboarding (EC-796): solo los `ACTIVO` de la
 * empresa, ordenados por `codigo`. `sucursal_id` es nullable en el backend
 * (almacén sin sucursal); el selector de la OC los excluye.
 */
export interface PurchaseOrderOnboardingAlmacen {
  id_almacen: number;
  codigo: string;
  nombre: string;
  sucursal_id: number | null;
}

export interface PurchaseOrderOnboardingMoneda {
  id: number;
  codigo_iso: string;
  nombre: string;
}

export interface PurchaseOrderOnboardingCatalogos {
  sucursales: PurchaseOrderOnboardingSucursal[];
  almacenes: PurchaseOrderOnboardingAlmacen[];
  monedas: PurchaseOrderOnboardingMoneda[];
}

export interface PurchaseOrderOnboardingProveedor {
  id: number;
  codigo: string;
  nombre: string;
  razon_social: string;
  rfc: string;
  /**
   * Moneda dada de alta en el proveedor (EC-689): la "Nueva OC" la preselecciona
   * al elegirlo. La FK es obligatoria en el backend, pero se tipa nullable por
   * defensa; además puede no estar en `catalogos.monedas` (inactiva o ajena).
   */
  moneda_id: number | null;
  moneda__codigo_iso: string | null;
}

export interface PurchaseOrderOnboardingProducto {
  id: number;
  codigo: string | null;
  cod_proscai: string;
  nombre: string;
  descripcion: string | null;
  /**
   * Precio de lista del catálogo (`null=True` en el backend). `null` también en
   * la fila armada con los datos de un renglón (`productFromLine`), que no lo
   * conoce: se pinta "—".
   */
  precio_base: number | null;
}

/**
 * Variante (SKU) de producto terminado del onboarding (EC-657). Solo llega
 * con `?tipo_compra=PT`; `color` y `talla` son NOMBRES y pueden faltar.
 */
export interface PurchaseOrderOnboardingVariante {
  id: number;
  sku: string;
  producto_id: number;
  producto_nombre: string;
  color: string | null;
  talla: string | null;
  precio_base: number;
}

export interface PurchaseOrderOnboardingBusqueda {
  proveedores: PurchaseOrderOnboardingProveedor[];
  productos: PurchaseOrderOnboardingProducto[];
  /** Siempre presente; vacía salvo con `?tipo_compra=PT`. */
  variantes: PurchaseOrderOnboardingVariante[];
  /**
   * `true` = la lista se cortó en su tope (1000 sin `*_limit`) y hay más: lo
   * que falta solo se encuentra buscando en el servidor (`*_q`).
   */
  proveedores_truncado: boolean;
  productos_truncado: boolean;
  variantes_truncado: boolean;
}

export interface PurchaseOrderOnboardingData {
  user: PurchaseOrderOnboardingUser;
  empresa_id: number;
  catalogos: PurchaseOrderOnboardingCatalogos;
  busqueda: PurchaseOrderOnboardingBusqueda;
}

// ─── Request body interfaces ────────────────────────────────────────────────

/**
 * Encabezados payload — sent in Step 1.
 *
 * No lleva `fecha_oc`: el servidor la fija al crear la orden y descarta la que
 * mande el cliente. `fecha_vencimiento` viaja como "yyyy-mm-dd" o `null` (sin
 * fecha de vencimiento). `referencia` es opcional: `""` se guarda como `null`.
 * `pedidos` son TODOS los pedidos a ligar (`[]` = ninguno); el campo legado
 * `pedido` nunca se manda.
 */
export interface PurchaseOrderEncabezados {
  orden_compra: {
    sucursal: number;
    /**
     * Almacén destino de la recepción (EC-796). Obligatorio en el alta (regla
     * del frontend; el backend lo acepta opcional). Nunca `0`: el backend lo
     * salta en la validación y revienta al guardarlo.
     */
    almacen: number;
    proveedor: number;
    moneda: number;
    fecha_vencimiento: string | null;
    referencia: string;
    observaciones: string;
    tipo_compra: TipoCompra;
    pedidos: number[];
    /**
     * Pesos por unidad de `moneda` (#809), como decimal en texto. Solo fuera de
     * MXN, donde el backend lo exige (400 sin él); en MXN no viaja.
     */
    tipo_cambio?: string;
  };
}

/**
 * A single line item in the order detail. Lleva `producto` o
 * `producto_variante`, nunca los dos: con la variante (renglón de producto
 * terminado capturado por SKU) el backend deduce el producto, y mandar ambos
 * solo abre la puerta a un 400 por no coincidir.
 */
export type PurchaseOrderDetalleItem = {
  cantidad: number;
  precio: string;
  descripcion: string;
} & (
  | { producto: number; producto_variante?: never }
  | { producto_variante: number; producto?: never }
);

/**
 * Detalles payload — sent in Step 2. NUNCA lleva campos de encabezado: el
 * backend, por esta ruta (`orden_compra_id`), borra el folio y no valida el
 * bloqueo de `tipo_compra`.
 */
export interface PurchaseOrderDetalles {
  orden_compra_id: number;
  detalle: PurchaseOrderDetalleItem[];
}

/** Union type for the POST request body (accepts either encabezados or detalles). */
export type PurchaseOrderOnboardingPayload =
  | PurchaseOrderEncabezados
  | PurchaseOrderDetalles;

// ─── Response interfaces ─────────────────────────────────────────────────

/**
 * Response returned by the POST /compras/ordenes/onboarding/ endpoint. El
 * backend responde con la MISMA función que el PUT: la cabecera completa del
 * serializer de órdenes (la del listado) y los renglones como modelo plano.
 */
export type PurchaseOrderOnboardingResponse = UpdatePurchaseOrderResponse;
