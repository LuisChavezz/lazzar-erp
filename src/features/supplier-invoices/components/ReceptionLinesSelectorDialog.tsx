"use client";

import { MainDialog } from "@/src/components/MainDialog";
import { MultiSelectPickerDialogContent } from "@/src/components/MultiSelectPickerDialogContent";
import { formatExactQuantityValue, formatMoneyValueOrDash } from "@/src/utils/formatCurrency";
import { usePurchaseOrder } from "@/src/features/purchase-orders/hooks/usePurchaseOrder";
import { unitsToQty } from "../schemas/supplier-invoice.schema";
import {
  sumarFacturadoPorRecepcionDetalle,
  useSupplierInvoicesByRecepcion,
} from "../hooks/useSupplierInvoicesByRecepcion";
import {
  buildReceptionLineOptions,
  recepcionesFacturables,
  type ReceptionLineOption,
} from "../utils/receptionLineOptions";
import { describeVariant } from "@/src/utils/variantLabel";

/**
 * Producto con color y talla: dos partidas del mismo producto ya no se ven
 * iguales en el selector, y se pueden buscar por color o talla (EC-1088).
 */
const partidaNombre = ({ recepcionDetalle, ocDetalle }: ReceptionLineOption) =>
  describeVariant({
    nombre: recepcionDetalle.producto_nombre || ocDetalle.producto_nombre,
    color: recepcionDetalle.producto_variante_color ?? ocDetalle.producto_variante_color,
    talla: recepcionDetalle.producto_variante_talla ?? ocDetalle.producto_variante_talla,
  });

interface ReceptionLinesSelectorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ocId: number;
  recepcionId: number;
  /** Código ISO de la moneda de la OC, para formatear precios. */
  monedaCodigo: string;
  /** `recepcion_detalle` que la factura ya tiene: se excluyen de la lista. */
  alreadySelectedIds: number[];
  onConfirm: (options: ReceptionLineOption[]) => void;
}

