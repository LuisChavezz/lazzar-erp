import type { DocumentCancellationFields } from "@/src/features/document-cancellation/interfaces/document-cancellation.interface";

/**
 * Contrato de `/finanzas/notas-credito/` (`NotaCreditoSerializer`,
 * `fields = "__all__"` más `cliente_nombre` y `factura_folio` de solo lectura, y
 * las líneas anidadas `nota_credito_detalles`). Nombres de llaves EN ESPAÑOL tal
 * cual los devuelve el backend — no traducir.
 *
 * Hay tres formas, y cada una suma campos a la anterior:
 * - alta, emisión, cancelación, timbrado y conciliación: la base;
 * - retrieve: `moneda`, `moneda_nombre`, `tipo_cambio` y `factura_uuid`
 *   (EC-904), más `producto_nombre` y `talla_nombre` en las líneas;
 * - listado (`NotaCreditoListRow`): `vendedor` y `vendedor_nombre` (EC-1016).
 *
 * Por eso una fila del listado NUNCA se reemplaza con la respuesta de otra
 * operación: perdería esos campos.
 *
 * Como en el resto de finanzas: respuesta en ARREGLO PLANO (sin envoltorio de
 * paginación), decimales como STRING ("1160.00") y fechas como "YYYY-MM-DD".
 *
 * `nota_credito_detalles` es de escritura SOLO EN EL ALTA
 * (`nested_write_on_create_only = ("nota_credito_detalles",)` en el serializer):
 * un PATCH posterior ignora las líneas por completo.
 *
 * DIFERENCIA CON EL RESTO DE FINANZAS: `NotaCredito` **no tiene campo
 * `empresa`**. No es que el servidor lo resuelva —como en `Pago` o `Banco`, que
 * usan `EmpresaResueltaEnServidorMixin`—: la columna no existe. El aislamiento
 * por empresa se hace por `factura__empresa` en el `get_queryset` y en las
 * validaciones del ViewSet. Por eso este archivo no declara `empresa` ni en
 * lectura ni en escritura.
 */

/**
 * Estatus de la nota, tal cual el enum del backend.
 *
 * A diferencia de `Pago` —cuya UI nunca produce `Borrador`—, aquí los tres son
 * alcanzables desde esta pantalla: el alta ofrece `Borrador` y `Emitida`, y
 * `Cancelada` la produce la acción `/cancelar/` o el backend cuando Facturama
 * rechaza el timbrado al emitir. `Borrador` es además el ÚNICO
 * estatus desde el que la nota se puede editar o eliminar.
 */
export type NotaCreditoEstatus = "Borrador" | "Emitida" | "Cancelada";

/**
 * Renglón de `nota_credito_detalles`: el concepto de la factura que se acredita.
 *
 * Las líneas son DOCUMENTALES. El backend no valida que sumen `total` ni las usa
 * para calcular nada: el efecto sobre la cuenta por cobrar sale exclusivamente
 * de `nota.total` (ver `NotaCreditoService.aplicar_nota_credito`). Lo único que
 * el backend sí exige es que cada `factura_detalle` pertenezca a la factura de
 * la nota.
 */
export interface NotaCreditoDetalle {
  id: number;
  /** FK a la `NotaCredito` padre. Solo lectura en el serializer — nunca se envía. */
  nota_credito: number;
  /** FK a `finanzas.FacturaDetalle`. Debe pertenecer a la factura de la nota. */
  factura_detalle: number;
  /** Decimal en string. */
  cantidad: string;
  /** Decimal en string. */
  precio_unitario: string;
  /** Decimal en string. */
  impuesto: string;
  /** Decimal en string. */
  subtotal: string;
  /** Decimal en string. */
  total: string;
  /**
   * Lo que se acredita, del renglón de la factura (EC-904): el producto o el
   * nombre del servicio extra. SOLO en listado y retrieve (no en las respuestas
   * de alta, emitir o timbrar), por eso opcional. Lo lee el PDF.
   */
  producto_nombre?: string | null;
  /** Talla del renglón de la factura (EC-904); `null` en un servicio extra. Solo listado y retrieve. */
  talla_nombre?: string | null;
}

