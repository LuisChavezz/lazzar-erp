import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders, type AxiosResponse } from "axios";
import type { ConsumoPorTalla, ConsumoPorTallaMaterial } from "@/src/features/special-orders/interfaces/special-order.interface";
import {
  buildConsumoPatch,
  cellText,
  type ConsumoDraft,
  consumoMaterialKey,
  consumoMaterialTotal,
  countChanges,
  isChangedCell,
  parseConsumoPorTallaError,
  tallasSinMateriales,
} from "@/src/features/special-orders/utils/consumoPorTallaEdit";

// Matriz de ejemplo con la forma de nucleo-erp#1894: 2XCH editable, 6XG ya en
// una OP y 7XG sin SKU (sin BOM: no viene en `cantidad_por_talla`).
const MATRIZ: ConsumoPorTalla = {
  pedido_detalle_id: 123,
  tallas: [
    { id: 901, talla_nombre: "2XCH", cantidad: 2, sku_produccion: "MP123-MAR-2XCH", op_folios: [], editable: true },
    { id: 902, talla_nombre: "M", cantidad: 3, sku_produccion: "MP123-MAR-M", op_folios: [], editable: true },
    { id: 903, talla_nombre: "6XG", cantidad: 4, sku_produccion: "MP123-MAR-6XG", op_folios: ["OP-00045"], editable: false },
    { id: 904, talla_nombre: "7XG", cantidad: 2, sku_produccion: null, op_folios: [], editable: false },
  ],
  materia_prima_detalle: [
    {
      componente: 55,
      componente_nombre: "Tela",
      componente_variante: null,
      componente_variante_sku: null,
      componente_variante_color: null,
      unidad: 3,
      unidad_clave: "MTR",
      desperdicio: "10.00",
      cantidad_por_talla: { "901": "1.00", "902": "1.20", "903": "1.75" },
    },
    {
      componente: 56,
      componente_nombre: "Botón",
      componente_variante: null,
      componente_variante_sku: null,
      componente_variante_color: null,
      unidad: 12,
      unidad_clave: "pz",
      desperdicio: null,
      cantidad_por_talla: { "901": "0.00", "902": "8.00", "903": "8.00" },
    },
  ],
};

const [TELA, BOTON] = MATRIZ.materia_prima_detalle;
const [T2XCH, TM, T6XG] = MATRIZ.tallas;

const badRequest = (data: unknown) =>
  new AxiosError("Bad Request", "ERR_BAD_REQUEST", undefined, undefined, {
    status: 400,
    statusText: "Bad Request",
    data,
    headers: {},
    config: { headers: new AxiosHeaders() },
  } as AxiosResponse);

test.describe("consumo por talla de una línea con SKU", () => {
  test("sin cambios no hay nada que guardar", () => {
    expect(countChanges(MATRIZ, {})).toBe(0);
    expect(buildConsumoPatch(MATRIZ, {})).toBeNull();
    // Un valor igual al del servidor, aunque se escriba distinto, no es cambio.
    const draft: ConsumoDraft = { "55": { "901": "1", "902": "1.2" } };
    expect(countChanges(MATRIZ, draft)).toBe(0);
    expect(buildConsumoPatch(MATRIZ, draft)).toBeNull();
  });

  test("solo viajan las celdas editables que cambian, con 2 decimales", () => {
    const draft: ConsumoDraft = {
      "55": { "901": "1.1", "903": "2" },
      "56": { "901": "4", "902": "8" },
    };
    expect(isChangedCell(draft, TELA, T2XCH)).toBe(true);
    // 6XG está en una OP: lo tecleado no cuenta.
    expect(isChangedCell(draft, TELA, T6XG)).toBe(false);
    expect(countChanges(MATRIZ, draft)).toBe(2);
    expect(buildConsumoPatch(MATRIZ, draft)).toEqual({
      pedido_detalle_id: 123,
      materia_prima_detalle: [
        { componente: 55, cantidad_por_talla: { "901": "1.10" } },
        { componente: 56, cantidad_por_talla: { "901": "4.00" } },
      ],
    });
  });

  test("un tecleo vacío deja el valor del servidor", () => {
    const draft: ConsumoDraft = { "55": { "902": "" } };
    expect(cellText(draft, TELA, TM.id)).toBe("");
    expect(isChangedCell(draft, TELA, TM)).toBe(false);
    expect(consumoMaterialTotal(MATRIZ, draft, TELA)).toBe(2 * 1 + 3 * 1.2 + 4 * 1.75);
  });

  test("el total suma solo las tallas con BOM, con lo capturado", () => {
    expect(consumoMaterialTotal(MATRIZ, {}, TELA)).toBe(12.6);
    expect(consumoMaterialTotal(MATRIZ, { "55": { "901": "2" } }, TELA)).toBe(14.6);
    expect(consumoMaterialTotal(MATRIZ, {}, BOTON)).toBe(56);
  });

  test("una talla editable con todo en 0 se queda sin materiales", () => {
    // 2XCH ya no lleva botón; si también se le quita la tela, se queda sin nada.
    expect(tallasSinMateriales(MATRIZ, { "55": { "901": "0" } }).map((t) => t.talla_nombre)).toEqual([
      "2XCH",
    ]);
    // Sin tocarla no se avisa, aunque ya estuviera así en el servidor.
    expect(tallasSinMateriales(MATRIZ, { "55": { "902": "0" } })).toEqual([]);
  });

  test("los errores del renglón van al material que se envió en esa posición", () => {
    const parsed = parseConsumoPorTallaError(
      badRequest({
        materia_prima_detalle: {
          "1": {
            cantidad_por_talla: [
              "Talla 6XG: ya está en la OP OP-00045; su consumo ya no se puede cambiar.",
              "Talla 2XCH: Asegúrese de que no haya más de 2 decimales.",
            ],
          },
        },
      }),
      ["55", "56"],
    );
    expect(parsed.rowErrors).toEqual({
      56: [
        "Talla 6XG: ya está en la OP OP-00045; su consumo ya no se puede cambiar.",
        "Talla 2XCH: Asegúrese de que no haya más de 2 decimales.",
      ],
    });
    expect(parsed.formError).toBeUndefined();
  });

  test("un material que no está en la línea marca su renglón", () => {
    const parsed = parseConsumoPorTallaError(
      badRequest({
        materia_prima_detalle: {
          "0": { componente: ["El material no está en el BOM de esta línea; agrégalo desde el módulo de BOM."] },
        },
      }),
      ["57"],
    );
    expect(parsed.rowErrors[57]).toEqual([
      "El material no está en el BOM de esta línea; agrégalo desde el módulo de BOM.",
    ]);
  });

  test("la talla sin materiales, el permiso y el pedido cancelado van al aviso", () => {
    expect(
      parseConsumoPorTallaError(
        badRequest({ materia_prima_detalle: ["La talla 2XCH se quedaría sin materiales: todos sus consumos están en 0."] }),
        ["55"],
      ).formError,
    ).toBe("La talla 2XCH se quedaría sin materiales: todos sus consumos están en 0.");
    expect(parseConsumoPorTallaError(badRequest({ permiso: "No autorizado." }), ["55"]).formError).toMatch(
      /Producción/,
    );
    expect(
      parseConsumoPorTallaError(badRequest({ pedido: ["El pedido está cancelado."] }), ["55"]).formError,
    ).toBe("El pedido está cancelado.");
    expect(parseConsumoPorTallaError(new Error("network"), ["55"]).formError).toBe(
      "No se pudo guardar el consumo por talla.",
    );
  });
});

