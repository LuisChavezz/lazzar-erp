import type { z } from "zod";
import type { quoteItemSchema } from "../schemas/quote-item.schema";
import { Branch } from "../../branches/interfaces/branch.interface";
import { Color } from "../../colors/interfaces/color.interface";
import { Company } from "../../companies/interfaces/company.interface";
import { Currency } from "../../currency/interfaces/currency.interface";
import { Product } from '../../products/interfaces/product.interface';
import { Size } from '../../sizes/interfaces/size.interface';
import type { MatrizCompatibilidad } from "../utils/processCompatibility";


export type QuotePaymentCondition =
  | "100_anticipo"
  | "50_anticipo"
  | "vendedor_autoriza"
  | "pago_antes_embarque"
  | "por_confirmar"
  | "otra_cantidad";

/**
 * Partida del FORMULARIO de cotización.
 *
 * Se deriva del schema, que es la única fuente de verdad: antes vivía aquí una
 * copia escrita a mano que replicaba la forma del schema y podía separarse de
 * él sin que nada lo notara. Hoy es una UNIÓN DISCRIMINADA por `tipo`
 * (catálogo | muestra) — ver `schemas/quote-item.schema.ts`.
 */
export type QuoteItem = z.output<typeof quoteItemSchema>;

export interface Quote {
  id: number;
  estatus: number;
  estatus_label: string;
  /**
   * Ver `TIPO_PEDIDO` en `orders/constants/pedidoStatus`: 1 = pedido de venta,
   * 2 = muestra, 3 = pedido de error. No es opcional — el campo del modelo
   * tiene `default=1` y `CotizacionDashboardItemSerializer` lo lista siempre.
   */
  tipo_pedido: number;
  /**
   * Etiqueta del backend (`get_tipo_pedido_display`), en mayúsculas:
   * "PEDIDO DE VENTA". La tabla NO la pinta — usa el `label` de
   * `getTipoPedidoConfig`, que ya viene con el casing de la app y trae un
   * respaldo para valores fuera de rango. Se tipa por completitud del contrato.
   */
  tipo_pedido_label: string;
  /**
   * PK del cliente; `null` en un borrador guardado sin cliente (visto en vivo
   * en EC-752: el listado trae esos borradores con `cliente` y sus nombres en
   * `null`).
   */
  cliente: number | null;
  /**
   * El CONTACTO del cliente (`cliente.nombre`, "Nombre de contacto" en el alta
   * de clientes), no un nombre comercial; `null` sin cliente. Para mostrar el
   * cliente usa `getQuoteClienteLabel` (`utils/quoteClienteLabel.ts`, EC-810).
   */
  cliente_nombre: string | null;
  /** La empresa (`cliente.razon_social`): puede venir en blanco; `null` sin cliente. */
  cliente_razon_social: string | null;
  oc: string;
  uso_cfdi: string;
  /**
   * C.P. de ENVÍO de la cotización (EC-1081), tal como se capturó: puede venir
   * sucio (espacios, letras) o en `""` en un dato viejo. `null` sin capturar.
   */
  codigo_postal: string | null;
  gran_total: string;
  /**
   * Importe sin IVA. Llega como NÚMERO (`SerializerMethodField` con un
   * `Decimal`), aunque el schema de OpenAPI lo declare `string`; igual que en
   * `OperationsQuote`.
   */
  importe_sin_iva: number;
  /** IVA en importe, texto con 2 decimales (`gran_total - importe_sin_iva`). Solo lectura (EC-571). */
  importe_iva: string;
  piezas: number;
  autorizada_at: string | null;
  cambios_solicitados_at: string | null;
  created_at: string;
  updated_at: string;
  pedido_id: number | null;
  pedido_folio: string | null;
  /** PK de la moneda; `null` en un borrador sin moneda elegida (EC-617). */
  moneda: number | null;
  /**
   * Código ISO de la moneda (`moneda.codigo_iso`), `null` sin moneda. La llave
   * siempre viene en el listado (EC-617).
   */
  moneda_codigo: string | null;
}

