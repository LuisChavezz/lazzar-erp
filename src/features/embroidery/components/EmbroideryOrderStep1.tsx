"use client";

import { AxiosError } from "axios";
import { FormTextarea } from "@/src/components/FormTextarea";
import { EmbroideryPedidoPickerDialog } from "./EmbroideryPedidoPickerDialog";
import { FormSubmitButton } from "@/src/components/FormButtons";
import { Loader } from "@/src/components/Loader";
import { WorkOrderPedidoField } from "@/src/components/WorkOrderPedidoField";
import { InfoIcon, RefreshIcon, UserIcon } from "@/src/components/Icons";
import { forbiddenDetailMessage, isForbiddenError } from "@/src/utils/drfWriteErrors";
import { firstDrfFieldMessage } from "@/src/utils/firstDrfFieldMessage";
import { useEmbroideryStep1Form } from "../hooks/useEmbroideryStep1Form";
import type { CreateEmbroideryOrderFormValues } from "../schemas/embroidery-order.schema";

const CATALOG_ERROR_FALLBACK = "Vuelve a intentarlo en un momento.";

/**
 * Qué pedidos ofrece el selector, con las condiciones del
 * `GET /produccion/orden-bordado/onboarding/` (EC-566, ME-09): programados por
 * Mesa de Control a destino Bordado, con al menos una talla marcada para
 * bordado y con piezas por bordar sin asignar a otra orden. Las líneas de
 * MUESTRA sin SKU no cuentan para ese saldo (una línea de catálogo sin variante
 * sí). Sin esto, un pedido programado a otro destino (p. ej. Apartado)
 * "desaparecía" sin explicación.
 *
 * Frases sueltas para que la ayuda y el estado vacío armen cada uno su texto.
 */
const REQUISITO_PROGRAMADO =
  "Solo aparecen pedidos que Mesa de Control programó a Bordado y que tienen piezas pendientes de bordar.";
const REQUISITO_TALLAS = "Deben tener al menos una talla marcada para bordado.";
const REQUISITO_MUESTRAS = "Las muestras sin SKU no cuentan.";
const REQUISITO_ALCANCE = "También deben estar activos y ser de tus sucursales.";

/**
 * Mensaje del panel de carga fallida del catálogo. El cuerpo del backend se
 * muestra SOLO en un 400 o un 403 (el `detail` de un `PermissionDenied`: sin él,
 * el panel invitaría a reintentar algo que es un problema de permisos — mismo
 * criterio que `drfActionErrorMessage`): cualquier otro fallo —un 500 cuyo cuerpo es la página
 * HTML de depuración de Django, un 502, un error de red— cae al texto fijo. NO
 * se usa `extractErrorMessage`: su `error instanceof Error` lo satisface un
 * `AxiosError`, así que mostraría "Request failed with status code 500" en vez
 * del respaldo. Mismo criterio que `CorteMangaOrderStep1` y que
 * `parseEmbroideryOrderError` para el alta.
 */
const getCatalogErrorMessage = (error: unknown): string =>
  (isForbiddenError(error)
    ? forbiddenDetailMessage(error)
    : error instanceof AxiosError && error.response?.status === 400
      ? firstDrfFieldMessage(error)
      : undefined) ?? CATALOG_ERROR_FALLBACK;

interface EmbroideryOrderStep1Props {
  initialValues: CreateEmbroideryOrderFormValues;
  onNext: (values: CreateEmbroideryOrderFormValues) => void;
}

/**
 * Paso 1 del alta de orden de bordado: encabezado del documento.
 *
 * Este paso NO envía nada — solo valida y avanza. Con él se fueron el banner de
 * error del backend y el aviso de duplicado, que ahora viven donde ocurre el
 * único POST del flujo (`EmbroideryOrderStep2`).
 *
 * Lo que NO se muestra, a propósito:
 *  - `preview.folio_ob_sugerido`: se calcula con la sucursal por defecto del
 *    usuario, no con la del pedido, así que puede diferir del folio realmente
 *    consumido. El folio se enseña hasta que el POST responde, ya real.
 *  - Un selector de operador funcional: `usuario_asignado` es `read_only` y el
 *    service lo fija al usuario autenticado, así que se muestra en solo
 *    lectura. Un `<select>` habilitado prometería una decisión inexistente.
 */
