import { expect, test } from "@playwright/test";
import {
  WHOLE_PIECES_MESSAGE,
  isQuantityOverMax,
  quantityIssue,
  quantityOverMaxMessage,
  readQuantityInput,
} from "@/src/utils/quantityInput";

/**
 * EC-1087: un campo de piezas enteras no convierte un decimal en otro entero
 * ("1" "." "5" terminaba en 15) ni topa al máximo en silencio.
 */

test("piezas enteras: un decimal se rechaza, no cuenta y se sigue mostrando tal cual", () => {
  expect(readQuantityInput("1.", { decimalPlaces: 0, max: 10 })).toEqual({
    value: "",
    notice: WHOLE_PIECES_MESSAGE,
    rejectedText: "1.",
  });
  // "1" "." "5": sigue rechazado como "1.5", nunca 15.
  expect(readQuantityInput("1.5", { decimalPlaces: 0, max: 10 })).toEqual({
    value: "",
    notice: WHOLE_PIECES_MESSAGE,
    rejectedText: "1.5",
  });
  expect(readQuantityInput("1,5", { decimalPlaces: 0 }).rejectedText).toBe("1,5");
});

test("por encima del máximo: NO se ajusta; queda lo tecleado con aviso del máximo", () => {
  expect(readQuantityInput("15", { decimalPlaces: 0, max: 10 })).toEqual({
    value: "15",
    notice: quantityOverMaxMessage(10),
  });
  expect(quantityOverMaxMessage(10)).toBe("El máximo es 10: corrige la cantidad para continuar.");
});

test("isQuantityOverMax: solo una cantidad numérica mayor al máximo", () => {
  expect(isQuantityOverMax("15", 10)).toBe(true);
  expect(isQuantityOverMax("10", 10)).toBe(false);
  expect(isQuantityOverMax("", 10)).toBe(false);
  expect(isQuantityOverMax("1", 0)).toBe(true);
});

test("valores válidos pasan sin aviso; vacío limpia", () => {
  expect(readQuantityInput("7", { decimalPlaces: 0, max: 10 })).toEqual({ value: "7", notice: null });
  expect(readQuantityInput("", { decimalPlaces: 0, max: 10 })).toEqual({ value: "", notice: null });
  expect(readQuantityInput("1.25", { decimalPlaces: 4, max: 10 })).toEqual({ value: "1.25", notice: null });
});

test("quantityIssue: la regla única del campo y de los bloqueos de surtido y factura (EC-1087)", () => {
  // Un decimal rechazado llega al consumidor tal cual ("1.5") y bloquea continuar.
  expect(quantityIssue("1.5", { decimalPlaces: 0, max: 10 })).toBe(WHOLE_PIECES_MESSAGE);
  expect(quantityIssue("1.", { decimalPlaces: 0, max: 10 })).toBe(WHOLE_PIECES_MESSAGE);
  expect(quantityIssue("15", { decimalPlaces: 0, max: 10 })).toBe(quantityOverMaxMessage(10));
  expect(quantityIssue("3", { decimalPlaces: 0, max: 10 })).toBeNull();
  expect(quantityIssue("", { decimalPlaces: 0, max: 10 })).toBeNull();
  // Con decimales permitidos, el punto no es un problema.
  expect(quantityIssue("1.5", { decimalPlaces: 4, max: 10 })).toBeNull();
});