export interface QuoteById {
  id: number;
  estatus_label: string;
  detalles: {
    id: number;
    tallas: {
      id: number;
      /**
       * Con variante, su SKU; sin ella, el armado por códigos del producto.
       * `null` en una línea de muestra y en un producto sin `codigo` ni
       * `cod_proscai` (nucleo-erp#1686).
       */
      sku: string | null;
      /**
       * SKU de producción vinculado a la talla de una línea de MUESTRA (lo
       * espeja el pedido al vincular; ver `vincular-sku-muestra`). Opcional:
       * las respuestas anteriores al campo no lo traen.
       */
      sku_muestra?: string | null;
      talla_nombre: string;
      cantidad: number;
      /**
       * Precio propio de la talla (nucleo-erp#1836/#1910). NULLABLE: el modelo
       * lo admite y una talla sin él cuesta lo del renglón (`getQuoteSizePrice`).
       * Una recompra puede traer precios distintos por talla.
       */
      precio_unitario: string | null;
      subtotal_talla: string;
      lleva_bordado: boolean;
      bordado_config: {
        notas: string;
        ubicaciones: {
          codigo: string;
          descripcion_posicion?: string | null;
          ancho_cm: number;
          alto_cm: number;
          color_hilo: string | null;
          imagen: string;
          /**
           * `pantones` y las cinco banderas de técnica SÍ vuelven en la
           * respuesta —`bordado_config` es un JSON que el backend guarda y
           * devuelve verbatim, y el alta los escribe siempre—, pero este tipo
           * no los declaraba, así que quien rehidrata el formulario no tenía
           * de dónde leerlos y los reponía en `false`. Eso borraba las técnicas
           * en cada edición, y desde que `tipos_servicio` se deriva de ellas
           * borraba también el agregado que lee Producción.
           *
           * OPCIONALES: las cotizaciones anteriores a estos campos tienen el
           * JSON sin ellos, y ahí `undefined` es el dato real, no un error.
           */
          pantones?: string | null;
          nuevo_ponchado?: boolean;
          serigrafia?: boolean;
          sublimado?: boolean;
          dtf?: boolean;
          revelado?: boolean;
        }[];
      };
      lleva_reflejante: boolean;
      reflejante_config: {
        opcion: string;
        posicion: string;
        tipo: string;
      }[];
      lleva_corte_manga: boolean;
      corte_manga_config: {
        tipo: string;
      } | null;
      cotizacion_detalle: number;
      talla: number;
      /**
       * Variante de catálogo (SKU) de la talla; `null` en muestras, en tallas
       * sin color o de un producto sin variantes, y en borradores incompletos.
       * Llega por el `fields="__all__"` del serializer de tallas.
       */
      variante: number | null;
    }[];
    precio_unitario: string;
    costo_unitario: string | null;
    subtotal_linea: string;
    cotizacion: number;
    /**
     * `null` en una línea de PRODUCTO DE MUESTRA (producto externo): la partida
     * no apunta al catálogo, el nombre viaja en `producto_nombre_externo`.
     */
    producto: number | null;
    /**
     * OPCIONAL Y NULLABLE a propósito. El serializer lo declara como
     * `CharField(source="producto.nombre", read_only=True)` SIN `default=None`,
     * así que con `producto = null` DRF lanza `SkipField` y la clave ni siquiera
     * aparece en el JSON — no llega como `null`, llega ausente.
     */
    producto_nombre?: string | null;
    /** Nombre libre de la línea de muestra. `null` en líneas de catálogo. */
    producto_nombre_externo?: string | null;
    /**
     * Categoría de producto de una línea de MUESTRA (FK nullable). `null` en
     * líneas de catálogo y en muestras anteriores al campo. OPCIONALES porque
     * una respuesta en caché anterior al campo no las trae; el serializer
     * declara el nombre con `default=None`, así que sí llega como `null`.
     */
    categoria_producto?: number | null;
    categoria_producto_nombre?: string | null;
    color: number | null;
    color_nombre: string | null;
    color_codigo_hex: string | null;
  }[];
  /**
   * El CONTACTO del cliente (`cliente.nombre`, "Nombre de contacto" en el alta
   * de clientes), no un nombre comercial; `null` sin cliente. Para mostrar el
   * cliente usa `getQuoteClienteLabel` (`utils/quoteClienteLabel.ts`, EC-810).
   */
  cliente_nombre: string | null;
  /** La empresa (`cliente.razon_social`): puede venir en blanco; `null` sin cliente. */
  cliente_razon_social: string | null;
  estatus: number;
  /**
   * Campo del modelo `Cotizacion` expuesto por el serializer (`fields="__all__"`).
   * Ver `TIPO_PEDIDO` en `orders/constants/pedidoStatus`: 1 = pedido de venta,
   * 2 = muestra. Opcional porque una respuesta anterior al campo no lo trae.
   */
  tipo_pedido?: number;
  /**
   * `true` si la cotización nació de "Recompra" (`POST
   * /ventas/pedidos/{id}/recomprar/`). La edición la conserva solo porque su
   * payload NUNCA manda este campo: no agregarlo a `QuoteCreate`.
   */
  recompra: boolean;
  /**
   * ÚLTIMO motivo de rechazo (solo lectura; lo escribe `rechazar/`). El backend
   * NUNCA lo limpia en transiciones posteriores, así que puede seguir presente
   * en estatus 1, 2 o 3: solo describe el estado actual cuando `estatus === 4`.
   * El listado (`GET /ventas/cotizaciones/`) NO lo trae — no está en `Quote`.
   */
  motivo_rechazo: string | null;
  autorizada_at: string | null;
  cambios_solicitados_at: string | null;
  /**
   * Foto JSON de la cotización al autorizarla (un objeto, no texto). El front
   * no la lee: se tipa opaca y opcional para que un cambio de forma en el
   * backend (o su retiro de la respuesta) no se propague a ningún consumidor.
   */
  aprobado_snapshot?: unknown;
  created_at: string;
  updated_at: string;
  persona_pagos: string;
  correo_facturas: string;
  telefono_pagos: string;
  oc: string;
  forma_pago: string;
  metodo_pago: string;
  uso_cfdi: string;
  anticipo_total: boolean;
  anticipo_parcial: boolean;
  vendedor_autoriza: boolean;
  pago_antes_embarque: boolean;
  por_confirmar: boolean;
  otra_cantidad: boolean;
  monto: string;
  embarque_parcial: boolean;
  comentarios_parcialidad: string;
  destinatario: string | null;
  empresa_envio: string | null;
  telefono_envio: string | null;
  celular_envio: string | null;
  direccion_envio: string | null;
  colonia_envio: string | null;
  codigo_postal: string | null;
  ciudad_envio: string | null;
  estado_envio: string | null;
  referencias: string | null;
  envio: string;
  programa_bordados: string;
  bordado_pantalones_extras: string;
  bordado_logotipo: boolean;
  serigrafia: string;
  reflejante: string;
  observaciones: string;
  flete: string;
  seguros: string;
  anticipo: string;
  subtotal: string;
  descuento_global: string;
  ieps: string;
  iva: number;
  gran_total: string;
  /**
   * IVA en importe, texto con 2 decimales (`gran_total - importe_sin_iva`).
   * Solo lectura (EC-571). El detalle de cotización siempre lo envía (el
   * filtro contable del backend solo aplica a pedidos); es opcional solo por
   * robustez ante una respuesta que no lo traiga.
   */
  importe_iva?: string;
  /**
   * Base antes de IVA: `subtotal − descuento_global + servicios extra + flete +
   * seguros`, desglosada por el servidor desde `gran_total` (EC-1084). Llega
   * como NÚMERO, igual que en el listado (`Quote.importe_sin_iva`). Opcional por
   * la misma razón que `importe_iva`.
   */
  importe_sin_iva?: number;
  empresa: number;
  vendedor: number;
  /** Nullable en el backend (`Cotizacion.sucursal`, `null=True`). */
  sucursal: number | null;
  /** PK del cliente; `null` en un borrador guardado sin cliente (EC-810). */
  cliente: number | null;
  oportunidad: number | null;
  moneda: number;
  servicios_extras: {
    id: number;
    nombre: string;
    monto: string;
    cantidad: number;
    cotizacion: number;
    visible_en_factura: boolean;
    created_at: string;
    updated_at: string;
  }[];
}