export function EmbroideryOrderStep1({
  initialValues,
  onNext,
}: EmbroideryOrderStep1Props) {
  const {
    form,
    operadorAsignado,
    totalPedidos,
    isLoadingPedidos,
    isErrorPedidos,
    pedidosError,
    refetchPedidos,
    selectedPedido,
    selectionStatus,
    selectionError,
    selectedSaldo,
    isSelectionRetryable,
    retrySelection,
    isPickerOpen,
    setIsPickerOpen,
    handlePedidoSelect,
    getError,
    handleFormSubmit,
    clearError,
  } = useEmbroideryStep1Form({ initialValues, onNext });

  // Con un pedido ya elegido (al "Regresar" del Paso 2) el formulario se
  // muestra siempre: el conteo solo decide el aviso de "no hay pedidos".
  const hasSelection = selectionStatus !== "none";

  // ── Carga del conteo de pedidos ───────────────────────────────────────────
  if (!hasSelection && isLoadingPedidos) {
    return (
      <Loader
        title="Cargando pedidos"
        message="Consultando qué pedidos tienen prendas con bordado..."
      />
    );
  }

  if (!hasSelection && isErrorPedidos) {
    return (
      <div className="rounded-2xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-6 space-y-3 text-center">
        <p className="text-sm font-semibold text-red-600 dark:text-red-400">
          No se pudieron cargar los pedidos
        </p>
        <p className="text-xs text-red-500 dark:text-red-300">
          {getCatalogErrorMessage(pedidosError)}
        </p>
        <button
          type="button"
          onClick={() => void refetchPedidos()}
          className="inline-flex items-center gap-2 text-xs font-semibold text-red-700 dark:text-red-300 hover:underline cursor-pointer"
        >
          <RefreshIcon className="w-3.5 h-3.5" />
          Reintentar
        </button>
      </div>
    );
  }

  // Legítimamente vacío: no hay nada que dar de alta.
  if (!hasSelection && totalPedidos === 0) {
    return (
      <div className="rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-900/20 p-6 flex items-start gap-4">
        <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-500/10 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
          <InfoIcon className="w-5 h-5" />
        </div>
        <div>
          <h3 className="text-sm font-semibold text-amber-800 dark:text-amber-200">
            No hay pedidos disponibles para bordado
          </h3>
          <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">
            {[REQUISITO_PROGRAMADO, REQUISITO_TALLAS, REQUISITO_MUESTRAS, REQUISITO_ALCANCE].join(" ")}
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
    <form onSubmit={handleFormSubmit} className="w-full space-y-4">
      <fieldset className="space-y-4">
        {/* ── Pedido ─────────────────────────────────────────────────────── */}
        <WorkOrderPedidoField
          selectedPedido={selectedPedido}
          selectionStatus={selectionStatus}
          selectedSaldo={selectedSaldo}
          error={getError("pedido") ?? (selectionError ? { message: selectionError } : undefined)}
          isSelectionRetryable={isSelectionRetryable}
          onRetrySelection={() => void retrySelection()}
          onOpenPicker={() => setIsPickerOpen(true)}
          helpText={[REQUISITO_PROGRAMADO, REQUISITO_MUESTRAS].join(" ")}
        />

        {/* ── Operador asignado (solo lectura) ───────────────────────────── */}
        <div className="w-full">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider ml-1 mb-1 block">
            Operador asignado
          </span>
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 px-3 py-2">
            <UserIcon className="w-4 h-4 shrink-0 text-slate-400" />
            <span className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate">
              {operadorAsignado}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1 ml-1">
            Se asigna a quien crea la orden.
          </p>
        </div>

        {/* ── Observaciones ──────────────────────────────────────────────── */}
        <form.Field name="observaciones">
          {(field) => (
            <FormTextarea
              label="Observaciones (opcional)"
              name={field.name}
              placeholder="Notas de la orden de bordado"
              rows={2}
              value={field.state.value}
              onChange={(event) => {
                field.handleChange(event.target.value);
                clearError("observaciones");
              }}
              onBlur={field.handleBlur}
              error={getError("observaciones")}
            />
          )}
        </form.Field>
      </fieldset>

      <div className="flex items-center justify-end gap-3 pt-1">
        {/* Este botón NO crea nada: solo avanza. El aviso de permanencia (folio
            consumido, orden no editable) vive en el Paso 2, junto al botón que
            de verdad la crea. */}
        <FormSubmitButton disabled={selectionStatus === "loading"}>Continuar</FormSubmitButton>
      </div>
    </form>

    {/* Fuera del `<form>`: los eventos del portal no deben llegar a él. */}
    <EmbroideryPedidoPickerDialog
      open={isPickerOpen}
      onOpenChange={setIsPickerOpen}
      selected={selectedPedido}
      onSelect={handlePedidoSelect}
    />
    </>
  );
}
