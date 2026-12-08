import { defineServerTable } from "@/src/utils/serverTableParams";

/**
 * Contrato de "Clientes" de Mesa de Control con `GET /terceros/clientes/`, el
 * MISMO endpoint que la lista de Ventas (`customersTable`), con su propio orden
 * por columnas. Reemplaza `clientes-mesa-control/` (obsoleto desde EC-1048),
 * que servía el catálogo completo para filtrarlo en memoria.
 *
 * - Solo búsqueda y orden: el endpoint no acepta filtros y lista solo clientes
 *   activos (baja lógica), así que la tabla no ofrece ninguno.
 * - `search`: razón social, nombre, RFC, clave, correo, teléfono y celular (tal
 *   cual se guardaron). NO busca por `contacto`.
 * - `ordering`: los campos de las columnas que el backend sabe ordenar.
 *   Contacto no tiene orden (no está en su lista blanca); Teléfono tampoco:
 *   la celda muestra el celular cuando no hay teléfono y el backend solo
 *   ordena por `telefono`. Ubicación ordena por `estado`. El default es la razón social, como Ventas.
 */
export const mesaCustomersTable = defineServerTable({
  filters: {},
  search: { param: "search" },
  ordering: {
    fields: ["razon_social", "estado", "correo", "fecha_ultima_compra"],
    default: "razon_social",
    tiebreaker: "-id",
  },
});
