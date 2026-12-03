import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import { parseResurtidoErrors } from "@/src/features/pre-orders/utils/parseResurtidoErrors";
import type { ResurtidoDraftLine } from "@/src/features/pre-orders/utils/resurtidoDraft";

/** EC-1027: el 400 del alta de resurtido marca el renglón que falló. */

const http400 = (data: unknown) =>
  new AxiosError("Bad Request", "ERR_BAD_REQUEST", undefined, undefined, {
    status: 400,
    statusText: "Bad Request",
    data,
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

const line = (key: string): ResurtidoDraftLine => ({
  key,
  ref: { sku: key },
  nombre: "",
  detalle: "",
  codigo: key,
  unidad: "PZA",
  tipo: null,
  cantidad: "1",
});

const enviadas = [line("s:A"), line("s:B"), line("s:C")];

test("dict por índice (nucleo-erp#1601): marca solo los renglones que fallaron", () => {
  expect(
    parseResurtidoErrors(
      http400({
        lineas: {
          "2": { cantidad: ["Las piezas a fabricar van en enteros."] },
          "1": { sku: ["SKU no encontrado."] },
        },
      }),
      enviadas,
    ),
  ).toEqual({
    general: {},
    porLinea: { "s:B": "SKU no encontrado.", "s:C": "Las piezas a fabricar van en enteros." },
  });
});

test("prioridad sku → variante → producto → cantidad, y otro campo de respaldo", () => {
  expect(
    parseResurtidoErrors(
      http400({ lineas: { "0": { cantidad: ["Máximo 4 decimales."], variante: ["Variante no encontrada."] } } }),
      enviadas,
    ).porLinea,
  ).toEqual({ "s:A": "Variante no encontrada." });
  expect(
    parseResurtidoErrors(http400({ lineas: { "0": { producto_variante: ["Sin BOM."] } } }), enviadas).porLinea,
  ).toEqual({ "s:A": "Sin BOM." });
});

test("la lista vacía llega en lista y va a general.lineas", () => {
  expect(parseResurtidoErrors(http400({ lineas: ["Indica al menos un SKU."] }), enviadas)).toEqual({
    general: { lineas: "Indica al menos un SKU." },
    porLinea: {},
  });
});

test("formas de antes: lista alineada, string suelto y errores generales", () => {
  expect(
    parseResurtidoErrors(http400({ lineas: [{}, { producto: "Producto no encontrado." }] }), enviadas).porLinea,
  ).toEqual({ "s:B": "Producto no encontrado." });
  expect(
    parseResurtidoErrors(
      http400({
        lineas: "Indica al menos un SKU.",
        sucursal: "Sucursal inválida.",
        fecha_compromiso: ["La fecha compromiso no puede ser pasada."],
      }),
      enviadas,
    ),
  ).toEqual({
    general: {
      lineas: "Indica al menos un SKU.",
      sucursal: "Sucursal inválida.",
      fecha_compromiso: "La fecha compromiso no puede ser pasada.",
    },
    porLinea: {},
  });
});

test("un índice fuera de lo enviado no marca fila: su motivo va a general.lineas", () => {
  expect(parseResurtidoErrors(http400({ lineas: { "7": { sku: ["SKU no encontrado."] } } }), enviadas)).toEqual({
    general: { lineas: "SKU no encontrado." },
    porLinea: {},
  });
});

test("un error sin cuerpo no marca nada", () => {
  expect(parseResurtidoErrors(new Error("red"), enviadas)).toEqual({ general: {}, porLinea: {} });
});
