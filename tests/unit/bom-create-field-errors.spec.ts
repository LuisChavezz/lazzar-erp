import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders, type AxiosResponse } from "axios";
import { bomCreateFieldErrors } from "@/src/features/bom/utils/bomCreateFieldErrors";

/** EC-1153: el 400 del alta de BOM, repartido por renglón con las llaves del formulario. */

const httpError = (status: number, data: unknown): AxiosError => {
  const config = { headers: new AxiosHeaders() };
  const response = { status, statusText: "", headers: {}, config, data } as AxiosResponse;
  return new AxiosError("Request failed", "ERR_BAD_REQUEST", config, undefined, response);
};

test("lee el dict por posición y la lista alineada", () => {
  const line = { componente_variante: ["No es del material."], cantidad: ["Inválida."] };
  const expected = {
    "materia_prima_detalle.1.componente_variante": "No es del material.",
    "materia_prima_detalle.1.cantidad": "Inválida.",
  };
  expect(bomCreateFieldErrors(httpError(400, { materia_prima_detalle: { "1": line } }))).toEqual(expected);
  expect(bomCreateFieldErrors(httpError(400, { materia_prima_detalle: [{}, line] }))).toEqual(expected);
});

test("un campo sin input va al renglón; lo que no es de un renglón se queda en el toast", () => {
  expect(
    bomCreateFieldErrors(httpError(400, { materia_prima_detalle: { "2": { componente: ["Material repetido"] } } })),
  ).toEqual({ "materia_prima_detalle.2": "Material repetido" });
  expect(bomCreateFieldErrors(httpError(400, { materia_prima_detalle: ["Se requiere uno."] }))).toEqual({});
  expect(bomCreateFieldErrors(httpError(500, "<html>"))).toEqual({});
  expect(bomCreateFieldErrors(new Error("sin red"))).toEqual({});
});
