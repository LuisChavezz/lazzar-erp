"use client";

/**
 * PurchaseOrderEditStepManager
 *
 * ── Decisión arquitectónica: Opción B (flujo de edición separado) ──────────
 *
 * Se optó por un flujo de edición DEDICADO en lugar de extender el wizard de
 * creación con un prop `mode`, porque las semánticas del API divergen:
 *
 *   • Creación (onboarding): 2 POST secuenciales (encabezados → detalles),
 *       ambos dentro del Step 2. La confirmación (`aceptar`) ya no vive aquí:
 *       ocurre después, desde la acción "Confirmar" del listado.
 *   • Edición: un `PUT /compras/ordenes/{pk}/` con encabezado + `detalles`
 *       (`UpdatePurchaseOrderBody`), reflejando la forma del alta.
 *
 * El wizard de edición tiene 2 pasos que reflejan los del alta:
 *   1. Datos generales (encabezado)
 *   2. Agregar productos — pre-poblado con los renglones existentes de la orden
 *      (cada `detalle` expone `producto_id` y, si se compró por SKU,
 *      `producto_variante_id`, obtenidos vía GET de la orden) y, al guardar,
 *      arma el body (encabezado + `detalles`) y envía el PUT.
 *
 * Reutilizar el wizard de creación habría requerido condicionales de `mode`
 * invasivos en pasos cuya semántica difiere por completo.
 *
 * Las primitivas compartidas (StepProgressBar, formularios) sí se reutilizan.
 */

import { useCallback, useState } from "react";
import { usePrefetchQuery } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { readFailedAfterMount } from "@/src/utils/documentSelection";
import { StepProgressBar } from "@/src/components/StepProgressBar";
import { pedidoSearchQueryOptions } from "@/src/features/orders/hooks/usePedidoSearch";
import { LINKABLE_PEDIDO_ESTATUS } from "../constants/linkablePedidos";
import type {
  PurchaseOrder,
  PurchaseOrderDetail,
} from "../interfaces/purchase-order.interface";
import type { PurchaseOrderEditHeader } from "../schemas/purchase-order-edit.schema";
import {
  PURCHASE_ORDER_WIZARD_STEPS as STEPS,
  PURCHASE_ORDER_WIZARD_STEP_LABELS as STEP_LABELS,
  type PurchaseOrderWizardStep as EditStep,
} from "../constants/purchaseOrderWizardSteps";
import { usePurchaseOrderOnboardingData } from "../hooks/usePurchaseOrderOnboardingData";
import { linesStateFrom, usePurchaseOrderLines } from "../hooks/usePurchaseOrderLines";
import { seedFromDetalles } from "../utils/purchaseOrderLines";
import { purchaseOrderQueryOptions } from "../hooks/usePurchaseOrder";
import { canSeeAmounts } from "../utils/purchaseOrderFinance";
import { PURCHASE_ORDER_STATUS } from "../constants/purchaseOrderStatus";
import { PurchaseOrderEditStep1 } from "./PurchaseOrderEditStep1";
import { PurchaseOrderEditStep2 } from "./PurchaseOrderEditStep2";
import type { PurchaseOrderHeaderFieldErrors } from "../utils/purchaseOrderHeaderErrors";
import { onboardingLoadErrorMessage } from "../utils/onboardingLoadError";
import { isNotFoundOrForbiddenError } from "@/src/utils/drfWriteErrors";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { usePedidoSelectionMemory } from "../hooks/usePedidoSelectionMemory";

interface PurchaseOrderEditStepManagerProps {
  /** Orden a editar. */
  initialData: PurchaseOrder;
  /** Cierra el diálogo (tras guardar o al cancelar). */
  onClose?: () => void;
}

