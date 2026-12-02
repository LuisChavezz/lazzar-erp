import {
  dateParam,
  defineServerTable,
  positiveIdParam,
} from "@/src/utils/serverTableParams";

/**
 * Filtros del listado de conciliaciones en la URL, con los nombres de parámetro
 * del backend (`GET /finanzas/conciliaciones-bancarias/`). Mismo molde que
 * `POLIZAS_TABLE`: solo para LEER y ESCRIBIR la URL (`useUrlFilters`), porque el
 * endpoint devuelve un arreglo plano y `DataTable` busca, ordena y pagina en
 * memoria.
 *
 * - `cuenta_bancaria`: entero estricto (el backend responde `400` a otra cosa).
 * - `fecha_inicio` / `fecha_fin`: el rango filtra por TRASLAPE con el periodo
 *   de la conciliación (`fecha_final >= fecha_inicio` y `fecha_inicio <=
 *   fecha_fin`); una fecha del periodo en `null` cuenta como extremo abierto
 *   (nucleo-erp#1581). El extremo final se llama `fecha_fin`, no `fecha_final`
 *   (ese es el campo del modelo).
 *
 * La vista solo consulta con los TRES presentes: sin ellos traería todas las
 * conciliaciones de la empresa. Una fecha inválida en la URL se trata como
 * ausente y un rango invertido no se escribe, así que nunca llegan al backend,
 * que desde nucleo-erp#1580 las rechaza con `400` (`fecha_inicio`/`fecha_fin`).
 */
export const CONCILIACIONES_TABLE = defineServerTable({
  filters: {
    cuenta_bancaria: positiveIdParam,
    fecha_inicio: dateParam,
    fecha_fin: dateParam,
  },
  dateRanges: [{ from: "fecha_inicio", to: "fecha_fin" }],
});
