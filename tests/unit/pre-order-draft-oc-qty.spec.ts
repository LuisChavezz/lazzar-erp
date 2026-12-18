import { expect, test } from "@playwright/test";
import { draftOcQtyOf, sumDraftOcQty } from "@/src/features/pre-orders/utils/draftOcQty";

/** EC-1151: lo que ya está en OC en borrador se resta del material de SU color. */
const linea = (producto_id: number, producto_variante_id: number | null, cantidad: number) => ({
  producto_id,
  producto_variante_id,
  cantidad,
});
const fila = (producto_id: number, producto_variante_id: number | null) => ({ producto_id, producto_variante_id });
const NEGRO = fila(5, 700);
const GRIS = fila(5, 701);
const SIN_COLOR = fila(5, null);

test("cada color cuenta solo sus borradores; la fila sin color, solo los que no llevan variante", () => {
  const qty = sumDraftOcQty([
    { detalles: [linea(5, 700, 10), linea(5, null, 3)] },
    { detalles: [linea(5, 700, 2), linea(8, null, 7)] },
  ]);
  expect(draftOcQtyOf(qty, NEGRO)).toBe(12);
  expect(draftOcQtyOf(qty, GRIS)).toBe(0);
  expect(draftOcQtyOf(qty, SIN_COLOR)).toBe(3);
  // Ningún borrador se resta dos veces: lo repartido suma lo capturado.
  const repartido = [NEGRO, GRIS, SIN_COLOR, fila(8, null)].reduce((sum, m) => sum + draftOcQtyOf(qty, m), 0);
  expect(repartido).toBe(22);
});

test("un borrador con color no cubre la fila sin color, ni al revés", () => {
  expect(draftOcQtyOf(sumDraftOcQty([{ detalles: [linea(5, 700, 10)] }]), SIN_COLOR)).toBe(0);
  expect(draftOcQtyOf(sumDraftOcQty([{ detalles: [linea(5, null, 10)] }]), NEGRO)).toBe(0);
});

test("sin colores suma por producto, como antes; sin OC o sin renglones es 0", () => {
  const qty = sumDraftOcQty([{ detalles: [linea(5, null, 4), linea(5, null, 6)] }, { detalles: null }, {}]);
  expect(draftOcQtyOf(qty, SIN_COLOR)).toBe(10);
  expect(draftOcQtyOf(sumDraftOcQty([]), SIN_COLOR)).toBe(0);
});
