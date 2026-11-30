import { expect, test } from "@playwright/test";
import { AxiosError, type AxiosResponse } from "axios";
import { listErrorMessage } from "@/src/utils/listErrorMessage";

/** EC-1002: de dónde sale el texto de error de un listado con filtros. */

const FALLBACK = "No se pudo cargar la información.";
const message = (status: number, data: unknown) =>
  listErrorMessage(
    new AxiosError("Request failed", undefined, undefined, undefined, { status, data } as AxiosResponse),
    FALLBACK,
  );

test("un 400 por campo muestra su motivo, como texto o como lista", () => {
  expect(message(400, { fecha_fin: "No puede ser anterior a fecha_inicio." })).toBe(
    "No puede ser anterior a fecha_inicio.",
  );
  expect(message(400, { vendedor: ["Debe ser un entero válido."] })).toBe("Debe ser un entero válido.");
});

test("con la clave `error` gana ese mensaje, aunque venga después de otra", () => {
  const body = { code: "db_unavailable", error: "No se pudo consultar la base de datos." };
  for (const status of [400, 500]) expect(message(status, body)).toBe(body.error);
});

test("fuera de un 400, un texto suelto del cuerpo no se muestra", () => {
  for (const status of [403, 404, 500]) expect(message(status, { code: "x" })).toBe(FALLBACK);
});

test("un cuerpo que no es un objeto o un error sin respuesta usan el texto de respaldo", () => {
  for (const data of ["<html></html>", null, undefined]) expect(message(400, data)).toBe(FALLBACK);
  expect(listErrorMessage(null, FALLBACK)).toBe(FALLBACK);
});
