import { expect, test } from "@playwright/test";
import {
  conAlmacenPorDestino,
  type ProgramacionAvance,
} from "@/src/features/picking/utils/pickingProgramacionAvance";

const avance = (
  destino: string,
  almacen_sugerido: ProgramacionAvance["almacen_sugerido"] = null,
): ProgramacionAvance => ({
  destino,
  cantidad: 10,
  surtido: 0,
  pendiente: 10,
  excedente: 0,
  almacen_sugerido,
});

const opciones = [
  { id: 1, nombre: "APARTADOS" },
  { id: 2, nombre: "EMBARQUE" },
  { id: 3, nombre: "BORDADOS" },
];

test("el destino EMBARQUE cae al almacén EMBARQUE cuando el backend no sugiere uno (nucleo-erp#1842)", () => {
  const [embarque] = conAlmacenPorDestino([avance("EMBARQUE")], opciones);
  expect(embarque.almacen_sugerido).toEqual({ id: 2, nombre: "EMBARQUE" });
});

test("el destino APARTADO sigue cayendo a APARTADOS", () => {
  const [apartado] = conAlmacenPorDestino([avance("APARTADO")], opciones);
  expect(apartado.almacen_sugerido).toEqual({ id: 1, nombre: "APARTADOS" });
});

test("la sugerencia del backend gana si está entre las opciones", () => {
  const [embarque] = conAlmacenPorDestino([avance("EMBARQUE", { id: 2, nombre: "EMBARQUE" })], opciones);
  expect(embarque.almacen_sugerido).toEqual({ id: 2, nombre: "EMBARQUE" });
});

test("sin EMBARQUE entre las opciones no se sugiere ninguno", () => {
  const [embarque] = conAlmacenPorDestino([avance("EMBARQUE")], [{ id: 1, nombre: "APARTADOS" }]);
  expect(embarque.almacen_sugerido).toBeNull();
});