// Dos colores del mismo material y su fila sin color (nucleo-erp#1930): solo la
// pareja `componente` + `componente_variante` los distingue.
const shifon = (variante: number | null, color: string | null, cantidad: string): ConsumoPorTallaMaterial => ({
  componente: 55,
  componente_nombre: "SHIFON",
  componente_variante: variante,
  componente_variante_sku: color && `1SF00-${color.slice(0, 3)}`,
  componente_variante_color: color,
  unidad: 3,
  unidad_clave: "MTR",
  desperdicio: "0.00",
  cantidad_por_talla: { "901": cantidad, "902": cantidad },
});
const CON_COLOR: ConsumoPorTalla = {
  ...MATRIZ,
  tallas: [T2XCH, TM],
  materia_prima_detalle: [shifon(700, "NEGRO", "2.00"), shifon(701, "GRIS", "1.00"), shifon(null, null, "0.50")],
};
const [NEGRO, GRIS, SIN_COLOR] = CON_COLOR.materia_prima_detalle;

test.describe("el mismo material en dos colores y sin color (EC-1151)", () => {
  test("cada fila tiene su borrador: editar una no toca las otras", () => {
    const draft: ConsumoDraft = { [consumoMaterialKey(NEGRO)]: { "901": "3" } };
    expect([NEGRO, GRIS, SIN_COLOR].map((m) => cellText(draft, m, 901))).toEqual(["3", "1.00", "0.50"]);
    expect(countChanges(CON_COLOR, draft)).toBe(1);
    expect(consumoMaterialTotal(CON_COLOR, draft, NEGRO)).toBe(2 * 3 + 3 * 2);
    expect(consumoMaterialTotal(CON_COLOR, draft, GRIS)).toBe(5);
  });

  test("el PATCH lleva el componente_variante de cada fila; la de sin color no lo lleva", () => {
    const draft: ConsumoDraft = {
      [consumoMaterialKey(GRIS)]: { "902": "1.5" },
      [consumoMaterialKey(SIN_COLOR)]: { "901": "0" },
    };
    const patch = buildConsumoPatch(CON_COLOR, draft);
    expect(patch?.materia_prima_detalle).toEqual([
      { componente: 55, componente_variante: 701, cantidad_por_talla: { "902": "1.50" } },
      { componente: 55, cantidad_por_talla: { "901": "0.00" } },
    ]);
    expect(Object.keys(patch!.materia_prima_detalle[1])).not.toContain("componente_variante");
  });

  test("el error de un renglón queda en la fila de su color", () => {
    const patch = buildConsumoPatch(CON_COLOR, {
      [consumoMaterialKey(GRIS)]: { "902": "1.5" },
      [consumoMaterialKey(SIN_COLOR)]: { "901": "9" },
    })!;
    const parsed = parseConsumoPorTallaError(
      badRequest({ materia_prima_detalle: { "0": { cantidad_por_talla: ["Talla M: error A"] }, "1": { componente: ["error B"] } } }),
      patch.materia_prima_detalle.map(consumoMaterialKey),
    );
    expect(parsed.rowErrors[consumoMaterialKey(NEGRO)]).toBeUndefined();
    expect(parsed.rowErrors[consumoMaterialKey(GRIS)]).toEqual(["Talla M: error A"]);
    expect(parsed.rowErrors[consumoMaterialKey(SIN_COLOR)]).toEqual(["error B"]);
  });

  test("una talla no se queda sin materiales si le queda otro color", () => {
    const cero = (m: ConsumoPorTallaMaterial) => [consumoMaterialKey(m), { "901": "0" }] as const;
    expect(tallasSinMateriales(CON_COLOR, Object.fromEntries([cero(NEGRO), cero(GRIS)]))).toEqual([]);
    expect(
      tallasSinMateriales(CON_COLOR, Object.fromEntries([cero(NEGRO), cero(GRIS), cero(SIN_COLOR)])).map((t) => t.id),
    ).toEqual([901]);
  });
});