export interface NotaCredito extends DocumentCancellationFields {
  id: number;
  /** FK a `finanzas.Factura`. Requerido, no nullable. */
  factura: number;
  /** FK a `terceros.Cliente`. Requerido; el backend valida que sea el de la factura. */
  cliente: number;
  /** Calculado (`source="cliente.nombre"`), solo lectura. */
  cliente_nombre: string | null;
  /** Calculado (`source="factura.folio"`), solo lectura. */
  factura_folio: string | null;
  /**
   * Fecha "YYYY-MM-DD". `DateField(auto_now_add=True, null=True, blank=True)`:
   * la fija el backend al crear y es de SOLO LECTURA — nunca se envía. Es
   * nullable en el modelo, así que las filas anteriores a la corrección pueden
   * traerla nula.
   */
  fecha_emision: string | null;
  /**
   * Folio del documento. NO se autogenera: no hay `SerieFolio` detrás ni nada
   * que lo rellene en `perform_create`, así que lo captura el cliente y queda
   * `null` si no se envía.
   */
  folio: string | null;
  motivo: string | null;
  /**
   * Decimal en string. Desde nucleo-erp#1549, `subtotal + impuestos` debe dar
   * `total` (±0.01) al crear, al editar importes o estatus y al timbrar; las
   * notas anteriores pueden no cuadrar (`creditNoteBreakdown`).
   */
  subtotal: string;
  /** Decimal en string. Ver `subtotal`. */
  impuestos: string;
  /**
   * Decimal en string. **Es el único importe con efecto contable**: al emitir,
   * el backend resta exactamente este valor al saldo de la cuenta por cobrar de
   * la factura, sin mirar las líneas.
   */
  total: string;
  estatus: NotaCreditoEstatus;
  observaciones: string | null;
  created_at: string | null;
  updated_at: string | null;
  /**
   * Folio fiscal del CFDI de egreso; `null` mientras no se timbre. Solo lectura
   * en la API: lo escribe la emisión (el backend guarda la nota `Emitida` y
   * después la timbra) o `POST /finanzas/notas-credito/{id}/timbrar/`.
   * Viene en todas las respuestas.
   */
  cfdi_uuid: string | null;
  /** Id del CFDI en Facturama; `null` mientras no se timbre. */
  facturama_id: string | null;
  /** Fecha y hora del timbrado (ISO con zona); `null` mientras no se timbre. */
  cfdi_fecha_timbrado: string | null;
  /**
   * Timbrado SIN CONFIRMAR: Facturama no confirmó el timbrado de la emisión o de
   * `timbrar/` (timeout, red, 5xx o respuesta sin UUID) y pudo generarse un
   * CFDI. Mientras siga en `true`, `timbrar/` lo rechaza; se resuelve con
   * `conciliar-cfdi/` ("Conciliar con Facturama", EC-709).
   */
  cfdi_pendiente: boolean;
  /**
   * Desde cuándo está reservado el timbrado sin confirmar (ISO con zona), o
   * `null`. Solo lectura (nucleo-erp#1885).
   */
  cfdi_pendiente_desde?: string | null;
  /**
   * El CFDI de egreso ya está cancelado ante el SAT (nucleo-erp#1885). Lo
   * escribe `cancelar/` en su propia transacción, antes de cancelar la nota en
   * el ERP. Solo lectura, como los otros tres campos de la cancelación ante el
   * SAT; los mismos nombres que en la factura. Opcionales: una respuesta de un
   * backend anterior no los trae.
   */
  cfdi_cancelado?: boolean;
  /** La cancelación ante el SAT está solicitada y falta que el receptor la acepte. */
  cfdi_cancelacion_solicitada?: boolean;
  /** Motivo SAT ("02" | "03") con que se pidió la cancelación; fija el del reintento. */
  cfdi_cancelacion_motivo?: string | null;
  /**
   * Reserva de una cancelación ante el SAT en vuelo o que terminó sin
   * respuesta de Facturama (ISO con zona), o `null`. Mientras exista, el
   * reintento debe usar el mismo motivo.
   */
  cfdi_cancelacion_en_curso_desde?: string | null;
  /** Líneas anidadas. Puede venir vacío — el backend no exige ninguna. */
  nota_credito_detalles: NotaCreditoDetalle[];
  /**
   * Moneda de la factura (EC-904): la nota no guarda moneda propia. `moneda` es
   * el id y `moneda_nombre` el CÓDIGO ISO (como en la factura). Solo listado y
   * retrieve, por eso opcionales.
   */
  moneda?: number;
  moneda_nombre?: string | null;
  /**
   * Tipo de cambio de la factura (EC-904): `"1.000000"` en MXN, `null` si la
   * factura en otra moneda no lo capturó. Solo listado y retrieve.
   */
  tipo_cambio?: string | null;
  /** Folio fiscal (UUID) de la factura relacionada (EC-904); `null` sin timbrar. Solo listado y retrieve. */
  factura_uuid?: string | null;
}

