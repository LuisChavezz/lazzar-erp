import { isAxiosError } from "axios";
import type { StatusBadgeConfigEntry } from "@/src/components/StatusBadge";
import { looksLikeHtml } from "@/src/utils/drfWriteErrors";
import { firstDrfMessage } from "@/src/utils/firstDrfMessage";
import { formatShortCalendarDate, formatShortDateTime } from "@/src/utils/formatDate";
import { MEXICO_TIME_ZONE } from "@/src/utils/mexicoTime";
import { readableTextBody, requestFailureMessage } from "@/src/utils/requestFailureMessage";
import {
  SHIPMENT_TRACKING_STATUS_CONFIG,
  SHIPMENT_TRACKING_STATUS_FALLBACK,
} from "../constants/shipmentTrackingStatus";
import type {
  ShipmentTrackingGuia,
  ShipmentTrackingUltimoEvento,
} from "../interfaces/shipment-tracking.interface";
import type { Shipment } from "../interfaces/shipping.interface";

/**
 * ¿Se pide el rastreo de este envío? Las mismas reglas con que el backend
 * responde `400` (EC-1120: solo paquetería DHL, no cancelado y con guía), para
 * no pedir nunca algo que sabemos que va a rechazar.
 */
export const canTrackShipment = (
  shipment: Pick<Shipment, "tipo_envio" | "paqueteria" | "estado" | "guia" | "guias">,
): boolean =>
  shipment.tipo_envio === "PAQUETERIA" &&
  shipment.paqueteria === "DHL" &&
  shipment.estado !== "CANCELADO" &&
  (Boolean(shipment.guia?.trim()) || (shipment.guias?.some((g) => Boolean(g.guia?.trim())) ?? false));

/**
 * Espera mínima entre dos peticiones de rastreo del mismo envío: el backend
 * separa sus llamadas a DHL 5 s. Es también el `staleTime` de la consulta.
 */
export const TRACKING_REFRESH_COOLDOWN_MS = 6_000;

/**
 * Configuración de la consulta del rastreo. `staleTime` = el enfriamiento:
 * reabrir el diálogo antes de 6 s usa lo cargado y después vuelve a pedirlo.
 * Sin reintento automático: un reintento a ~1 s caería dentro de la separación
 * de 5 s del backend y su 503 taparía el error real de la paquetería; se
 * reintenta con "Reintentar"/"Actualizar", que respetan el enfriamiento.
 */
export const SHIPMENT_TRACKING_QUERY_OPTIONS = {
  staleTime: TRACKING_REFRESH_COOLDOWN_MS,
  retry: false,
} as const;

const readable = (text: string | undefined): string | undefined =>
  text?.trim() && !looksLikeHtml(text) ? text : undefined;

export const TRACKING_LOAD_FALLBACK = "No se pudo consultar el rastreo. Intenta de nuevo.";

/**
 * Mensaje de una carga fallida del rastreo. Los errores del endpoint traen el
 * texto en `detail` (y en `message` los de la paquetería); su `error` es un
 * CÓDIGO (`RASTREO_LIMITE`), por eso no sirven `extractErrorMessage` ni
 * `detailLoadErrorMessage`, que leen `error`. Sin respuesta legible (red,
 * timeout, HTML) se usa `requestFailureMessage`.
 */
export const shipmentTrackingErrorMessage = (error: unknown): string => {
  const unreadable = requestFailureMessage(error);
  if (unreadable) return unreadable;
  if (!isAxiosError(error) || !error.response) return TRACKING_LOAD_FALLBACK;
  const { data, status } = error.response;
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const record = data as Record<string, unknown>;
    const text = readable(firstDrfMessage(record.detail)) ?? readable(firstDrfMessage(record.message));
    if (text) return text;
  } else {
    const text = readableTextBody(data);
    if (text) return text;
  }
  if (status === 403) return "No tienes permiso para consultar el rastreo de este envío.";
  if (status === 404) return "El envío no existe o no tienes acceso a él.";
  return TRACKING_LOAD_FALLBACK;
};

/**
 * Mensaje del aviso cuando falla una relectura con el rastreo ya mostrado: el
 * motivo del backend tal cual, solo si el error es posterior a los datos
 * (`errorUpdatedAt > dataUpdatedAt`). Una respuesta exitosa posterior lo quita.
 * `null` si no hay datos (eso lo muestra el error inicial) o no hay falla vigente.
 */
