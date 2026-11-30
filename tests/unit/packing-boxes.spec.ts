import { expect, test } from "@playwright/test";
import { firstCajasMessage } from "@/src/features/packing/hooks/useCreatePacking";
import { packingLineEtiqueta } from "@/src/features/packing/utils/packingLineLabel";
import type { PackingOnboardingLine } from "@/src/features/packing/interfaces/packing-onboarding.interface";
import { isReloadBlocking, resolveReloadState } from "@/src/features/packing/utils/packingReload";
import {
  boxesOnlyWith,
  boxesStatus,
  buildCajasPayload,
  canUndoBoxes,
  fillRemaining,
  incompleteLineAdvice,
  lineTotals,
  moveLineTo,
  remainingFor,
  totalPeso,
  type PackingBox,
} from "@/src/features/packing/utils/packingBoxes";

const LINES = [
  { key: "11", pendiente: 10 },
  { key: "12", pendiente: 4 },
];
const box = (id: string, contenido: Record<string, string>, peso = ""): PackingBox => ({ id, peso, contenido });

test("lo que falta se reparte en la caja elegida sin tocar las otras", () => {
  const boxes = [box("a", { "11": "6" }), box("b", {})];
  const next = fillRemaining(boxes, 1, LINES);
  expect(next[0].contenido).toEqual({ "11": "6" });
  expect(next[1].contenido).toEqual({ "11": "4", "12": "4" });
  expect(LINES.map((l) => remainingFor(next, l))).toEqual([0, 0]);
});

test("mover una línea la deja completa en una sola caja", () => {
  const next = moveLineTo([box("a", { "11": "3" }), box("b", { "11": "2" })], 1, LINES[0]);
  expect(next.map((b) => b.contenido["11"])).toEqual(["", "10"]);
});

test("totales por línea, peso y estado", () => {
  const boxes = [box("a", { "11": "6", "12": "5" }, "12.5"), box("b", { "11": "4" }, "8"), box("c", {})];
  expect(lineTotals(boxes, LINES)).toEqual({ "11": 10, "12": 5 });
  expect(totalPeso(boxes)).toBe(20.5);
  expect(totalPeso([box("x", {})])).toBeNull();
  const s = boxesStatus(boxes, LINES);
  expect(s).toEqual({
    acomodadas: 14,
    pendientes: 14,
    excedidas: ["12"],
    incompletas: [],
    omitidas: [],
    cajasVacias: [3],
    cajasSinPeso: [3],
  });
});

test("payload de cajas numera en orden y omite lo vacío", () => {
  const boxes = [box("a", { "11": "6" }, "3.2"), box("b", { "11": "4", "12": "4" })];
  expect(buildCajasPayload(boxes, LINES)).toEqual([
    { numero: 1, peso: "3.2", contenido: [{ picking_detalle: 11, cantidad: "6" }] },
    {
      numero: 2,
      contenido: [
        { picking_detalle: 11, cantidad: "4" },
        { picking_detalle: 12, cantidad: "4" },
      ],
    },
  ]);
});

test("el error de cajas dice en qué caja está", () => {
  expect(firstCajasMessage([{}, { contenido: [{}, { cantidad: ["Excede lo pendiente."] }] }])).toBe(
    "Caja 2: Excede lo pendiente.",
  );
  expect(firstCajasMessage("Las cajas deben ser consecutivas.")).toBe("Las cajas deben ser consecutivas.");
});

test("teclear en una caja descuenta el excedente de las otras", async () => {
  const { setBoxLineQty } = await import("@/src/features/packing/utils/packingBoxes");
  const boxes = [box("a", { "11": "10" }), box("b", {})];
  const next = setBoxLineQty(boxes, 1, LINES[0], "4");
  expect(next.map((b) => b.contenido["11"])).toEqual(["6", "4"]);
  expect(setBoxLineQty(boxes, 1, LINES[0], "25").map((b) => b.contenido["11"])).toEqual(["", "10"]);
  // Bajar una caja no rellena las otras: lo que sobra queda como "falta".
  expect(setBoxLineQty(next, 1, LINES[0], "1").map((b) => b.contenido["11"])).toEqual(["6", "1"]);
});