export function PurchaseOrderEditStepManager({
  initialData,
  onClose,
}: PurchaseOrderEditStepManagerProps) {
  const [currentStep, setCurrentStep] = useState<EditStep>(STEPS[0]);
  const [header, setHeader] = useState<PurchaseOrderEditHeader | null>(null);
  // Errores por campo con los que el backend rechazó el PUT: el Step 1 los
  // muestra bajo su campo al volver a él.
  const [headerErrors, setHeaderErrors] = useState<PurchaseOrderHeaderFieldErrors>({});

  // Catálogos (sucursales, monedas, proveedores, productos) para los pasos.
  const {
    onboardingData,
    isLoading: isOnboardingLoading,
    isInitialError: isOnboardingError,
    error: onboardingError,
  } = usePurchaseOrderOnboardingData();

  // Pedidos que el Step 1 ofrece para ligar (`PurchaseOrderPedidosField`, que
  // en edición se monta siempre). No dependen del onboarding ni del detalle,
  // pero el campo solo se monta cuando ambos ya llegaron: sin este prefetch,
  // `/ventas/pedidos/` salía DESPUÉS de esa espera, en cadena (EC-695). Es la
  // MISMA consulta que el campo hace al montarse (búsqueda vacía entre los
  // pedidos que se pueden ligar), así que encuentra la respuesta (o la
  // petición en vuelo) en la caché.
  usePrefetchQuery(pedidoSearchQueryOptions({ q: "", estatus: LINKABLE_PEDIDO_ESTATUS }));

  // Detalle de la orden — aporta los renglones existentes (con `producto_id`)
  // para sembrar el paso de productos, y el `estatus` que decide el aviso de
  // "orden autorizada".
  //
  // Se lee SIEMPRE fresco al abrir (`refetchOnMount: "always"`) y el wizard no
  // se pinta hasta que esa lectura termina (`isFetchedAfterMount`): con los
  // defaults de `usePurchaseOrder` se serviría la copia en caché (hasta 15 min)
  // y, si otro usuario confirmó la orden, se editaría una AUTORIZADA sin el
  // aviso. Mismas opciones de query que `usePurchaseOrder` (misma llave, así
  // que la caché se comparte); solo cambia el refetch al montar, aquí.
  //
  // Pasa por `useGuardedQuery`: la lectura al abrir que falla cuenta como error
  // aunque haya copia en caché (`readFailedAfterMount`), pero solo mientras no
  // hay foto; un refetch fallido DESPUÉS de la foto conserva el asistente y lo
  // capturado, y avisa por toast. Un 404/403 es definitivo en cualquier momento
  // (`isDefinitiveError`): la orden se eliminó o ya no es visible.
  const detailQuery = useGuardedQuery<PurchaseOrderDetail>(
    {
      ...purchaseOrderQueryOptions(initialData.id),
      refetchOnMount: "always",
      // Un 4xx que no es definitivo (p. ej. un 400) tampoco se reintenta.
      retry: retryUnlessClientError,
    },
    {
      // Mismo `toastId` y texto que `usePurchaseOrder` (misma llave): con la
      // página y este diálogo montados, un fallo da UN solo toast.
      toastId: "purchase-order-refetch-error",
      errorMessage: "No se pudo actualizar la orden de compra. Mostrando datos anteriores.",
      isDefinitiveError: isNotFoundOrForbiddenError,
    },
  );
  const { data: detail, isFetchedAfterMount: isDetailFresh, error: detailError } = detailQuery;
  // La lectura de ESTA apertura falló (aunque la caché tenga una copia).
  const freshReadFailed = detailQuery.isInitialError || readFailedAfterMount(detailQuery);

  // Foto del detalle tomada UNA vez, en cuanto llega la lectura fresca. Siembra
  // el encabezado (Step 1) y los renglones (Step 2) y es la `fecha_vencimiento`
  // "guardada" contra la que compara la regla de fechas: un refetch posterior
  // con el diálogo abierto (p. ej. una invalidación de `["purchase-orders"]`)
  // no debe mover ni lo sembrado ni esa referencia a media edición. El diálogo
  // desmonta su contenido al cerrarse, así que cada apertura toma una foto
  // nueva, siempre después del `refetchOnMount: "always"`.
  const [snapshot, setSnapshot] = useState<PurchaseOrderDetail | null>(null);

  // Renglones del Step 2, sembrados con los de la foto. Viven aquí (no en el
  // Step 2) para que el Step 1 sepa si hay alguno y pueda descartarlos al
  // cambiar el tipo de compra. `linesResets` cuenta esos descartes: con uno o
  // más, los guardados salen también de la vista, y como `key` del Step 2 lo
  // remonta para que no conserve la búsqueda ni la vista "solo seleccionados"
  // de los renglones descartados.
  const lines = usePurchaseOrderLines();
  // Folio y cliente de los pedidos marcados en el Step 1: aquí y no en el
  // campo, que se desmonta al pasar al Step 2.
  const pedidoSelection = usePedidoSelectionMemory();
  const [linesResets, setLinesResets] = useState(0);

  // Solo con la lectura de ESTA apertura: si falló, `detail` es la copia en caché.
  if (snapshot === null && isDetailFresh && detail && !freshReadFailed) {
    setSnapshot(detail);
    lines.reset(linesStateFrom(seedFromDetalles(detail.detalles)));
  }

  /** Step 1 validó el encabezado: lo guardamos y avanzamos a productos. */
  const handleStep1Success = useCallback(
    (nextHeader: PurchaseOrderEditHeader) => {
      setHeader(nextHeader);
      setHeaderErrors({});
      setCurrentStep("step-2");
    },
    [],
  );

  /** Step 2 guardó (PUT) exitosamente — paso final del wizard. */
  const handleStep2Success = () => onClose?.();

  /**
   * El backend rechazó el PUT porque la orden ya no puede editarse (se canceló,
   * recibió o facturó en otro lado, o se eliminó): reintentar no sirve, así que
   * se cierra. El toast con el motivo y el refetch de la fila (que la actualiza
   * o, si se eliminó, la quita) los hace `useUpdatePurchaseOrder`.
   * Cualquier otro error deja el diálogo abierto con los cambios.
   */
  const handleOrderNoLongerEditable = () => onClose?.();

  /** El PUT se rechazó por campos del encabezado: se corrigen en el Step 1. */
  const handleHeaderFieldErrors = (errors: PurchaseOrderHeaderFieldErrors) => {
    setHeaderErrors(errors);
    setCurrentStep("step-1");
  };

  /** El Step 1 cambió MP↔PT con renglones capturados y el usuario lo confirmó. */
  const handleClearLines = () => {
    lines.clear();
    setLinesResets((n) => n + 1);
  };

  // Renglones guardados de la orden, conservando `precio`, `descripcion` y la
  // variante reales (ver `lineFromDetalle`). El Step 2 los mantiene a la vista
  // aunque se desmarquen, salvo que se hayan descartado al cambiar el tipo.
  const seedLines =
    linesResets > 0 ? [] : seedFromDetalles(snapshot?.detalles ?? []).map((s) => s.line);

  // Otro usuario (o esta misma sesión en otra pestaña o acción) cambió la orden
  // mientras se editaba: un refetch trae un `updated_at` distinto al de la
  // foto. No se reemplaza lo capturado en silencio, solo se avisa, para que se
  // decida recargar antes de guardar; guardar sigue permitido.
  const isOutOfSync =
    snapshot !== null && detail !== undefined && detail.updated_at !== snapshot.updated_at;

  // Hasta que la lectura fresca del detalle termina (con éxito o con error) se
  // muestra el estado de carga, aunque haya una copia en caché.
  const isLoading = isOnboardingLoading || !isDetailFresh;
  // Un 404/403 del detalle es definitivo: la orden se eliminó o el usuario ya
  // no puede verla, así que el aviso no invita a reintentar. El error de los
  // catálogos (onboarding) tiene su propio mensaje (`onboardingLoadErrorMessage`).
  const isOrderGone = !isOnboardingError && detailQuery.isDefinitiveError;
  // Otro fallo del detalle solo cuenta antes de la foto (la lectura al abrir).
  const isDetailError = snapshot === null && freshReadFailed;
  const isError = isOnboardingError || isOrderGone || isDetailError;
  let errorTitle = "Error al cargar los datos de la orden";
  let errorMessage: string;
  if (isOnboardingError) {
    errorMessage = onboardingLoadErrorMessage(onboardingError);
  } else if (isOrderGone) {
    errorTitle = "La orden de compra no está disponible";
    errorMessage = "Se eliminó o ya no tienes acceso a ella. Cierra esta ventana y actualiza el listado.";
  } else {
    errorMessage = extractErrorMessage(detailError, "Intenta de nuevo en unos momentos.");
  }

  // ── Carga de catálogos y detalle ────────────────────────────────────────
  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-sky-600" />
        <span className="ml-3 text-sm text-slate-500">
          Cargando datos de la orden...
        </span>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-6 text-center">
        <p className="text-sm font-semibold text-red-600 dark:text-red-400">
          {errorTitle}
        </p>
        <p className="text-xs text-red-500 dark:text-red-300 mt-1">
          {errorMessage}
        </p>
      </div>
    );
  }

  if (!onboardingData || !detail || !snapshot) {
    return null;
  }

  // Bloqueo por visibilidad de importes. El detalle (`detail`) ya viene
  // filtrado por rol: si faltan los importes de cabecera, también faltan los
  // `precio` de cada renglón, y dejar avanzar el wizard haría que el PUT
  // guardara precios vacíos, PISANDO los reales. Se corta con un estado de
  // error en vez de mostrar el formulario. (Esta es la guarda que en el
  // listado sería código muerto: `PurchaseOrderColumns` trabaja con la fila
  // sin filtrar.)
  if (!canSeeAmounts(detail)) {
    return (
      <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 p-6 text-center">
        <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">
          No puedes editar esta orden
        </p>
        <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
          No tienes acceso a los importes de la orden. Editarla sin ellos
          borraría los precios registrados, así que la edición está
          deshabilitada para tu rol.
        </p>
      </div>
    );
  }

  // Editar una AUTORIZADA la regresa a pendiente (el PUT siempre fija estatus
  // 2 y conserva el folio). Se lee de `detail`, consultado al abrir el wizard
  // (ver `refetchOnMount` arriba), y no de la fila del listado, que podría
  // estar vieja. Vive aquí, en el manager, para
  // que se vea en AMBOS pasos. Siempre se muestra en estatus 3: no hay registro
  // de envío al proveedor que permita condicionar la segunda frase.
  const isAuthorized = detail.estatus === PURCHASE_ORDER_STATUS.AUTORIZADA;

  // Con folio, `tipo_compra` no puede cambiar (decide la serie del folio): se
  // decide UNA vez, sobre la foto, para el select del Step 1 y el PUT del
  // Step 2.
  const isTipoCompraLocked = Boolean(snapshot.folio);

  return (
    <div className="w-full space-y-6">
      <StepProgressBar
        steps={STEPS}
        currentStep={currentStep}
        labels={STEP_LABELS}
      />
      {isAuthorized && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
          Esta orden ya está autorizada. Al guardar los cambios volverá a
          «Pendiente a confirmar» y tendrá que confirmarse de nuevo; conservará
          su folio. Si ya se la enviaste al proveedor, reenvíasela después de
          confirmarla.
        </div>
      )}
      {isOutOfSync && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
          Esta orden se actualizó en otro lugar mientras la editabas. Cierra y
          vuelve a abrir el diálogo para partir de los datos más recientes
          antes de guardar.
        </div>
      )}
      <div>
        {/* El encabezado se siembra de la foto del detalle FRESCO (`snapshot`),
            no de la fila del listado (`initialData`): esa puede tener hasta 15
            min de caché y, si otro usuario/pestaña cambió la orden, guardar sin
            tocar los campos revertiría sus cambios en silencio. */}
        {currentStep === "step-1" && (
          <PurchaseOrderEditStep1
            initialData={snapshot}
            initialHeader={header ?? undefined}
            onboardingData={onboardingData}
            initialServerErrors={headerErrors}
            isTipoCompraLocked={isTipoCompraLocked}
            lineCount={lines.count}
            onClearLines={handleClearLines}
            pedidoSelection={pedidoSelection}
            onSuccess={handleStep1Success}
          />
        )}
        {/*
          Una vez creado, el Step 2 se queda MONTADO y solo se oculta al volver
          al Step 1, para no perder su búsqueda ni la vista "solo
          seleccionados". Solo se remonta (`key`) cuando el Step 1 descarta los
          renglones al cambiar el tipo de compra.
        */}
        {header !== null && (
          <div className={currentStep === "step-2" ? undefined : "hidden"}>
            <PurchaseOrderEditStep2
              key={linesResets}
              // La FOTO, igual que el Step 1: contra la fila del listado (hasta
              // 15 min de caché) un almacén sin cambios parecería cambiado y
              // se reenviaría (EC-796).
              initialData={snapshot}
              header={header}
              isTipoCompraLocked={isTipoCompraLocked}
              onboardingData={onboardingData}
              seedLines={seedLines}
              lines={lines}
              onSuccess={handleStep2Success}
              onOrderNoLongerEditable={handleOrderNoLongerEditable}
              onHeaderFieldErrors={handleHeaderFieldErrors}
              onBack={() => setCurrentStep("step-1")}
            />
          </div>
        )}
      </div>
    </div>
  );
}