export const trackingRefetchErrorMessage = (state: {
  hasData: boolean;
  dataUpdatedAt: number;
  errorUpdatedAt: number;
  error: unknown;
}): string | null =>
  state.hasData && state.error && state.errorUpdatedAt > state.dataUpdatedAt
    ? shipmentTrackingErrorMessage(state.error)
    : null;

/**
 * El estatus de la paquetería cuando la guía no trae eventos (DHL puede dar
 * solo el estatus): `ultimo_evento` si tiene descripción. Una entrega purgada
 * (más de 30 días) llega sin descripción: `null`, y se muestra solo su `mensaje`.
 */
export const trackingStatusOnlyEvent = (
  guia: Pick<ShipmentTrackingGuia, "eventos" | "ultimo_evento">,
): ShipmentTrackingUltimoEvento | null =>
  guia.eventos.length === 0 && guia.ultimo_evento?.descripcion?.trim() ? guia.ultimo_evento : null;

const NAIVE_DATETIME = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/;
/** Zona al final: `±H:MM`, `±HH:MM`, `±HHMM` o `±HH`. */
const OFFSET = /([+-])(\d{1,2})(?::?(\d{2}))?$/;

/**
 * Fecha de un evento de rastreo. Con zona horaria se muestra en hora de México
 * (`formatShortDateTime`). SIN zona es la hora local del evento tal como la da
 * la paquetería: se muestra la hora de pared escrita, sin convertirla a la
 * zona del navegador (se arma en UTC y se formatea en UTC). Solo día → la
 * fecha-calendario. "—" si falta o no parsea.
 */
export const formatTrackingDate = (value: string | null | undefined): string => {
  const text = value?.trim();
  if (!text) return "—";
  const naive = NAIVE_DATETIME.exec(text);
  if (naive) {
    const [, y, m, d, hh, mm] = naive;
    if (hh === undefined) return formatShortCalendarDate(`${y}-${m}-${d}`);
    const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm)));
    const exact =
      date.getUTCFullYear() === Number(y) &&
      date.getUTCMonth() === Number(m) - 1 &&
      date.getUTCDate() === Number(d) &&
      date.getUTCHours() === Number(hh) &&
      date.getUTCMinutes() === Number(mm);
    return exact ? formatShortDateTime(date, { timeZone: "UTC" }) : "—";
  }
  // `Date` solo lee `±HH:MM` en todos los navegadores (Firefox es estricto); la
  // spec de DHL documenta zonas como "+2:00", y pueden llegar "+0200" o "+02".
  const normalized = text.replace(
    OFFSET,
    (_, sign: string, h: string, min: string | undefined) => `${sign}${h.padStart(2, "0")}:${min ?? "00"}`,
  );
  return formatShortDateTime(normalized, { timeZone: MEXICO_TIME_ZONE });
};

/**
 * Qué cajas cubre una guía: "Cajas 1, 2" si la comparten varias, "Caja 1" si es
 * de una, "Guía general" si es la del despacho (`caja` nulo, sin cajas).
 */
export const trackingGuiaBoxesLabel = (
  guia: Pick<ShipmentTrackingGuia, "caja_numero" | "cajas">,
): string => {
  const numeros = guia.cajas.map((c) => c.caja_numero);
  if (numeros.length > 1) return `Cajas ${numeros.join(", ")}`;
  const numero = numeros[0] ?? guia.caja_numero;
  return numero === null || numero === undefined ? "Guía general" : `Caja ${numero}`;
};

/**
 * Config de un solo valor para `StatusBadge`: el color del estatus y, como
 * etiqueta, el `estatus_display` del backend. Un estatus que no conocemos
 * (DHL avisa que su enum puede crecer) sale neutro.
 */
export const trackingStatusBadgeConfig = (
  guia: Pick<ShipmentTrackingGuia, "estatus" | "estatus_display">,
): Record<string, StatusBadgeConfigEntry> => {
  const base = Object.hasOwn(SHIPMENT_TRACKING_STATUS_CONFIG, guia.estatus)
    ? SHIPMENT_TRACKING_STATUS_CONFIG[guia.estatus]
    : SHIPMENT_TRACKING_STATUS_FALLBACK;
  return { [guia.estatus]: { ...base, label: guia.estatus_display || guia.estatus } };
};
