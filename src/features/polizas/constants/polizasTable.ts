import { dateParam, defineServerTable } from "@/src/utils/serverTableParams";

/**
 * Filtros del listado de pólizas en la URL, con los nombres de parámetro del
 * backend (`GET /finanzas/polizas/`). Mismo molde que `INVOICES_TABLE`: solo para
 * LEER y ESCRIBIR la URL (`useUrlFilters`), porque el endpoint devuelve un
 * arreglo plano y `DataTable` busca, ordena y pagina en memoria.
 *
 * Solo las fechas, que filtran por `fecha` con ambos extremos incluidos: una
 * póliza sin fecha no cumple ningún rango. La póliza no tiene tercero, y el
 * backend ignora `?usuario_creacion=`, así que el responsable se filtra en
 * memoria desde su encabezado.
 *
 * Una fecha inválida en la URL se trata como ausente y un rango invertido
 * descarta ambas: el backend responde `400` a los dos.
 */
export const POLIZAS_TABLE = defineServerTable({
  filters: {
    fecha_inicio: dateParam,
    fecha_fin: dateParam,
  },
  dateRanges: [{ from: "fecha_inicio", to: "fecha_fin" }],
});
