import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import toast from "react-hot-toast";
import { toastDrfError } from "@/src/utils/toastDrfError";
import { ajustarFacturaMaquila } from "../services/actions";
import type { FacturaProveedor } from "../interfaces/supplier-invoice.interface";
import { SUPPLIER_INVOICES_LIST_KEY } from "./useSupplierInvoices";
import { supplierInvoiceDetailKey } from "./useSupplierInvoiceDetail";

export const ajustarFacturaMaquilaMutationKey = ["ajustar-factura-maquila"] as const;

/** ¿La llave es una variante del listado LIGERO (`["facturas-proveedor", "list", …]`)? */
const isLightListKey = (key: readonly unknown[]) =>
  key[0] === SUPPLIER_INVOICES_LIST_KEY[0] && key[1] === SUPPLIER_INVOICES_LIST_KEY[1];

/**
 * Escribe la factura ajustada (la respuesta COMPLETA, con partidas) donde ya
 * estaba, según la forma de cada entrada bajo `["facturas-proveedor"]`:
 *
 * - **Detalle** (`["facturas-proveedor", "detail", id]`): la respuesta tal cual
 *   (misma forma de lectura). Es la fuente del diálogo abierto.
 * - **Listado ligero** (`["facturas-proveedor", "list", …]`, EC-1015): solo los
 *   campos que la fila ligera tiene. Las partidas NO entran: la fila conserva su
 *   `num_partidas` (ajustar cambia importes, no cuántas líneas hay).
 * - **Listados completos** (el selector de partidas por recepción y el de
 *   facturas del alta de CxP): la factura completa, como antes.
 *
 * Una entrada que no trae la factura no se toca (`setQueryData` la marcaría
 * fresca sin haber cambiado nada).
 */
export const writeAdjustedSupplierInvoice = (queryClient: QueryClient, factura: FacturaProveedor) => {
  // Lo que la fila ligera tiene: todo menos las partidas.
  const ligera: Record<string, unknown> = { ...factura };
  delete ligera.factura_proveedor_detalles;
  for (const [key, data] of queryClient.getQueriesData<unknown>({ queryKey: ["facturas-proveedor"] })) {
    if (!Array.isArray(data)) continue;
    if (!data.some((row: { id?: unknown }) => row?.id === factura.id)) continue;
    const next = isLightListKey(key)
      ? data.map((row: { id?: unknown }) => (row?.id === factura.id ? { ...row, ...ligera } : row))
      : data.map((row: { id?: unknown }) => (row?.id === factura.id ? factura : row));
    queryClient.setQueryData(key, next);
  }
  if (queryClient.getQueryData(supplierInvoiceDetailKey(factura.id)) !== undefined) {
    queryClient.setQueryData(supplierInvoiceDetailKey(factura.id), factura);
  }
};

/**
 * Ajusta las líneas de una factura de maquila en Borrador (EC-919).
 *
 * La respuesta ES la factura completa (forma de lectura): se escribe en la
 * caché sin volver a pedirla (`writeAdjustedSupplierInvoice`). El detalle de la
 * SM muestra el total de sus facturas, así que se invalida.
 *
 * Un 400 por `estatus` (ya no es Borrador) o `salida_maquila`, o un 404, dicen
 * que la fila estaba vieja: se refresca el listado (y el detalle, bajo el mismo
 * prefijo).
 */
export const useAjustarFacturaMaquila = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ajustarFacturaMaquilaMutationKey,
    mutationFn: ajustarFacturaMaquila,
    onSuccess: (factura: FacturaProveedor) => {
      writeAdjustedSupplierInvoice(queryClient, factura);
      queryClient.invalidateQueries({ queryKey: ["salidas-maquila"] });
      toast.success("Factura ajustada a la del maquilero");
    },
    onError: (error) => {
      toastDrfError(error, "No se pudo ajustar la factura.");
      if (!isAxiosError(error)) return;
      const data: unknown = error.response?.data;
      const filaVieja =
        error.response?.status === 404 ||
        (error.response?.status === 400 &&
          !!data &&
          typeof data === "object" &&
          ("estatus" in data || "salida_maquila" in data));
      if (filaVieja) queryClient.invalidateQueries({ queryKey: ["facturas-proveedor"] });
    },
  });
};
