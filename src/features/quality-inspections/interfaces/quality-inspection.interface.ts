import type { ReceiptTipoOrigen } from "@/src/features/receipts/interfaces/receipt.interface";

// ── Onboarding de Calidad ─────────────────────────────────────────────────────
// Forma de GET /compras/calidad-inspecciones/onboarding/ tal como la arma
// `CalidadInspeccionViewSet.handle_get_onboarding` (nucleo-erp,
// compras/api/views.py). No es un serializer: es un dict construido a mano, así
// que no aparece como componente en el OpenAPI.
//
// El backend devuelve como MÁXIMO 50 recepciones pendientes (`[:50]`), las más
// recientes primero (`-fecha_recepcion`), y 200 inspectores.

/** Renglón de una recepción pendiente. `id` es el PK de `RecepcionDetalle`. */
export interface QualityPendingReceptionLine {
  id: number;
  producto_id: number;
  producto_nombre: string;
  /** Decimal en string con 4 posiciones ("1000.0000"). */
  cantidad_recibida: string;
}

export interface QualityPendingReception {
  id: number;
  folio: string;
  tipo_origen: "OC" | "OP";
  /** `null` en recepciones de OP (no tienen proveedor). */
  proveedor_nombre: string | null;
  almacen_id: number;
  almacen_nombre: string;
  fecha_recepcion: string;
  detalle: QualityPendingReceptionLine[];
  /**
   * Folio de la SM, OC u OP contra la que se recibió (nucleo-erp #1272); `null`
   * si el documento no tiene folio.
   */
  origen_folio: string | null;
  /** Pedido maestro principal; `null` si el origen no está ligado a un pedido. */
  pedido_id?: number | null;
  pedido_folio?: string | null;
  /** Todos los pedidos, el principal primero (una OC consolidada trae varios). */
  pedidos?: QualityPedidoRef[];
}

export interface QualityPedidoRef {
  id: number;
  folio: string | null;
}

/**
 * `hr.Empleado` activo de la empresa. `Usuario` y `Empleado` no están ligados
 * en el backend, así que el inspector se elige a mano: NO es el usuario en
 * sesión.
 */
export interface QualityInspector {
  id: number;
  numero_empleado: string | null;
  nombre: string;
  apellido_paterno: string | null;
}

export interface QualityInspectionOnboardingData {
  empresa_id: number | null;
  recepciones_pendientes: QualityPendingReception[];
  inspectores: QualityInspector[];
}

// ── Alta de la inspección ─────────────────────────────────────────────────────

/**
 * `CalidadInspeccionDetalle.RESULTADO_CHOICES`. `"concesion lazzar"` lleva un
 * ESPACIO (no guion bajo): es el valor real que acepta el backend.
 */
export type QualityResultado =
  | "liberado"
  | "cuarentena"
  | "concesion_cc"
  | "concesion lazzar"
  | "rechazo";

export interface CreateQualityInspectionLine {
  recepcion_detalle: number;
  /** Decimal de 2 posiciones ("900.00"). */
  cantidad_aprobada: string;
  cantidad_rechazada: string;
  resultado: QualityResultado;
  motivo_rechazo: string | null;
}

/**
 * Cuerpo de POST /compras/calidad-inspecciones/onboarding/. Debe incluir TODOS
 * los renglones de la recepción en un solo envío. `fecha` se omite a propósito:
 * el backend toma la fecha del día.
 */
export interface CreateQualityInspectionPayload {
  recepcion: number;
  inspector: number;
  observaciones?: string;
  /**
   * Casilla «Auditoría externa» (EC-1122, nucleo-erp#1908): se acepta toda la
   * mercancía. Solo va cuando está marcada; `detalle` se manda igual, con cada
   * renglón `liberado` y sin cantidad rechazada (si no, 400 en `detalle`).
   */
  auditoria_externa?: true;
  detalle: CreateQualityInspectionLine[];
}

/** `CalidadInspeccion.estado`: el resultado de la inspección, no el de sus renglones. */
export type QualityEstado = "pendiente" | "aprobada" | "rechazada" | "aprobada_condicion" | "anulada";

