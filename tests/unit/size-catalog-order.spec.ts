import { expect, test } from "@playwright/test";
import { sizeRankOf, sortBySizeOrder } from "@/src/features/sizes/utils/sizeOrder";

/**
 * EC-1077: el orden de tallas del front es la posición en el catálogo completo
 * (`GET /catalogo/talla/?activo=todos`, EC-1148),
 * que el backend entrega en su orden canónico (`talla_sort_key`). Este catálogo
 * es un recorte de la respuesta real de producción (2026-12-10), en su orden:
 * letras de chica a grande, pares, impares, `UNI` y las desconocidas al final.
 */
const catalog = [
  "2XCH", "XCH", "CH", "M", "G", "XG", "2XG", "3XG", "4XG", "5XG", "6XG",
  "22", "24", "26", "28", "30", "32",
  "23", "25", "29",
  "UNI",
  "24.5", "CES",
].map((nombre, i) => ({ id: 100 + i, nombre }));
const byName = (nombre: string) => catalog.find((t) => t.nombre === nombre)!.id;
const sortNames = (names: readonly (string | null | undefined)[]) =>
  sortBySizeOrder(names.map((talla) => ({ talla })), catalog, (t) => t.talla).map((t) => t.talla);

test.describe("orden de tallas por el catálogo", () => {
  test("letras de chica a grande, no alfabético", () => {
    expect(sortNames(["XG", "CH", "6XG", "2XG", "M", "XCH", "G", "3XG", "2XCH"])).toEqual([
      "2XCH", "XCH", "CH", "M", "G", "XG", "2XG", "3XG", "6XG",
    ]);
  });

  test("numéricas: pares y luego impares, como el backend (no por valor corrido)", () => {
    expect(sortNames(["25", "30", "23", "22", "32", "28", "26", "24"])).toEqual([
      "22", "24", "26", "28", "30", "32", "23", "25",
    ]);
  });

  test("UNI después de letras y números", () => {
    expect(sortNames(["UNI", "29", "M"])).toEqual(["M", "29", "UNI"]);
  });

  test("las que el backend deja al final (24.5, CES) siguen al final, en su orden de catálogo", () => {
    expect(sortNames(["CES", "24", "24.5", "UNI", "25"])).toEqual(["24", "25", "UNI", "24.5", "CES"]);
  });

  test("fuera del catálogo, nulas y vacías al final, en su orden de llegada", () => {
    expect(sortNames(["N/A", "G", null, "XC", "CH", undefined, ""])).toEqual([
      "CH", "G", "N/A", null, "XC", undefined, "",
    ]);
  });

  test("estable: los empates conservan el orden de llegada", () => {
    const rows = [
      { id: "a", talla: "M" },
      { id: "b", talla: "CH" },
      { id: "c", talla: "M" },
      { id: "d", talla: "CH" },
    ];
    expect(sortBySizeOrder(rows, catalog, (r) => r.talla).map((r) => r.id)).toEqual(["b", "d", "a", "c"]);
  });

  test("por id de talla (renglones de pedido)", () => {
    const tallas = [{ talla: byName("2XG") }, { talla: byName("CH") }, { talla: byName("2XCH") }, { talla: 9999 }];
    expect(sortBySizeOrder(tallas, catalog, (t) => t.talla).map((t) => t.talla)).toEqual([
      byName("2XCH"), byName("CH"), byName("2XG"), 9999,
    ]);
  });

  test("llaves de un objeto JSON: JS adelanta las numéricas, el catálogo recupera el orden", () => {
    // El backend manda `{"28":…,"30":…,"23":…,"25":…}`; al parsearlo, JS
    // reordena las llaves con forma de entero de menor a mayor.
    const parsed = JSON.parse('{"28":"1","30":"1","23":"1","25":"1"}') as Record<string, string>;
    expect(Object.keys(parsed)).toEqual(["23", "25", "28", "30"]);
    expect(sortNames(Object.keys(parsed))).toEqual(["28", "30", "23", "25"]);
  });

  test("el nombre se compara sin espacios ni mayúsculas", () => {
    expect(sortNames([" g ", "ch"])).toEqual(["ch", " g "]);
  });

  test("sin catálogo conserva el orden de entrada", () => {
    expect(sortBySizeOrder(["XG", "CH", "M"], [], (t) => t)).toEqual(["XG", "CH", "M"]);
  });

  test("no modifica el arreglo recibido", () => {
    const tallas = ["G", "CH"];
    sortBySizeOrder(tallas, catalog, (t) => t);
    expect(tallas).toEqual(["G", "CH"]);
  });

  test("sizeRankOf: las desconocidas empatan en el último rango", () => {
    const rank = sizeRankOf(catalog);
    expect(rank("XCH")).toBeLessThan(rank("CH"));
    expect(rank("N/A")).toBe(rank(null));
    expect(rank(9999)).toBe(rank("N/A"));
  });

  test("EC-1148: una talla inactiva va en su posición canónica con el catálogo completo, no al final", () => {
    // `XCH` y `23` dadas de baja: `?activo=todos` las trae en su lugar; el
    // catálogo de solo activas (`useSizes`) no las trae y por eso caían al final.
    const inactivas = ["XCH", "23"];
    const soloActivas = catalog.filter((t) => !inactivas.includes(t.nombre));
    const tallas = ["25", "CH", "23", "G", "XCH", "2XCH", "22"];
    expect(sortBySizeOrder(tallas, catalog, (t) => t)).toEqual(["2XCH", "XCH", "CH", "G", "22", "23", "25"]);
    expect(sortBySizeOrder(tallas, soloActivas, (t) => t)).toEqual(["2XCH", "CH", "G", "22", "25", "23", "XCH"]);
    // También por id, como la matriz de Stock digital.
    const ids = ["CH", "XCH", "2XCH"].map(byName);
    expect(sortBySizeOrder(ids, catalog, (id) => id)).toEqual(["2XCH", "XCH", "CH"].map(byName));
  });
});
