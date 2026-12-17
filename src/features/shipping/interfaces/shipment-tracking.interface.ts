/**
 * Rastreo de un despacho en la paquetería (`GET /wms/despachos/{id}/rastreo/`,
 * nucleo-erp EC-1120; contrato en `DOCS/integraciones/dhl.md`). Solo DHL.
 * Solo informativo: no marca el envío como entregado.
 */

/** `RastreoGuia.Estatus`. La etiqueta es `estatus_display`, no se traduce aquí. */
export type ShipmentTrackingEstatus =
  | "PREPARACION"
  | "EN_TRANSITO"
  | "ENTREGADO"
  | "INCIDENCIA"
  | "DESCONOCIDO"
  | "NO_ENCONTRADA"
  | "SIN_CONSULTAR";

export interface ShipmentTrackingEvento {
  /**
   * ISO 8601 tal como lo da la paquetería: puede venir SIN zona horaria (es la
   * hora local del evento), así que no se convierte a la zona del navegador.
   */
  fecha: string;
  estatus: ShipmentTrackingEstatus;
  /** Código crudo de la paquetería; no se muestra. */
  codigo: string;
  descripcion: string;
  ubicacion: string;
}

export interface ShipmentTrackingUltimoEvento {
  /** Con zona horaria, o `null` si la paquetería no la dio. */
  fecha: string | null;
  estatus: ShipmentTrackingEstatus;
  codigo: string;
  descripcion: string;
  ubicacion: string;
}

export interface ShipmentTrackingCaja {
  caja: number;
  caja_numero: number;
}

export interface ShipmentTrackingGuia {
  guia: string;
  /** Primera caja de la guía; `null` en la guía general del despacho. */
  caja: number | null;
  caja_numero: number | null;
  /** Todas las cajas que comparten la guía; `[]` en la guía general. */
  cajas: ShipmentTrackingCaja[];
  paqueteria: string;
  estatus: ShipmentTrackingEstatus;
  estatus_display: string;
  codigo_paqueteria: string;
  /** `""` sin dato (y en una entrega con más de 30 días: historial borrado). */
  descripcion: string;
  ultimo_evento: ShipmentTrackingUltimoEvento | null;
  /** Del más nuevo al más viejo, como los manda la paquetería. */
  eventos: ShipmentTrackingEvento[];
  /** Con zona horaria; `null` si nunca se consultó con éxito. */
  consultado_en: string | null;
  /** El rastreo guardado ya pasó su vigencia o nunca se consultó. */
  vencido: boolean;
  /** Aviso del backend para esta guía, en español; se muestra tal cual. */
  mensaje: string | null;
}

export interface ShipmentTracking {
  despacho: number;
  paqueteria: string;
  /** Leyenda que los términos de la paquetería exigen mostrar junto a sus datos. */
  atribucion: string;
  /** Por qué algo no se actualizó (intervalo, tope diario, pausa…); `null` si nada. */
  mensaje: string | null;
  guias: ShipmentTrackingGuia[];
}
