import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { patchCachedRowById } from "@/src/utils/cachedRows";
import { updateSupplierInvoice } from "../services/actions";
import type { FacturaProveedorBase } from "../interfaces/supplier-invoice.interface";
import { supplierInvoiceDetailKey } from "./useSupplierInvoiceDetail";
import { toastIdBloqueoRegistro } from "../schemas/supplier-invoice.schema";
import {
  parseSupplierInvoiceError,
  supplierInvoiceErrorToastMessage,
  type ParsedSupplierInvoiceError,
} from "../utils/parseSupplierInvoiceError";
import { invalidateSupplierInvoiceQueries } from "./invalidateSupplierInvoiceQueries";

const FALLBACK = "Error al actualizar la factura de proveedor";

/** Sin respuesta legible: el PATCH pudo haberse aplicado. */
const UNKNOWN_OUTCOME = "Los cambios pudieron haberse guardado: revisa la factura antes de volver a intentarlo.";

/**
 * Llave de la mutación. La usa `SupplierInvoiceList` para saber si hay una
 * EDICIÓN en vuelo de una factura sin confundirla con otras mutaciones cuyas
 * variables también traen `id` (p. ej. la descarga del documento fusionado).
 */
export const updateSupplierInvoiceMutationKey = ["update-supplier-invoice"] as const;

/**
 * Escribe el `estatus` que respondió la escritura en cada variante del listado
 * bajo `["facturas-proveedor"]` (ligeras y completas, `patchCachedRowById`) y en
 * el detalle, si está en caché (EC-927). Solo el estatus: nunca importes ni el
 * resto de la respuesta. Best-effort: sin `estatus` en la respuesta no escribe.
 */
export const writeSupplierInvoiceStatus = async (
  queryClient: QueryClient,
  factura: Partial<Pick<FacturaProveedorBase, "id" | "estatus">>,
) => {
  const { id, estatus } = factura;
  if (estatus === undefined) return;
  await patchCachedRowById<{ estatus?: string }>(queryClient, ["facturas-proveedor"], id, (row) => ({
    ...row,
    estatus,
  }));
  if (typeof id !== "number") return;
  queryClient.setQueryData<object>(supplierInvoiceDetailKey(id), (old) => (old ? { ...old, estatus } : old));
};

/**
 * Mutación de actualización PARCIAL (`PATCH`) de una factura de proveedor.
 *
 * Genérica a propósito: recibe `{ id, payload }` con cualquier
 * `UpdateFacturaProveedorPayload`, así que sirve igual a la edición de cabecera
 * de un borrador que a una futura acción de fila "Registrar"
 * (`{ estatus: "Registrada" }`) sin cambiar el hook. `onServerError` es opcional
 * por lo mismo: una acción de fila no tiene formulario donde repartir el error y
 * se queda con el toast.
 *
 * No es optimista: registrar genera una CxP y el backend puede rechazarlo por
 * reglas de negocio reales; pintar la factura como registrada antes de saberlo
 * afirmaría un documento contable que no existe.
 */
export const useUpdateSupplierInvoice = (
  onServerError?: (parsed: ParsedSupplierInvoiceError) => void,
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: updateSupplierInvoiceMutationKey,
    mutationFn: updateSupplierInvoice,
    // Devuelve la promesa del refetch: `mutateAsync` no resuelve hasta que el
    // listado ya muestra el estatus nuevo, así que el diálogo de confirmación de
    // una acción de fila se cierra sobre datos frescos.
    onSuccess: async (factura, variables) => {
      const etiqueta = factura.folio || `#${factura.id}`;
      const pedido = variables.payload.estatus;
      // Cualquier escritura exitosa de esta factura —también "Guardar cambios" de
      // un borrador— deja viejo el aviso de "no se puede registrar" de un intento
      // anterior (p. ej. se capturó la fecha que faltaba). Se retira AQUÍ, junto
      // al toast de éxito, y no al terminar `mutateAsync`: eso espera el refetch
      // y los dos avisos contradictorios convivirían mientras tanto. Solo ese id;
      // el de éxito tiene el suyo.
      toast.dismiss(toastIdBloqueoRegistro(factura.id));
      toast.success(
        pedido === "Registrada" && factura.estatus === "Registrada"
          ? `Factura ${etiqueta} registrada: se generó su cuenta por pagar`
          : `Factura ${etiqueta} actualizada`,
      );
      // EC-927: el estatus de la respuesta va a las filas y al detalle ANTES de
      // releer, para que un refetch fallido no deje la fila ofreciendo
      // "Registrar" otra vez.
      await writeSupplierInvoiceStatus(queryClient, factura);
      return invalidateSupplierInvoiceQueries(queryClient, factura);
    },
    // Un rechazo casi siempre significa que la fila del listado estaba VIEJA (p. ej.
    // otra persona canceló la factura y el backend responde 400 porque la
    // cancelación es definitiva). El toast da el motivo del backend y el refetch
    // pinta el estatus real, para que la acción no se quede ofrecida sobre un dato
    // falso. Se devuelve la promesa, igual que en el éxito: el diálogo de la acción
    // de fila se cierra sobre datos frescos.
    onError: (error) => {
      const parsed = parseSupplierInvoiceError(error, `${FALLBACK}.`, UNKNOWN_OUTCOME);
      onServerError?.(parsed);
      toast.error(supplierInvoiceErrorToastMessage(parsed, FALLBACK));
      return queryClient.invalidateQueries({ queryKey: ["facturas-proveedor"] });
    },
  });
};