function ReceptionLinesSelectorContent({
  ocId,
  recepcionId,
  monedaCodigo,
  alreadySelectedIds,
  onConfirm,
  onCancel,
}: Omit<ReceptionLinesSelectorDialogProps, "open" | "onOpenChange"> & {
  onCancel: () => void;
}) {
  const oc = usePurchaseOrder(ocId > 0 ? ocId : null);
  // Lo ya facturado de esta recepción, para el tope de doble facturación. Es un
  // bloqueo SUAVE: ver `useSupplierInvoicesByRecepcion`.
  const facturas = useSupplierInvoicesByRecepcion(recepcionId);

  // Lo ya facturado se REFRESCA en segundo plano (p. ej. al reabrir el selector
  // después del alta de otra factura de esta recepción, que invalidó la consulta).
  // Mientras tanto la caché es la anterior: sembrar una partida con ella dejaría
  // el tope contra un "ya facturado" viejo y permitiría facturar de más. Se trata
  // como carga —solo la consulta por recepción, que es la que alimenta el tope—
  // y la lista no se ofrece hasta que llega la respuesta fresca. Con la caché al
  // día no hay refetch y el selector abre igual que antes.
  const refrescandoFacturado = facturas.isFetching && !facturas.isLoading;
  const isLoading = oc.isLoading || facturas.isLoading || refrescandoFacturado;
  // Si la consulta de facturas falla NO se ofrece nada: sin ella el tope sería
  // "todo lo recibido", y eso es justamente la doble facturación que se quiere
  // evitar. Mejor un error visible que un tope falso.
  const isError = oc.isInitialError || oc.isUnavailable || facturas.isError;

  // La recepción se busca entre las FACTURABLES, con la misma regla que el
  // selector de recepciones: si pasó a borrador o se canceló después de elegirla,
  // ya no ofrece partidas.
  const recepcion = oc.purchaseOrder
    ? recepcionesFacturables(oc.purchaseOrder).facturables.find((r) => r.id === recepcionId)
    : undefined;
  const recepcionNoFacturable =
    !recepcion && Boolean(oc.purchaseOrder?.recepciones.some((r) => r.id === recepcionId));
  const opciones =
    oc.purchaseOrder && recepcion
      ? buildReceptionLineOptions(
          oc.purchaseOrder,
          recepcion,
          sumarFacturadoPorRecepcionDetalle(facturas.facturas),
        )
      : { disponibles: [], agotadas: 0, noVinculables: 0 };

  const items = opciones.disponibles.filter(
    (option) => !alreadySelectedIds.includes(option.recepcionDetalle.id),
  );


  const avisos: string[] = [];
  if (opciones.agotadas > 0) {
    avisos.push(
      `${opciones.agotadas} ${opciones.agotadas === 1 ? "partida ya está facturada" : "partidas ya están facturadas"} por completo`,
    );
  }
  if (opciones.noVinculables > 0) {
    avisos.push(
      `${opciones.noVinculables} ${opciones.noVinculables === 1 ? "partida no corresponde" : "partidas no corresponden"} a un renglón de la orden de compra`,
    );
  }

  return (
    <MultiSelectPickerDialogContent<ReceptionLineOption>
      title="Seleccionar Partidas de la Recepción"
      subtitle={
        avisos.length > 0
          ? `Solo partidas con cantidad por facturar. ${avisos.join("; ")}.`
          : "Solo partidas con cantidad por facturar"
      }
      statusColor="indigo"
      // Sin ítems durante el refresco: "Confirmar selección" reconstruye la
      // selección desde `items`, y así una partida marcada antes de que empezara
      // no puede confirmarse con la caché vieja. Al llegar la respuesta vuelve con
      // los valores frescos y la selección tentativa se conserva.
      items={refrescandoFacturado ? [] : items}
      isLoading={isLoading}
      isError={isError}
      loadingTitle={refrescandoFacturado ? "Actualizando partidas" : "Cargando partidas"}
      loadingMessage={
        refrescandoFacturado
          ? "Actualizando lo ya facturado de esta recepción antes de ofrecer sus partidas..."
          : "Obteniendo lo recibido y lo ya facturado..."
      }
      errorMessage="No se pudo calcular lo ya facturado de esta recepción. Intenta de nuevo."
      searchPlaceholder="Buscar por producto..."
      filterPredicate={(option, term) =>
        `${partidaNombre(option)} ${option.ocDetalle.descripcion ?? ""}`
          .toLowerCase()
          .includes(term)
      }
      getKey={(option) => option.recepcionDetalle.id}
      emptyMessage={
        recepcionNoFacturable
          ? "La recepción elegida ya no es facturable (está en borrador o cancelada). Elige otra recepción."
          : alreadySelectedIds.length > 0
          ? "Ya agregaste todas las partidas disponibles de esta recepción."
          : "Esta recepción no tiene partidas por facturar."
      }
      noResultsMessage="No se encontraron partidas"
      countLabel={{ singular: "partida seleccionada", plural: "partidas seleccionadas" }}
      renderContent={(option) => (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p
              className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate"
              title={partidaNombre(option)}
            >
              {partidaNombre(option)}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Recibido {formatExactQuantityValue(unitsToQty(option.recibidaUnits))}
              {option.facturadaUnits > 0 &&
                ` · Ya facturado ${formatExactQuantityValue(unitsToQty(option.facturadaUnits))}`}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-[11px] text-slate-400 dark:text-slate-500">Por facturar</p>
            <p className="text-sm font-bold tabular-nums text-slate-800 dark:text-white">
              {formatExactQuantityValue(unitsToQty(option.disponibleUnits))}
            </p>
            <p className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
              {/* Sin `precio` la llave no llega (rol sin visibilidad financiera). */}
              {option.ocDetalle.precio !== undefined
                ? `${formatMoneyValueOrDash(option.ocDetalle.precio, monedaCodigo)} c/u`
                : "Precio no visible"}
            </p>
          </div>
        </div>
      )}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

/**
 * ReceptionLinesSelectorDialog — partidas de la factura.
 *
 * Selector MÚLTIPLE sobre las partidas de la recepción elegida, cada una cruzada
 * con su renglón de OC (de ahí salen `oc_detalle` y el precio) y descontada de lo
 * ya facturado (ver `buildReceptionLineOptions`). Entrega las opciones completas
 * para que el formulario siembre cada renglón sin volver a buscar nada.
 */
export function ReceptionLinesSelectorDialog({
  open,
  onOpenChange,
  ...rest
}: ReceptionLinesSelectorDialogProps) {
  return (
    <MainDialog
      open={open}
      onOpenChange={onOpenChange}
      title=""
      maxWidth="680px"
      showCloseButton={false}
    >
      {open && (
        <ReceptionLinesSelectorContent
          {...rest}
          onConfirm={(options) => {
            rest.onConfirm(options);
            onOpenChange(false);
          }}
          onCancel={() => onOpenChange(false)}
        />
      )}
    </MainDialog>
  );
}
