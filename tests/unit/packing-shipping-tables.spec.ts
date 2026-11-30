import { expect, test } from "@playwright/test";
import { packingsTable } from "@/src/features/packing/constants/packingsTable";
import { getPackingColumns } from "@/src/features/packing/components/PackingColumns";
import { getShipmentColumns, shipmentTransporteLabel } from "@/src/features/shipping/components/ShippingColumns";
import {
  SHIPMENT_PIEZAS_RANGES,
  acceptedTransporteOptions,
  shipmentsTable,
} from "@/src/features/shipping/constants/shipmentsTable";
import { shipmentsApiParams } from "@/src/features/shipping/utils/shipmentsApiParams";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import {
  nextServerTableOrdering,
  readServerTableState,
  serverTableRequest,
  toServerTableCriteria,
} from "@/src/utils/serverTableParams";

/** EC-992: contrato de Embarque y Envíos en modo servidor con nucleo-erp#1509. */

const packingState = (qs: string) => {
  const query = new URLSearchParams(qs);
  return readServerTableState(packingsTable, (key) => query.get(key));
};
const shipmentState = (qs: string) => {
  const query = new URLSearchParams(qs);
  return readServerTableState(shipmentsTable, (key) => query.get(key));
};
const shipmentParams = (qs: string) => shipmentsApiParams(toServerTableCriteria(shipmentsTable, shipmentState(qs)));

test("Embarque: búsqueda, orden con desempate y limit/offset", () => {
  expect(serverTableRequest(packingsTable, packingState(""), limitOffsetAdapter())).toEqual({
    ordering: "-created_at,-id",
    limit: 20,
    offset: 0,
  });
  expect(
    serverTableRequest(
      packingsTable,
      packingState("search=PACK-1&ordering=numero_cajas&page=3&page_size=10&estado=CANCELADO"),
      limitOffsetAdapter(),
    ),
    // `estado` no es un filtro del endpoint: no se envía.
  ).toEqual({ search: "PACK-1", ordering: "numero_cajas,-id", limit: 10, offset: 20 });
  // El backend no ordena por peso.
  expect(packingState("ordering=peso_total").ordering).toBeNull();
});

test("Envíos: sin orden elegido no se envía `ordering`; al elegirlo lleva el desempate y se puede quitar", () => {
  expect(serverTableRequest(shipmentsTable, shipmentState(""), limitOffsetAdapter())).toEqual({
    limit: 20,
    offset: 0,
  });
  expect(shipmentParams("ordering=-contenido")).toEqual({ ordering: "-contenido,-id" });
  expect(nextServerTableOrdering(shipmentsTable, null, "guia")).toBe("guia");
  expect(nextServerTableOrdering(shipmentsTable, "guia", "guia")).toBe("-guia");
  expect(nextServerTableOrdering(shipmentsTable, "-guia", "guia")).toBeNull();
  // El orden por defecto (`-id`) no es de ninguna columna: ningún encabezado muestra flecha.
  expect(shipmentsTable.ordering!.fields).not.toContain("id");
});

test("Envíos: los filtros van con los nombres del endpoint y lo inválido no se envía", () => {
  expect(
    shipmentParams("estado=ACTIVO&mes=2026-11&cliente=15&transporte=99MINUTOS&con_guia=false&search=ana"),
  ).toEqual({
    estado: "ACTIVO",
    mes: "2026-11",
    cliente: "15",
    transporte: "99MINUTOS",
    con_guia: "false",
    search: "ana",
  });
  expect(
    shipmentParams("estado=BORRADO&mes=0000-01&cliente=Ana&transporte=BARCO&con_guia=1&rango_piezas=0-9&entregado=true"),
  ).toEqual({});
});

test("Envíos: `transporte` acepta varios códigos; uno desconocido invalida el filtro", () => {
  expect(shipmentParams("transporte=DHL,UPS")).toEqual({ transporte: "DHL,UPS" });
  // Mismo filtro en otro orden o repetido: un solo valor (y una sola llave).
  expect(shipmentParams("transporte=UPS,DHL,UPS")).toEqual({ transporte: "DHL,UPS" });
  expect(shipmentParams("transporte=DHL,REDPACK")).toEqual({});
});

