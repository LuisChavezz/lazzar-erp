import { expect, test } from "@playwright/test";
import { satCodeTable, satCodeTableAdapter } from "@/src/features/sat/utils/satCodeTable";
import { readServerTableState, serverTableRequest } from "@/src/utils/serverTableParams";

/**
 * EC-1059: listado de claves SAT en modo servidor. El backend ya desempata por
 * código (nucleo-erp#1834); el front lo manda explícito, detrás de `descripcion`.
 */

const request = (qs: string) => {
  const query = new URLSearchParams(qs);
  return serverTableRequest(
    satCodeTable,
    readServerTableState(satCodeTable, (key) => query.get(key)),
    satCodeTableAdapter,
  );
};

test("por defecto ordena por código, sin desempate repetido", () => {
  expect(request("")).toEqual({ ordering: "codigo", limit: 20, offset: 0 });
});

test("ordenar por descripción lleva el desempate por código en ambas direcciones", () => {
  expect(request("ordering=descripcion").ordering).toBe("descripcion,codigo");
  expect(request("ordering=-descripcion").ordering).toBe("-descripcion,codigo");
});

test("una búsqueda solo de bytes NUL no envía `q`", () => {
  expect(request("q=%00%00")).not.toHaveProperty("q");
});

test("un byte NUL dentro de la búsqueda se quita antes de enviarla", () => {
  expect(request("q=cam%00isa").q).toBe("camisa");
});
