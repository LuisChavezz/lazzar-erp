import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders, type AxiosResponse } from "axios";
import { bomFieldErrors } from "@/src/features/bom/utils/bomFieldErrors";

/** EC-1153: el 400 al crear o editar una BOM, repartido por renglón. */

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
  expect(bomFieldErrors(httpError(400, { materia_prima_detalle: { "1": line } }))).toEqual(expected);
  expect(bomFieldErrors(httpError(400, { materia_prima_detalle: [{}, line] }))).toEqual(expected);
});

test("un campo sin input va al renglón; lo que no es de un renglón se queda en el toast", () => {
  expect(
    bomFieldErrors(httpError(400, { materia_prima_detalle: { "2": { componente: ["Material repetido"] } } })),
  ).toEqual({ "materia_prima_detalle.2": "Material repetido" });
  expect(bomFieldErrors(httpError(400, { materia_prima_detalle: ["Se requiere uno."] }))).toEqual({});
  expect(bomFieldErrors(httpError(500, "<html>"))).toEqual({});
  expect(bomFieldErrors(new Error("sin red"))).toEqual({});
});