test("una prenda va completa o se omite entera", () => {
  const line = [{ key: "11", pendiente: 10 }];
  const estado = (...cantidades: string[]) => {
    const { incompletas, omitidas } = boxesStatus(
      cantidades.map((cantidad, i) => box(String(i), { "11": cantidad }, "1")),
      line,
    );
    return { incompletas, omitidas };
  };
  expect(estado("0")).toEqual({ incompletas: [], omitidas: ["11"] });
  expect(estado("6")).toEqual({ incompletas: ["11"], omitidas: [] });
  expect(estado("10")).toEqual({ incompletas: [], omitidas: [] });
  expect(estado("6", "4")).toEqual({ incompletas: [], omitidas: [] });
  expect(estado("6", "3")).toEqual({ incompletas: ["11"], omitidas: [] });
  // Más de lo pendiente es "de más", no incompleta.
  expect(estado("6", "5")).toEqual({ incompletas: [], omitidas: [] });
});

test("los decimales que suman lo pendiente no cuentan como incompletos", () => {
  const boxes = [box("a", { "11": "0.1" }), box("b", { "11": "0.2" })];
  expect(boxesStatus(boxes, [{ key: "11", pendiente: 0.3 }]).incompletas).toEqual([]);
});

test("la prenda se nombra con color y talla, sin huecos si faltan", () => {
  const row = (data: Partial<PackingOnboardingLine>) => data as PackingOnboardingLine;
  expect(
    packingLineEtiqueta(row({ producto_nombre: "Playera", color_nombre: "Azul", talla_nombre: "CH" })),
  ).toBe("Playera Azul CH");
  expect(
    packingLineEtiqueta(row({ producto_nombre: "Gorra", color_nombre: null, talla_nombre: null })),
  ).toBe("Gorra");
  // El color que ya viene en el nombre no se repite; solo cuenta como palabra completa.
  expect(
    packingLineEtiqueta(
      row({ producto_nombre: "BATA EJECUTIVA DAMA BLANCO", color_nombre: "Blanco", talla_nombre: "M" }),
    ),
  ).toBe("BATA EJECUTIVA DAMA BLANCO M");
  expect(
    packingLineEtiqueta(row({ producto_nombre: "Playera Rojos", color_nombre: "Rojo", talla_nombre: "CH" })),
  ).toBe("Playera Rojos Rojo CH");
});

test("una prenda que ya no está pendiente no cuenta en su caja", () => {
  const boxes = [box("a", { "11": "10" }, "1"), box("b", { "99": "4" }, "1")];
  expect(boxesStatus(boxes, LINES).cajasVacias).toEqual([2]);
  expect(buildCajasPayload(boxes, LINES)[1].contenido).toEqual([]);
});

test("el consejo de una prenda incompleta depende de las cajas que dejaría vacías", () => {
  const boxes = [box("a", { "11": "10" }), box("b", { "12": "2" }), box("c", { "12": "1" })];
  expect(boxesOnlyWith(boxes, LINES, "12")).toEqual([2, 3]);
  expect(boxesOnlyWith([box("a", { "11": "10", "12": "2" })], LINES, "12")).toEqual([]);
  expect(incompleteLineAdvice(true, [1])).toBe("Complétala para registrar.");
  expect(incompleteLineAdvice(false, [])).toBe("Complétala o déjala en 0 en todas las cajas.");
  expect(incompleteLineAdvice(false, [2, 3])).toBe(
    "Complétala, o déjala en 0 en todas las cajas y quita las cajas 2, 3.",
  );
});

test("solo se puede deshacer si no cambiaron ni las cajas ni los pendientes", () => {
  const despues = [box("a", {})];
  const undo = { texto: "", antes: [], activaAntes: 0, despues, lineas: LINES };
  expect(canUndoBoxes(undo, despues, LINES)).toBe(true);
  expect(canUndoBoxes(undo, [...despues], LINES)).toBe(false);
  expect(canUndoBoxes(undo, despues, [...LINES])).toBe(false);
});

test("la recarga termina con cualquier lectura posterior, aunque la pedida fallara", () => {
  expect(resolveReloadState(null, 500)).toBe("idle");
  expect(resolveReloadState({ since: 100, failed: false }, 99)).toBe("updating");
  expect(resolveReloadState({ since: 100, failed: true }, 99)).toBe("failed");
  expect(resolveReloadState({ since: 100, failed: true }, 101)).toBe("updated");
  expect((["idle", "updating", "updated", "failed"] as const).filter(isReloadBlocking)).toEqual([
    "updating",
    "failed",
  ]);
});
