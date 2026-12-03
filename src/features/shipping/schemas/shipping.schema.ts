import { z } from "zod";

/**
 * Esquemas de la captura de despacho.
 *
 * El endpoint es el más pequeño de toda la cadena WMS: del encabezado solo
 * hay una guía opcional (ni cajas, ni peso, ni fechas, ni observaciones) y no
 * hay cantidad por línea. Lo que el usuario decide es UN packing, CUÁLES de
 * sus líneas se despachan y la guía — de ahí que este archivo sea tan corto
 * comparado con `packing.schema.ts`.
 */

/** Id de packing válido para el query param y para el body. `0` = sin elegir. */
export const ShipmentPackingSchema = z.object({
  packing: z.number().int().min(1, "Selecciona un embarque"),
});
export type ShipmentPackingValues = z.infer<typeof ShipmentPackingSchema>;

/**
 * Una línea del body. `packing_detalle` es el único campo aceptado; el
 * backend lo valida con `min_value=1`, así que se replica aquí para no
 * depender de su rechazo tardío.
 */
export const CreateShipmentDetalleLineSchema = z.object({
  packing_detalle: z.number().int().min(1, "Línea de embarque inválida"),
});

/** `Despacho.guia` es `CharField(max_length=100, blank=True, default="")`. */
export const SHIPMENT_GUIA_MAX_LENGTH = 100;

/**
 * Cómo sale el envío. Por paquetería exige paquetería + guía (sin guía no
 * sale: no hay forma de rastrearlo ni de agregarla después). Local exige el
 * chofer de la empresa que lo lleva.
 */
export type ShipmentTipoEnvio = "PAQUETERIA" | "LOCAL";

export const SHIPMENT_PAQUETERIAS = [
  { value: "ESTAFETA", label: "Estafeta" },
  { value: "FEDEX", label: "FedEx" },
  { value: "DHL", label: "DHL" },
  { value: "PAQUETEXPRESS", label: "Paquetexpress" },
  { value: "UPS", label: "UPS" },
  { value: "99MINUTOS", label: "99 Minutos" },
  { value: "OTRA", label: "Otra" },
] as const;
export type ShipmentPaqueteria = (typeof SHIPMENT_PAQUETERIAS)[number]["value"];

/** Las que se ofrecen al registrar un envío; el resto va por "Otra" con su nombre. */
export const SHIPMENT_PAQUETERIAS_EN_FORMULARIO: readonly ShipmentPaqueteria[] = [
  "FEDEX",
  "DHL",
  "PAQUETEXPRESS",
  "OTRA",
];
export const SHIPMENT_PAQUETERIA_OTRA_MAX_LENGTH = 60;


/**
 * Body completo de `POST /wms/despachos/`.
 *
 * `guia` es opcional: un despacho sin guía se manda sin la clave (el backend
 * guarda `""`). El formulario solo la incluye cuando trae texto.
 *
 * Dos garantías que este schema aporta y que no son decorativas:
 *
 *  1. `min(1)` en `despacho_detalle`: el serializer lo declara con
 *     `allow_empty=True` y el rechazo del arreglo vacío ocurre TARDE, en el
 *     servicio ("Debe enviar al menos una línea para despachar."). Validarlo
 *     aquí evita un viaje al backend por algo que se sabe en el cliente.
 *  2. `z.object` DESCARTA las claves desconocidas al parsear (comportamiento
 *     por defecto de Zod). Al enviar la SALIDA del parseo —y no el objeto
 *     original— queda estructuralmente garantizado que el body solo lleva
 *     `packing`, `despacho_detalle` y `guia`: `envio` no puede colarse ni por
 *     accidente ni por un cambio futuro que lo agregue río arriba.
 */
export const CreateShipmentPayloadSchema = z.object({
  packing: z.number().int().min(1, "Selecciona un embarque"),
  guia: z
    .string()
    .max(SHIPMENT_GUIA_MAX_LENGTH, `La guía no puede tener más de ${SHIPMENT_GUIA_MAX_LENGTH} caracteres`)
    .optional(),
  tipo_envio: z.enum(["PAQUETERIA", "LOCAL"]),
  paqueteria: z.string().max(40).optional(),
  /** Una guía por caja del embarque (nucleo-erp#1613); sustituye a `guia`. */
  guias: z
    .array(
      z.object({
        caja: z.number().int().min(1),
        guia: z.string().min(1).max(SHIPMENT_GUIA_MAX_LENGTH),
      }),
    )
    .optional(),
  /** Nombre de la paquetería cuando es "OTRA". */
  paqueteria_otra: z.string().max(SHIPMENT_PAQUETERIA_OTRA_MAX_LENGTH).optional(),
  chofer: z.number().int().min(1).optional(),
  despacho_detalle: z
    .array(CreateShipmentDetalleLineSchema)
    .min(1, "Marca al menos una línea para enviar"),
});
export type CreateShipmentPayloadValues = z.infer<typeof CreateShipmentPayloadSchema>;