type WithOptional<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;

type QuoteByIdDetalle = QuoteById["detalles"][number];
type QuoteByIdTalla = QuoteByIdDetalle["tallas"][number];
type QuoteByIdServicioExtra = QuoteById["servicios_extras"][number];

/**
 * Claves que `GET /ventas/pedidos/{id}/cotizacion/` QUITA de la respuesta
 * (no las pone en `null` ni en `0`) a quien no tiene visibilidad contable
 * (`filtrar_campos_contabilidad_pedido` del backend). Solo las que `QuoteById`
 * declara.
 */
type QuoteMaskedRootKey =
  | "anticipo_total" | "anticipo_parcial" | "pago_antes_embarque"
  | "por_confirmar" | "otra_cantidad" | "monto"
  | "envio" | "programa_bordados" | "bordado_pantalones_extras"
  | "serigrafia" | "reflejante" | "flete" | "seguros" | "anticipo"
  | "subtotal" | "descuento_global" | "ieps" | "iva" | "gran_total"
  | "forma_pago" | "metodo_pago" | "uso_cfdi" | "importe_iva" | "importe_sin_iva";
type QuoteMaskedDetalleKey = "precio_unitario" | "costo_unitario" | "subtotal_linea";
type QuoteMaskedTallaKey = "precio_unitario" | "subtotal_talla";

