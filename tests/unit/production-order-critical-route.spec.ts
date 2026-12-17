import { expect, test } from "@playwright/test";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RutaCriticaTracker } from "@/src/features/production-orders/components/ProductionOrderListCells";
import type { ProductionOrderListItem } from "@/src/features/production-orders/interfaces/production-order.interface";
import { rutaCriticaProgress, type RutaCritica } from "@/src/features/production-orders/utils/rutaCriticaProgress";
import type { ProductionOrderCriticalPath } from "@/src/features/production-order-critical-path/interfaces/production-order-critical-path.interface";
import {
  CRITICAL_PATH_STAGES,
  isCorteDone,
} from "@/src/features/production-order-critical-path/utils/criticalPathStages";
import {
  buildCriticalPathBody,
  toCriticalPathValues,
} from "@/src/features/production-order-critical-path/utils/criticalPathForm";
import { toReactElement } from "./support/pwJsx";

/**
 * EC-1131: desde EC-1130 la ruta crítica tiene cuatro etapas (desarrollo de
 * producto salió) y el listado ya no trae la llave `desarrollo`.
 */

const ruta = (overrides: Partial<RutaCritica> = {}): RutaCritica => ({
  telas_avios: "pendiente",
  trazo: "pendiente",
  corte: "pendiente",
  produccion: "pendiente",
  ...overrides,
});

const renderTracker = (rutaCritica: RutaCritica) =>
  renderToStaticMarkup(
    toReactElement(
      createElement(RutaCriticaTracker, {
        order: { ruta_critica: rutaCritica } as ProductionOrderListItem,
      }),
    ) as ReactElement,
  );

test.describe("rutaCriticaProgress", () => {
  test("cuenta cuatro etapas y la actual es la primera sin completar", () => {
    const progress = rutaCriticaProgress(ruta({ telas_avios: "completo" }));
    expect(progress.completed).toBe(1);
    expect(progress.total).toBe(4);
    expect(progress.current?.label).toBe("Trazo");
  });

  test("la etapa actual es la primera sin completar, aunque una posterior esté en proceso", () => {
    expect(rutaCriticaProgress(ruta({ corte: "en_proceso" })).current?.label).toBe("Telas y avíos");
    // Forma de OP-00028: Producción en proceso solo por la fecha de embarque.
    const op28 = rutaCriticaProgress(ruta({ telas_avios: "en_proceso", produccion: "en_proceso" }));
    expect(op28.current?.label).toBe("Telas y avíos");
    expect(op28.completed).toBe(0);
  });

  test("sin pendientes no hay etapa actual", () => {
    const progress = rutaCriticaProgress(
      ruta({ telas_avios: "completo", trazo: "completo", corte: "completo", produccion: "completo" }),
    );
    expect(progress.completed).toBe(4);
    expect(progress.current).toBeUndefined();
  });
});

test.describe("llave faltante", () => {
  test("cuenta como pendiente: sin «undefined» y sin congelar la etapa actual", () => {
    const sinTrazo = { telas_avios: "completo", corte: "pendiente", produccion: "pendiente" } as RutaCritica;
    const progress = rutaCriticaProgress(sinTrazo);
    expect(progress.completed).toBe(1);
    expect(progress.current?.label).toBe("Trazo");

    const html = renderTracker(sinTrazo);
    expect(html).toContain("Trazo: pendiente");
    expect(html).not.toContain("undefined");
  });
});

test.describe("RutaCriticaTracker", () => {
  test("muestra la etapa actual con x/4, sin Desarrollo ni undefined", () => {
    const html = renderTracker(ruta({ telas_avios: "completo", trazo: "completo" }));
    expect(html).toContain(">Corte</span>");
    expect(html).toContain(">2/4</span>");
    expect(html).not.toContain("Desarrollo");
    expect(html).not.toContain("undefined");
    expect(html.match(/rounded-full border-2/g)).toHaveLength(4);
  });

  test("con las cuatro etapas completas dice «Ruta completa»", () => {
    const html = renderTracker(
      ruta({ telas_avios: "completo", trazo: "completo", corte: "completo", produccion: "completo" }),
    );
    expect(html).toContain("Ruta completa");
    expect(html).not.toContain("/4");
  });
});

const criticalPath = (overrides: Partial<ProductionOrderCriticalPath> = {}): ProductionOrderCriticalPath => ({
  existencia_tela: false,
  sin_existencia_tela: false,
  existencia_avios: false,
  sin_existencia_avios: false,
  fecha_real_surtido_telas: null,
  fecha_real_surtido_avios: null,
  corte_externo: false,
  comentarios_telas_avios: null,
  kit_completo: false,
  fecha_embarque_materia_prima: null,
  fecha_llegada_centro_confeccion: null,
  fecha_trazo: null,
  fecha_real_corte: null,
  cantidad_real_corte: null,
  corte_recibido: false,
  fecha_existencia_tela: null,
  fecha_sin_existencia_tela: null,
  fecha_existencia_avios: null,
  fecha_sin_existencia_avios: null,
  fecha_kit_completo: null,
  updated_at: null,
  ...overrides,
});

test.describe("etapas del formulario", () => {
  test("son cuatro, sin desarrollo de producto", () => {
    expect(CRITICAL_PATH_STAGES.map((stage) => stage.key)).toEqual(["telas", "trazo", "corte", "produccion"]);
  });

  test("Corte se cumple con fecha real y cantidad distinta de 0, como el semáforo del backend", () => {
    expect(isCorteDone(criticalPath({ fecha_real_corte: "2026-12-01", cantidad_real_corte: "120.00" }))).toBe(true);
    expect(isCorteDone(criticalPath({ fecha_real_corte: "2026-12-01", cantidad_real_corte: "-5.00" }))).toBe(true);
    expect(isCorteDone(criticalPath({ fecha_real_corte: "2026-12-01", cantidad_real_corte: "0.00" }))).toBe(false);
    expect(isCorteDone(criticalPath({ fecha_real_corte: "2026-12-01", cantidad_real_corte: null }))).toBe(false);
    expect(isCorteDone(criticalPath({ fecha_real_corte: null, cantidad_real_corte: "120.00" }))).toBe(false);
  });
});

test.describe("cuerpo del PATCH", () => {
  test("no manda los campos del paquete técnico aunque el GET los traiga", () => {
    // El backend los sigue exponiendo en el GET; el formulario ya no los toma.
    const stored = {
      ...criticalPath(),
      fecha_liberacion_paquete_tecnico: "2026-11-30",
      estatus_paquete_tecnico: "nueva",
      estatus_paquete_tecnico_display: "Nueva",
    } as ProductionOrderCriticalPath;
    const initial = toCriticalPathValues(stored);
    expect(Object.keys(initial)).not.toContain("fecha_liberacion_paquete_tecnico");
    expect(Object.keys(initial)).not.toContain("estatus_paquete_tecnico");

    const body = buildCriticalPathBody({ ...initial, fecha_trazo: "2026-12-10" }, initial);
    expect(body).toEqual({ fecha_trazo: "2026-12-10" });
  });
});
