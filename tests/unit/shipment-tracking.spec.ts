import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import { SHIPMENT_TRACKING_STATUS_CONFIG } from "@/src/features/shipping/constants/shipmentTrackingStatus";
import type { ShipmentTrackingEstatus } from "@/src/features/shipping/interfaces/shipment-tracking.interface";
import {
  canTrackShipment,
  formatTrackingDate,
  shipmentTrackingErrorMessage,
  TRACKING_LOAD_FALLBACK,
  TRACKING_REFRESH_COOLDOWN_MS,
  trackingGuiaBoxesLabel,
  trackingRefreshCooldownRemaining,
  trackingStatusBadgeConfig,
} from "@/src/features/shipping/utils/shipmentTracking";
import { formatShortDateTime } from "@/src/utils/formatDate";
import { MEXICO_TIME_ZONE } from "@/src/utils/mexicoTime";
import { NETWORK_ERROR_MESSAGE, SERVER_ERROR_MESSAGE } from "@/src/utils/requestFailureMessage";

/**
 * EC-1125: rastreo DHL en el detalle del despacho (`GET despachos/{id}/rastreo/`,
 * nucleo-erp EC-1120). Reglas puras de la sección.
 */

const httpError = (status: number, data?: unknown) =>
  new AxiosError(`Request failed with status code ${status}`, "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    statusText: "",
    data,
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

const DHL = {
  tipo_envio: "PAQUETERIA" as const,
  paqueteria: "DHL",
  estado: "ACTIVO" as const,
  guia: "1234567890",
  guias: [],
};

test.describe("canTrackShipment", () => {
  test("paquetería DHL activa con guía general o de caja", () => {
    expect(canTrackShipment(DHL)).toBe(true);
    expect(canTrackShipment({ ...DHL, guia: "", guias: [{ caja: 1, caja_numero: 1, guia: "555" }] })).toBe(true);
  });

  test("no se pide lo que el backend rechaza con 400", () => {
    expect(canTrackShipment({ ...DHL, paqueteria: "FEDEX" })).toBe(false);
    expect(canTrackShipment({ ...DHL, paqueteria: null })).toBe(false);
    expect(canTrackShipment({ ...DHL, tipo_envio: "LOCAL" })).toBe(false);
    expect(canTrackShipment({ ...DHL, tipo_envio: null })).toBe(false);
    expect(canTrackShipment({ ...DHL, estado: "CANCELADO" })).toBe(false);
    expect(canTrackShipment({ ...DHL, guia: "", guias: [] })).toBe(false);
    expect(canTrackShipment({ ...DHL, guia: "  ", guias: undefined })).toBe(false);
    expect(canTrackShipment({ ...DHL, guia: "", guias: [{ caja: 1, caja_numero: 1, guia: " " }] })).toBe(false);
  });
});

test.describe("shipmentTrackingErrorMessage", () => {
  test("un 5xx de la paquetería muestra `detail`, nunca el código de `error`", () => {
    const body = {
      detail: "Se consultó la paquetería hace unos segundos; intenta de nuevo en un momento.",
      error: "RASTREO_LIMITE",
      message: "Se consultó la paquetería hace unos segundos; intenta de nuevo en un momento.",
      details: null,
    };
    expect(shipmentTrackingErrorMessage(httpError(503, body))).toBe(body.detail);
    const credencial = { ...body, detail: "DHL rechazó la credencial de rastreo. Avisa al área de sistemas.", error: "RASTREO_CREDENCIAL" };
    expect(shipmentTrackingErrorMessage(httpError(502, credencial))).toBe(credencial.detail);
  });

  test("sin `detail` usa `message`; sin ninguno, un respaldo legible", () => {
    expect(shipmentTrackingErrorMessage(httpError(502, { error: "RASTREO_TIMEOUT", message: "DHL no respondió a tiempo." })))
      .toBe("DHL no respondió a tiempo.");
    expect(shipmentTrackingErrorMessage(httpError(502, { error: "RASTREO_TIMEOUT" }))).toBe(TRACKING_LOAD_FALLBACK);
  });

  test("400, 403 y 404 con su `detail` tal cual, o un respaldo", () => {
    expect(shipmentTrackingErrorMessage(httpError(400, { detail: "El envío está cancelado; no se rastrea." })))
      .toBe("El envío está cancelado; no se rastrea.");
    expect(shipmentTrackingErrorMessage(httpError(400, { detail: ["El envío no tiene guía capturada."] })))
      .toBe("El envío no tiene guía capturada.");
    expect(shipmentTrackingErrorMessage(httpError(403, { detail: "No tiene permiso." }))).toBe("No tiene permiso.");
    expect(shipmentTrackingErrorMessage(httpError(403, {}))).toContain("permiso");
    expect(shipmentTrackingErrorMessage(httpError(404, {}))).toContain("no existe");
  });

  test("sin respuesta legible nunca muestra texto de axios ni HTML", () => {
    expect(shipmentTrackingErrorMessage(new AxiosError("Network Error", "ERR_NETWORK"))).toBe(NETWORK_ERROR_MESSAGE);
    expect(shipmentTrackingErrorMessage(httpError(502, "<html>Bad gateway</html>"))).toBe(SERVER_ERROR_MESSAGE);
    expect(shipmentTrackingErrorMessage(httpError(503, { detail: "<html></html>" }))).toBe(TRACKING_LOAD_FALLBACK);
    expect(shipmentTrackingErrorMessage(new Error("boom"))).toBe(TRACKING_LOAD_FALLBACK);
  });
});

test.describe("formatTrackingDate", () => {
  test("con zona se muestra en hora de México", () => {
    const value = "2026-12-16T16:02:11.120000+00:00";
    expect(formatTrackingDate(value)).toBe(formatShortDateTime(value, { timeZone: MEXICO_TIME_ZONE }));
    expect(formatTrackingDate("2026-12-15T10:30:00-06:00")).toBe(formatTrackingDate("2026-12-15T10:30:00"));
  });

  test("sin zona muestra la hora escrita, sin convertirla", () => {
    const naive = formatTrackingDate("2026-12-15T23:45:00");
    expect(naive).toContain("15 dic 2026");
    expect(naive).toBe(formatShortDateTime("2026-12-15T23:45:00-06:00", { timeZone: MEXICO_TIME_ZONE }));
    // Una hora de Tijuana tampoco se corre a la de la Ciudad de México.
    expect(formatTrackingDate("2026-12-15T08:00")).toBe(
      formatShortDateTime("2026-12-15T08:00:00-06:00", { timeZone: MEXICO_TIME_ZONE }),
    );
  });

  test("zona de un dígito, solo día y valores inválidos", () => {
    expect(formatTrackingDate("2026-12-15T17:30:00+1:00")).toBe(formatTrackingDate("2026-12-15T10:30:00-06:00"));
    expect(formatTrackingDate("2026-12-15")).toBe("15 dic 2026");
    expect(formatTrackingDate("2026-02-30T10:00:00")).toBe("—");
    expect(formatTrackingDate("2026-12-15T25:00:00")).toBe("—");
    expect(formatTrackingDate("")).toBe("—");
    expect(formatTrackingDate(null)).toBe("—");
    expect(formatTrackingDate("ayer")).toBe("—");
  });
});

test.describe("estatus y cajas", () => {
  const ESTATUS: ShipmentTrackingEstatus[] = [
    "PREPARACION",
    "EN_TRANSITO",
    "ENTREGADO",
    "INCIDENCIA",
    "DESCONOCIDO",
    "NO_ENCONTRADA",
    "SIN_CONSULTAR",
  ];

  test("la config cubre los 7 estatus, un tono por valor y nunca azules", () => {
    expect(Object.keys(SHIPMENT_TRACKING_STATUS_CONFIG).sort()).toEqual([...ESTATUS].sort());
    const hues = ESTATUS.map((e) => /bg-([a-z]+)-500/.exec(SHIPMENT_TRACKING_STATUS_CONFIG[e].dot)?.[1]);
    expect(new Set(hues).size).toBe(ESTATUS.length);
    for (const e of ESTATUS) {
      expect(SHIPMENT_TRACKING_STATUS_CONFIG[e].cls).not.toMatch(/\b(?:bg|text)-(?:sky|blue|indigo|cyan)-/);
    }
    expect(SHIPMENT_TRACKING_STATUS_CONFIG.ENTREGADO.dot).toBe("bg-lime-500");
    expect(SHIPMENT_TRACKING_STATUS_CONFIG.INCIDENCIA.dot).toBe("bg-rose-500");
  });

  test("la etiqueta es `estatus_display`; un estatus nuevo sale neutro", () => {
    expect(trackingStatusBadgeConfig({ estatus: "EN_TRANSITO", estatus_display: "En tránsito" })).toEqual({
      EN_TRANSITO: { ...SHIPMENT_TRACKING_STATUS_CONFIG.EN_TRANSITO, label: "En tránsito" },
    });
    const nuevo = trackingStatusBadgeConfig({
      estatus: "RETENIDO" as ShipmentTrackingEstatus,
      estatus_display: "Retenido",
    });
    expect(nuevo.RETENIDO).toEqual({ ...SHIPMENT_TRACKING_STATUS_CONFIG.DESCONOCIDO, label: "Retenido" });
  });

  test("cajas de la guía", () => {
    expect(trackingGuiaBoxesLabel({ caja_numero: 1, cajas: [{ caja: 12, caja_numero: 1 }, { caja: 13, caja_numero: 2 }] }))
      .toBe("Cajas 1, 2");
    expect(trackingGuiaBoxesLabel({ caja_numero: 3, cajas: [{ caja: 14, caja_numero: 3 }] })).toBe("Caja 3");
    expect(trackingGuiaBoxesLabel({ caja_numero: null, cajas: [] })).toBe("Guía general");
  });
});

test.describe("enfriamiento de Actualizar", () => {
  test("6 s tras cada uso", () => {
    expect(TRACKING_REFRESH_COOLDOWN_MS).toBe(6_000);
    expect(trackingRefreshCooldownRemaining(null, 1_000)).toBe(0);
    expect(trackingRefreshCooldownRemaining(10_000, 10_000)).toBe(6_000);
    expect(trackingRefreshCooldownRemaining(10_000, 15_999)).toBe(1);
    expect(trackingRefreshCooldownRemaining(10_000, 16_000)).toBe(0);
    expect(trackingRefreshCooldownRemaining(10_000, 30_000)).toBe(0);
  });
});