/**
 * Cotización tal como la PINTA el detalle de solo lectura (`QuoteDetails`):
 * `QuoteById` con las claves enmascarables opcionales. `QuoteById` es
 * asignable a este tipo, así que las pantallas que leen `/cotizaciones/{id}/`
 * no cambian; solo la lectura desde el pedido 360° puede llegar sin ellas.
 * `QuoteById` sigue estricto para la edición, el PDF y el correo, que nunca
 * leen la respuesta enmascarada.
 */
export type QuoteDetailView = WithOptional<
  Omit<QuoteById, "detalles" | "servicios_extras">,
  QuoteMaskedRootKey
> & {
  detalles: QuoteDetailViewDetalle[];
  servicios_extras: WithOptional<QuoteByIdServicioExtra, "monto">[];
};

export type QuoteDetailViewTalla = WithOptional<QuoteByIdTalla, QuoteMaskedTallaKey>;

export type QuoteDetailViewDetalle = WithOptional<
  Omit<QuoteByIdDetalle, "tallas">,
  QuoteMaskedDetalleKey
> & { tallas: QuoteDetailViewTalla[] };

/**
 * Respuesta de `POST /ventas/cotizaciones/{id}/enviar-revision/`. `cotizacion`
 * llega completa; solo se tipa lo que se usa.
 */
export interface QuoteSubmitForReviewResponse {
  ok: true;
  /** Etiqueta del nuevo estatus ("EN REVISION"), no su número. */
  estatus: string;
  cotizacion: Pick<QuoteById, "id" | "estatus" | "motivo_rechazo" | "updated_at">;
}

/** Tipo de entrada del historial de comentarios de una cotización. */
export type QuoteComentarioTipo = "RECHAZO" | "REENVIO";

/**
 * Entrada de `GET /ventas/cotizaciones/{id}/comentarios/` (orden cronológico).
 * `RECHAZO` lo crea `rechazar/`; `REENVIO`, `enviar-revision/` con comentario
 * desde estatus 4.
 */
export interface QuoteComentario {
  id: number;
  tipo: QuoteComentarioTipo;
  comentario: string;
  autor: number;
  autor_nombre: string | null;
  created_at: string;
}