/**
 * Fila de `GET /finanzas/notas-credito/` (`NotaCreditoListSerializer`): lo del
 * retrieve más el vendedor, que SOLO trae el listado (EC-1016).
 */
export interface NotaCreditoListRow extends NotaCredito {
  moneda: number;
  moneda_nombre: string | null;
  tipo_cambio: string | null;
  factura_uuid: string | null;
  /**
   * Id del vendedor de su factura, con la regla de `facturas/`: el de la
   * cotización o, si no hay, el asignado al cliente. Es el valor del filtro
   * `?vendedor=`.
   */
  vendedor: number | null;
  /** Nombre del vendedor o, si no tiene, su correo. */
  vendedor_nombre: string | null;
}

/**
 * Renglón del cuerpo de alta. NO lleva `nota_credito` (solo lectura en el
 * serializer: el padre se resuelve al anidar) ni `id`.
 */
export interface CreateNotaCreditoDetallePayload {
  factura_detalle: number;
  /** Decimal en string, con 2 posiciones. */
  cantidad: string;
  /** Decimal en string, con 2 posiciones. */
  precio_unitario: string;
  /** Decimal en string, con 2 posiciones. */
  impuesto: string;
  /** Decimal en string, con 2 posiciones. */
  subtotal: string;
  /** Decimal en string, con 2 posiciones. */
  total: string;
}

/**
 * Cuerpo de `POST /finanzas/notas-credito/`.
 *
 * Tipo SEPARADO del de lectura a propósito: es la costura entre los valores del
 * formulario y lo que viaja al API (`buildNotaCreditoPayload`), igual que
 * `CreatePagoPayload`/`buildPagoPayload` en pagos.
 *
 * Omite `empresa` (no existe en el modelo), `fecha_emision` (`auto_now_add`, de
 * solo lectura), `created_at`/`updated_at` y los campos calculados.
 *
 * `estatus` es EXPLÍCITO y de dos valores: esta UI ofrece guardar como
 * `Borrador` (sin efecto contable) o emitir directo con `Emitida` (aplica el
 * crédito a la CxC en el mismo POST). `Cancelada` no se crea nunca desde el
 * alta: es el resultado de la acción `/cancelar/`.
 */
export interface CreateNotaCreditoPayload {
  factura: number;
  cliente: number;
  folio: string | null;
  motivo: string | null;
  subtotal: string;
  impuestos: string;
  total: string;
  estatus: Exclude<NotaCreditoEstatus, "Cancelada">;
  observaciones: string | null;
  nota_credito_detalles: CreateNotaCreditoDetallePayload[];
}

/**
 * Cuerpo del PATCH de emisión: `PATCH /finanzas/notas-credito/{id}/` con solo
 * `estatus`.
 *
 * Es la segunda mitad del flujo de dos pasos. `perform_update` aplica el crédito
 * a la CxC cuando el estatus PASA a `Emitida` desde otro valor, exactamente como
 * lo hace `perform_create` al crear ya emitida.
 *
 * Se manda PATCH y no PUT (`update` parcial) porque el resto de los campos no
 * cambian, y las líneas no se pueden tocar por esta vía en ningún caso
 * (`nested_write_on_create_only`).
 */
export interface EmitirNotaCreditoPayload {
  estatus: Extract<NotaCreditoEstatus, "Emitida">;
}

/**
 * Respuesta de `POST /finanzas/notas-credito/{id}/conciliar-cfdi/` (EC-709):
 * la nota (`NotaCreditoSerializer`, sin los campos que suma el retrieve), ya sin
 * `cfdi_pendiente`. `timbrado`: el CFDI existía y ya trae `cfdi_uuid`;
 * `liberado`: no existía y queda sin UUID. El estatus no cambia.
 *
 * `aviso` (nucleo-erp #937, texto desde #945): `null`, salvo con `timbrado`
 * sobre una nota cancelada, cuyo CFDI de egreso quedó vigente ante el SAT. Es
 * texto para el usuario final, escrito por el backend: se muestra tal cual.
 * Con `liberado` siempre es `null`.
 */
export type NotaCreditoCfdiReconcileResponse =
  | { resultado: "timbrado"; aviso: string | null; nota_credito: NotaCredito }
  | { resultado: "liberado"; aviso: null; nota_credito: NotaCredito };
