import { defineServerTable } from "@/src/utils/serverTableParams";

/**
 * Contrato de "Clientes" de Mesa de Control con `GET /terceros/clientes/`, el
 * MISMO endpoint que la lista de Ventas (`customersTable`), con su propio orden
 * por columnas. Reemplaza `clientes-mesa-control/` (obsoleto desde EC-1048),
 * que servía el catálogo completo para filtrarlo en memoria.
 *
 * - Solo búsqueda y orden: el endpoint no acepta filtros y lista solo clientes
 *   activos (baja lógica), así que la tabla no ofrece ninguno.
 * - `search`: razón social, nombre, RFC, clave, correo, teléfono, celular (tal
 *   cual se guardaron) y contacto (nucleo-erp#1777).
 * - `ordering`: los campos de las columnas que el backend sabe ordenar.
 *   Contacto no tiene orden (no está en su lista blanca). Teléfono ordena por
 *   `telefono_mostrado`: el teléfono o, si está vacío, el celular, igual que la
 *   celda, con los vacíos al final en ambas direcciones (nucleo-erp#1777).
 *   Ubicación ordena por `estado`. El default es la razón social, como Ventas.
 */
export const mesaCustomersTable = defineServerTable({
  filters: {},
  search: { param: "search" },
  ordering: {
    fields: ["razon_social", "estado", "correo", "telefono_mostrado", "fecha_ultima_compra"],
    default: "razon_social",
    tiebreaker: "-id",
  },
});