export interface QuoteCreate {
  pedido: {
    empresa: Company["id"];
    sucursal: Branch["id"];
    cliente: number | null;
    moneda: Currency["id"];
    persona_pagos: string;
    correo_facturas: string;
    telefono_pagos: string;
    forma_pago: string;
    metodo_pago: string;
    uso_cfdi: string;
    tipo_pedido: number;
    estatus: number;
    oc: string;
    anticipo_total: boolean;
    anticipo_parcial: boolean;
    vendedor_autoriza: boolean;
    pago_antes_embarque: boolean;
    por_confirmar: boolean;
    otra_cantidad: boolean;
    monto: string;
    cliente_razon_social: string;
    cliente_nombre: string;
    cliente_rfc: string;
    cliente_regimen_fiscal: number;
    cliente_direccion_fiscal: string;
    cliente_colonia: string;
    cliente_codigo_postal: string;
    cliente_ciudad: string;
    cliente_estado: string;
    destinatario: string;
    empresa_envio: string;
    telefono_envio: string;
    celular_envio: string;
    direccion_envio: string;
    colonia_envio: string;
    codigo_postal: string;
    ciudad_envio: string;
    estado_envio: string;
    referencias: string;
    embarque_parcial: boolean;
    comentarios_parcialidad: string;
    observaciones: string;
    envio: string;
    programa_bordados: string;
    bordado_pantalones_extras: string;
    serigrafia: string;
    reflejante: string;
    bordado_logotipo: boolean;
    flete: string;
    seguros: string;
    anticipo: string;
    subtotal: string;
    descuento_global: string;
    ieps: string;
    iva: number;
    gran_total: string;
    activo: boolean;
    cotizacion: { id: number }
  },
  /**
   * Partidas de la cotización. Una partida de catálogo (`QuoteDetail`) apunta al
   * catálogo con `producto`; una de muestra (`QuoteMuestraDetail`) lleva
   * `producto: null` y el nombre libre en `producto_nombre_externo`. Es la
   * PRESENCIA de `producto_nombre_externo` lo que distingue una de otra.
   *
   * El arreglo es MIXTO: una misma cotización puede llevar partidas de los dos
   * tipos. `useQuoteForm` lo arma ramificando por el discriminante `tipo` del
   * formulario, que no se copia al payload.
   */
  detalle: (QuoteDetail | QuoteMuestraDetail)[],
  servicios_extras: QuoteExtraService[];
}

/**
 * Partida de PRODUCTO DE MUESTRA (producto externo): una solicitud de alta de
 * producto, no una venta de catálogo. El nombre viaja como texto libre en
 * `producto_nombre_externo` y `producto` va en `null`.
 *
 * `tallas` es obligatorio, no opcional: el backend lo recorre sin comprobar su
 * ausencia. Una muestra sin tallas capturadas mandaría `[]`.
 *
 * Lo construye el armador de `detalle` de `useQuoteForm`, en la rama
 * `item.tipo === "muestra"`.
 */
export interface QuoteMuestraDetail {
  producto: null;
  producto_nombre_externo: string;
  /**
   * Id de `CategoriaProducto`. Se OMITE cuando la muestra no tiene categoría
   * (muestras anteriores al campo): el backend lo trata igual que `null`. Hay
   * que reenviarlo en cada edición — el guardado borra y recrea el detalle, así
   * que una muestra reenviada sin él queda con la categoría en NULL.
   */
  categoria_producto?: number;
  precio_unitario: string;
  /**
   * MISMA forma que las tallas de catálogo: una muestra sí lleva tallas (del
   * catálogo global de tallas activas) y sus servicios. Lo único que no tiene
   * es `color_id`.
   */
  tallas: QuoteDetail["tallas"];
}

interface QuoteDetail {
  producto: Product["id"];
  precio_unitario: string;
  color_id: Color["id"] | null;
  tallas: {
    talla: Size["id"];
    cantidad: number;
    /**
     * Precio propio de la talla. OPCIONAL y nunca `null` (el backend responde
     * 400 a un `null`). El alta no lo manda; la edición lo manda SIEMPRE, con
     * el precio efectivo de la talla (`resolveQuoteFormLinePricing`, EC-1128),
     * para que el servidor no lo deduzca por su llave.
     */
    precio_unitario?: string;
    lleva_bordado: boolean;
    bordado_config: {
      ubicaciones: {
        codigo: string;
        descripcion_posicion?: string | null;
        ancho_cm: number;
        alto_cm: number;
        color_hilo: string | null;
        pantones: string | null;
        imagen: string;
        nuevo_ponchado: boolean;
        serigrafia: boolean;
        sublimado: boolean;
        dtf: boolean;
        revelado: boolean;
      }[];
      notas: string;
      /**
       * Vista AGREGADA de las banderas de arriba, en claves del enum
       * `TipoServicioBordado` de Ventas: la unión de las técnicas activas en
       * todas las ubicaciones del renglón. La calcula `deriveTiposServicio` al
       * serializar —el formulario sigue capturando casillas por ubicación— y es
       * lo que lee Producción, que necesita el dato por talla y no por
       * ubicación.
       *
       * Nunca ausente: un renglón sin bordado, o con bordado pero sin ninguna
       * casilla marcada, viaja con `[]`.
       */
      tipos_servicio: string[];
    };
    lleva_reflejante: boolean;
    reflejante_config: {
      opcion: string;
      posicion: string;
      tipo: string;
    }[];
    lleva_corte_manga: boolean;
    corte_manga_config: {
      tipo: string;
    } | null;
  }[];
}