test("Envíos: solo se ofrecen los transportes que el filtro acepta", () => {
  const options = [
    { value: "DHL", label: "DHL" },
    { value: "REDPACK", label: "Redpack" },
    { value: "SIN_DATO", label: "Sin dato" },
  ];
  expect(acceptedTransporteOptions(options).map((option) => option.value)).toEqual(["DHL", "SIN_DATO"]);
});

test("Envíos: `estado` se lee sin distinguir mayúsculas ni espacios y se envía normalizado", () => {
  expect(shipmentParams("estado=cancelado")).toEqual({ estado: "CANCELADO" });
  expect(shipmentParams("estado=%20Activo%20")).toEqual({ estado: "ACTIVO" });
  expect(shipmentParams("estado=borrado")).toEqual({});
});

test("Envíos: `rango_piezas` se traduce y nunca llega al backend", () => {
  expect(shipmentParams("rango_piezas=1-50")).toEqual({ piezas_min: "1", piezas_max: "51" });
  expect(shipmentParams("rango_piezas=51-200&estado=ACTIVO")).toEqual({
    estado: "ACTIVO",
    piezas_min: "51",
    piezas_max: "201",
  });
  expect(shipmentParams("rango_piezas=mas-200")).toEqual({ piezas_min: "201" });
});

test("Envíos: desde 1 pieza cada cantidad cae en un solo rango, incluidas 50 y 200", () => {
  // Como filtra el backend: mínimo inclusivo, máximo exclusivo.
  const rangesFor = (piezas: number) =>
    SHIPMENT_PIEZAS_RANGES.filter(({ value }) => {
      const params = shipmentsApiParams({ rango_piezas: value });
      return (
        piezas >= Number(params.piezas_min) &&
        (params.piezas_max === undefined || piezas < Number(params.piezas_max))
      );
    }).map((range) => range.value);

  expect(rangesFor(1)).toEqual(["1-50"]);
  expect(rangesFor(50)).toEqual(["1-50"]);
  expect(rangesFor(50.5)).toEqual(["1-50"]);
  expect(rangesFor(51)).toEqual(["51-200"]);
  expect(rangesFor(200)).toEqual(["51-200"]);
  expect(rangesFor(200.5)).toEqual(["51-200"]);
  expect(rangesFor(201)).toEqual(["mas-200"]);
});

test("las columnas solo usan órdenes y filtros que su tabla declara, y 'Salió' está siempre", () => {
  const packingColumns = getPackingColumns({ onViewDetail: () => undefined });
  const shipmentColumns = getShipmentColumns({ onOpenDetail: () => undefined });
  const values = (columns: { meta?: object }[], key: "serverSort" | "serverFilter") =>
    columns
      .map((column) => (column.meta as Record<string, unknown> | undefined)?.[key])
      .filter((value) => value !== undefined)
      .sort();

  expect(values(packingColumns, "serverSort")).toEqual([...packingsTable.ordering!.fields].sort());
  expect(values(packingColumns, "serverFilter")).toEqual([]);
  expect(values(shipmentColumns, "serverSort")).toEqual([...shipmentsTable.ordering!.fields].sort());
  // `estado` se filtra con el control Todos / Activos / Cancelados, fuera de la tabla.
  expect(values(shipmentColumns, "serverFilter")).toEqual(
    Object.keys(shipmentsTable.filters)
      .filter((key) => key !== "estado")
      .sort(),
  );
  expect(shipmentColumns.map((column) => (column.meta as { label?: string } | undefined)?.label)).toContain("Salió");
});

test("el transporte se rotula con la regla del backend: una guía de espacios no cuenta", () => {
  const label = (guia: string, paqueteria_display: string | null = null, tipo_envio: "LOCAL" | null = null) =>
    shipmentTransporteLabel({ guia, paqueteria_display, tipo_envio });
  expect(label("", null, "LOCAL")).toBe("Local");
  expect(label("123", "DHL")).toBe("DHL");
  expect(label("123")).toBe("Paquetería");
  expect(label("   ")).toBe("Sin dato");
});
