import { expect, test } from "@playwright/test";
import {
  readServerTableState,
  serverTableRequest,
  type ServerTableDefinition,
} from "@/src/utils/serverTableParams";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import {
  scheduledParcialidadesGate,
  scheduledParcialidadesTable,
  toScheduledParcialidadesApiParams,
} from "@/src/features/operations/utils/scheduledParcialidadesParams";

/**
 * `GET /ventas/pedidos/parcialidades/` responde 400 a CUALQUIER parámetro
 * fuera de su lista blanca (`PARAMETROS_LISTADO` y `ORDEN` de
 * `ventas/api/parcialidades.py`, nucleo-erp#1751 y `moneda` desde #1924). Copia aquí para fijarla.
 */
const BACKEND_PARAMS = new Set([
  "limit", "offset", "ordering", "search", "q",
  "cliente", "moneda", "clasificacion", "mes", "mes_entrega", "mes_programacion",
  "destino", "parcialidades", "comentarios", "cantidad_min", "cantidad_max",
  "subtotal_min", "subtotal_max",
]);
const BACKEND_ORDERING = new Set([
  "folio", "destino", "cantidad", "cliente", "entrega",
  "clasificacion", "programacion", "created_at", "subtotal",
]);

const adapter = limitOffsetAdapter();

/** La petición que arma la tabla para una URL, ya traducida para el endpoint. */
const requestFor = (definition: ServerTableDefinition, query: string) => {
  const url = new URLSearchParams(query);
  const state = readServerTableState(definition, (key) => url.get(key));
  return toScheduledParcialidadesApiParams(serverTableRequest(definition, state, adapter));
};

const expectInWhitelist = (params: Record<string, string | number>) => {
  for (const key of Object.keys(params)) expect(BACKEND_PARAMS.has(key), key).toBe(true);
  for (const field of String(params.ordering ?? "").split(",").filter(Boolean)) {
    expect(BACKEND_ORDERING.has(field.replace(/^-/, "")), field).toBe(true);
  }
};

const FULL_QUERY = [
  "page=2", "page_size=50", "search=bordado azul", "ordering=-cantidad",
  "cliente=12", "clasificacion=A", "mes=2026-11", "mes_entrega=sin_fecha",
  "mes_programacion=2026-12", "destino=BORDADO", "parcialidades=varias",
  "comentarios=con", "rango_cantidad=51-500", "rango_subtotal=10k-100k", "moneda=3",
].join("&");

test.describe("parámetros de pedidos programados", () => {
  test("todo filtro, orden y página viaja con nombres de la lista blanca", () => {
    const params = requestFor(scheduledParcialidadesTable, FULL_QUERY);
    expectInWhitelist(params);
    expect(params).toMatchObject({
      limit: 50,
      offset: 50,
      search: "bordado azul",
      ordering: "-cantidad",
      cliente: "12",
      mes_entrega: "sin_fecha",
      cantidad_min: "51",
      cantidad_max: "501",
      subtotal_min: "10000",
      subtotal_max: "100000",
      moneda: "3",
    });
    expect(params).not.toHaveProperty("rango_cantidad");
    expect(params).not.toHaveProperty("rango_subtotal");
  });

  test("por defecto ordena por -created_at, sin desempate propio", () => {
    const params = requestFor(scheduledParcialidadesTable, "");
    expect(params.ordering).toBe("-created_at");
    expectInWhitelist(params);
  });

  for (const puedeVerImportes of [false, undefined]) {
    test(`con puede_ver_importes ${puedeVerImportes} no se envía ni el rango ni el orden por importe`, () => {
      const params = requestFor(
        scheduledParcialidadesGate(puedeVerImportes, "3").definition,
        FULL_QUERY.replace("ordering=-cantidad", "ordering=-subtotal"),
      );
      expectInWhitelist(params);
      expect(params).not.toHaveProperty("subtotal_min");
      expect(params).not.toHaveProperty("subtotal_max");
      expect(params.ordering).toBe("-created_at");
      // La moneda no es un importe: filtra también sin permiso.
      expect(params.moneda).toBe("3");
    });
  }

  test("con puede_ver_importes true y una moneda sí se envían", () => {
    const params = requestFor(
      scheduledParcialidadesGate(true, "3").definition,
      FULL_QUERY.replace("ordering=-cantidad", "ordering=-subtotal"),
    );
    expect(params).toMatchObject({ subtotal_min: "10000", subtotal_max: "100000", ordering: "-subtotal" });
  });

  for (const moneda of [null, "abc", "1.5", "0", "MXN"]) {
    test(`con puede_ver_importes true y moneda ${moneda} no viaja ningún criterio de importe`, () => {
      const query = FULL_QUERY.replace("ordering=-cantidad", "ordering=-subtotal").replace(
        "&moneda=3",
        moneda === null ? "" : `&moneda=${moneda}`,
      );
      const params = requestFor(scheduledParcialidadesGate(true, moneda).definition, query);
      expectInWhitelist(params);
      for (const key of ["subtotal_min", "subtotal_max", "moneda"]) {
        expect(params).not.toHaveProperty(key);
      }
      expect(params.ordering).toBe("-created_at");
      expect(params.cantidad_min).toBe("51");
    });
  }

  test("un valor inválido de la URL no se envía", () => {
    const params = requestFor(
      scheduledParcialidadesTable,
      "destino=OTRO&mes_entrega=2026-13&parcialidades=todas&rango_cantidad=x&ordering=-id",
    );
    expectInWhitelist(params);
    for (const key of ["destino", "mes_entrega", "parcialidades", "cantidad_min", "cantidad_max"]) {
      expect(params).not.toHaveProperty(key);
    }
    expect(params.ordering).toBe("-created_at");
  });
});