export interface QuoteExtraService {
  nombre: string;
  monto: string;
  cantidad: number;
}

/**
 * Respuesta CRUDA de `GET /ventas/cotizaciones/onboarding/`. Solo la leen los
 * servicios: desde EC-1045 se pide en tres formas (ver `services/actions.ts`) y
 * cada una tiene su tipo (`QuoteOnboardingContext`, `QuoteOnboardingProductsPage`).
 * `busqueda.productos` NUNCA es el catálogo: es lo que pidió esa llamada.
 */
export interface QuoteOnboardingData {
  vendedor: {
    id: number;
    username: string;
    email: string;
    empresa_id: Company["id"];
  },
  catalogos: {
    formas_pago: {
      value: string;
      label: string;
    }[],
    metodos_pago: {
      value: string;
      label: string;
    }[],
    usos_cfdi: {
      value: string;
      label: string;
    }[],
    regimenes_fiscales: {
      value: string;
      label: string;
    }[],
    tipos_pedido: {
      value: number;
      label: string;
    }[],
    /**
     * OPCIONAL porque el endpoint de onboarding NO la devuelve hoy: el objeto
     * `catalogos` nunca trajo `tallas`. Se declaraba obligatoria, y esa mentira
     * es la que dejó pasar durante meses un `catalogos.tallas ?? []` que en
     * tiempo de ejecución siempre valía `[]` sin una sola queja del compilador.
     *
     * El catálogo global de tallas activas se pide con `useSizes()`
     * (`GET /catalogo/talla/`) — ver `useQuoteForm`. NO leas esta clave.
     */
    tallas?: Size[]
    /**
     * Matriz prenda/proceso (EC-575): qué procesos y ubicaciones admite cada
     * categoría de producto. Ver `utils/processCompatibility`.
     */
    matriz_compatibilidad: MatrizCompatibilidad;
  },
  busqueda: {
    clientes: {
      id: number;
      razon_social: string;
      nombre: string;
      rfc: string;
      correo: string;
      telefono: string;
      direccion_fiscal: string;
      colonia: string;
      codigo_postal: string;
      ciudad: string;
      estado: string;
      sat_regimen_fiscal_id: number;
      sat_regimen_fiscal__codigo: string;
      sat_regimen_fiscal__descripcion: string;
    }[];
    productos: QuoteOnboardingProduct[];
    /**
     * `true` si el tope (`producto_limit`) dejó productos fuera (EC-1044).
     * Llega en toda respuesta, también con `solo=productos`.
     */
    productos_truncado: boolean;
  }
}

/**
 * Producto del onboarding (EC-1044): trae `codigo`, `cod_proscai`, `activo`,
 * `categoria_producto` y SOLO sus variantes activas. Pedido por id
 * (`producto_ids`) puede llegar inactivo (`activo: false`) o sin variantes
 * activas (`variantes: []`); por búsqueda, siempre activo y con variantes.
 */
export type QuoteOnboardingProduct = Partial<Product> & {
  variantes: QuoteOnboardingDataVariantProduct[];
};

/**
 * El onboarding SIN productos: vendedor, catálogos, clientes y matriz. Se pide
 * con `solo=contexto` (`getQuoteOnboardingContext`): el backend responde
 * `busqueda.productos: []` sin consultar el catálogo, y el tipo omite esas
 * llaves para que nadie las lea.
 */
export type QuoteOnboardingContext = Omit<QuoteOnboardingData, "busqueda"> & {
  busqueda: Omit<QuoteOnboardingData["busqueda"], "productos" | "productos_truncado">;
};

/** Productos de una llamada con `solo=productos` (por ids o por búsqueda). */
export interface QuoteOnboardingProductsPage {
  productos: QuoteOnboardingProduct[];
  productos_truncado: boolean;
}

export interface QuoteOnboardingDataVariantProduct {
  sku: string;
  color: Color;
  talla: Size;
}