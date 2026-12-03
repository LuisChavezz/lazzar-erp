import { expect, test } from "@playwright/test";
import {
  deriveDocumentSelection,
  resolveSelectedItem,
  resolveSelectedItems,
  toggleDocumentSelection,
} from "@/src/utils/documentSelection";

/**
 * EC-1013: reglas del Paso 1 compartido de los asistentes de alta (notas de
 * crédito, CxP, pagos y cobros): lo elegido se vuelve a buscar en la lista
 * vigente, lo que ya no aparece se nombra y no se decide con una lista que no
 * cargó.
 */

interface Row {
  id: number;
  saldo: string;
}

const key = (row: Row) => row.id;

test.describe("selección del Paso 1", () => {
  test("una sola: la fila vigente, o null si ya no está", () => {
    const vigente = { id: 2, saldo: "5.00" };
    expect(resolveSelectedItem([{ id: 1, saldo: "1.00" }, vigente], 2, key)).toBe(vigente);
    expect(resolveSelectedItem([{ id: 1, saldo: "1.00" }], 2, key)).toBeNull();
    expect(resolveSelectedItem([vigente], null, key)).toBeNull();
  });

  test("varias: las vigentes en el orden de elección y las que ya no están", () => {
    const lista = [
      { id: 1, saldo: "10.00" },
      { id: 2, saldo: "20.00" },
      { id: 3, saldo: "30.00" },
    ];
    const elegidas = [
      { id: 3, saldo: "99.00" },
      { id: 9, saldo: "1.00" },
      { id: 1, saldo: "99.00" },
    ];
    const { current, gone } = resolveSelectedItems(lista, elegidas, key);
    expect(current).toEqual([lista[2], lista[0]]);
    expect(gone).toEqual([elegidas[1]]);
  });

  test("con la lista cargando o con error no hay vigentes ni desaparecidas", () => {
    const base = { items: [] as Row[], selected: [{ id: 1, saldo: "1.00" }], getKey: key };
    expect(deriveDocumentSelection({ ...base, isLoading: true, isError: false })).toEqual({
      isReady: false,
      current: [],
      gone: [],
    });
    expect(deriveDocumentSelection({ ...base, isLoading: false, isError: true }).gone).toEqual([]);
    expect(deriveDocumentSelection({ ...base, isLoading: false, isError: false }).gone).toEqual(
      base.selected,
    );
  });

  test("mientras se relee al abrir, la copia en caché no permite decidir", () => {
    const lista = [{ id: 1, saldo: "1.00" }];
    const base = { items: lista, selected: lista, getKey: key, isLoading: false, isError: false };
    expect(deriveDocumentSelection({ ...base, isRefreshing: true })).toEqual({
      isReady: false,
      current: [],
      gone: [],
    });
    expect(deriveDocumentSelection({ ...base, isRefreshing: false }).current).toEqual(lista);
  });

  test("pulsar: única reemplaza o quita; múltiple alterna al final", () => {
    const a = { id: 1, saldo: "1.00" };
    const b = { id: 2, saldo: "2.00" };
    expect(toggleDocumentSelection("single", [], a, key)).toEqual([a]);
    expect(toggleDocumentSelection("single", [a], b, key)).toEqual([b]);
    expect(toggleDocumentSelection("single", [a], { ...a }, key)).toEqual([]);
    expect(toggleDocumentSelection("multiple", [a], b, key)).toEqual([a, b]);
    expect(toggleDocumentSelection("multiple", [a, b], { ...a }, key)).toEqual([b]);
  });
});