export interface QualityInspectionDetalle {
  id: number;
  recepcion_detalle: number;
  producto_nombre: string;
  cantidad_inspeccionada: string;
  cantidad_aprobada: string;
  cantidad_rechazada: string;
  resultado: QualityResultado;
  motivo_rechazo: string | null;
}

export interface QualityInspection {
  id: number;
  recepcion: number;
  recepcion_folio: string;
  // Datos de su recepción (EC-990). `origen_folio` es el de la SM en una OP
  // recibida con SM (su `tipo_origen` sigue siendo "OP").
  tipo_origen: ReceiptTipoOrigen;
  origen_folio: string | null;
  /** `null` si la recepción no tiene proveedor. */
  proveedor_nombre: string | null;
  almacen_nombre: string;
  /** Estatus ACTUAL de la recepción: 5 (Cerrada) mientras la inspección siga vigente. */
  recepcion_estatus: number;
  /** Id de la OC; `null` si la recepción no viene de una. */
  orden_compra: number | null;
  inspector: number;
  inspector_nombre: string | null;
  fecha: string;
  /**
   * `anulada` (EC-947): un admin revirtió la inspección
   * (`calidad-inspecciones/{id}/revertir/`); lo que liberó salió del almacén y
   * la recepción volvió a En calidad.
   */
  estado: QualityEstado;
  estado_label: string;
  observaciones: string | null;
  detalles: QualityInspectionDetalle[];
  /**
   * Datos de la reversa (nucleo-erp#1353), solo lectura. `""`/`null` en una
   * inspección no anulada; opcionales por si un backend anterior no los manda.
   * `anulada_por` es solo el id del usuario (sin nombre): no se muestra.
   */
  motivo_anulacion?: string;
  fecha_anulacion?: string | null;
  anulada_por?: number | null;
  pedido_id?: number | null;
  pedido_folio?: string | null;
  pedidos?: QualityPedidoRef[];
  /**
   * Algo rechazado o en cuarentena aún sin devolver al proveedor (nucleo-erp#1413,
   * la regla de `devoluciones-proveedor/pendientes/`); una anulada, `false`. En
   * listado y detalle; opcional por si un backend anterior no lo manda.
   */
  tiene_devolucion_pendiente?: boolean;
  /**
   * Se registró con la casilla «Auditoría externa» (nucleo-erp#1908): se aceptó
   * toda la mercancía como `liberado`. Listado, detalle, alta y `revertir/`;
   * opcional por si un backend anterior no lo manda. El backend no lo filtra.
   */
  auditoria_externa?: boolean;
}

/** `GET calidad-inspecciones/filtros/` (EC-1018): solo los valores presentes. */
export interface QualityInspectionsFiltros {
  /** Todos los pedidos ligados, no solo el principal. */
  pedidos: QualityPedidoRef[];
  tipos_origen: ReceiptTipoOrigen[];
  proveedores: { id: number; nombre: string | null }[];
  estados: QualityEstado[];
  /** También los dados de baja que tienen inspecciones. */
  inspectores: { id: number; nombre: string; numero_empleado: string | null }[];
}

/** `GET calidad-inspecciones/resumen/` (EC-1018). */
export interface QualityInspectionsResumen {
  generado_en: string;
  inspeccionadas: number;
}

/**
 * Respuesta 200 del POST. `movimiento_id` es el id de un `AuditoriaEvento` (no
 * de un movimiento de inventario). Ambos ids son `null` cuando nada se aprobó.
 */
export interface CreateQualityInspectionResponse {
  calidad_inspeccion: QualityInspection;
  movimiento_id: number | null;
  movimiento_inventario_id: number | null;
}

/**
 * Respuesta 200 de `POST calidad-inspecciones/{id}/revertir/` (EC-947): la
 * inspección ya anulada, el estatus al que volvió la recepción (4, En calidad)
 * y el de su OC (`null` si la recepción es de una OP). `movimiento_id` es el
 * `AuditoriaEvento` de la SALIDA y `movimiento_inventario_id` la SALIDA misma;
 * ambos `null` si la inspección no había metido nada al almacén.
 */
export interface RevertQualityInspectionResponse {
  calidad_inspeccion: QualityInspection;
  recepcion_estatus: number;
  orden_compra_estatus: number | null;
  movimiento_id: number | null;
  movimiento_inventario_id: number | null;
}
