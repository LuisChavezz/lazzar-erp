"use client";

import type React from "react";
import { useId, useState } from "react";

import dynamic from "next/dynamic";
import { FormInput } from "@/src/components/FormInput";
import { MoneyInput } from "@/src/components/MoneyInput";
import { FormSelect } from "@/src/components/FormSelect";
import { COMPACT_FIELD_CLS, READ_ONLY_INPUT_CLS } from "@/src/constants/formStyles";
import { FormSection } from "@/src/components/FormSection";
import {
  FormCancelButton,
  FormSecondaryButton,
  FormSubmitButton,
} from "@/src/components/FormButtons";
import { EditIcon, EmbarquesIcon, PedidosIcon, PlusIcon } from "@/src/components/Icons";
import { MainDialog } from "@/src/components/MainDialog";
import { getFieldError } from "../../../utils/getFieldError";
import { formatQuoteAmount } from "../utils/formatQuoteAmount";
import { resolveQuoteFormLinePricing } from "../utils/quoteFormLinePricing";
import { formatQuotePriceRange } from "../utils/quoteServerTotals";
import { QuoteFormSubtotalRows } from "./QuoteFormSubtotalRows";
import {
  admitsProcess,
  buildProductCategoryMap,
  getItemRules,
  getLineProcessIssues,
  UNRESTRICTED_RULES,
} from "../utils/processCompatibility";
import { Loader } from "@/src/components/Loader";
import { CustomerSearchDropdown } from "./CustomerSearchDropdown";
import { DialogHeader } from "@/src/components/DialogHeader";
import { plural } from "@/src/utils/plural";
import { useQuoteForm } from "../hooks/useQuoteForm";
import { WorkspaceBranchNotice } from "../../workspace/components/WorkspaceBranchNotice";
import { QUOTE_SUCURSAL_DOCUMENT } from "../utils/quoteSucursal";
import { IVA_TASA_FIJA } from "../constants/iva";
import { AddProductDialog } from "./AddProductDialog";
import type { AddProductVariant } from "../types";
import type { QuoteItem } from "../interfaces/quote.interface";
import {
  getTipoPedidoConfig,
  isPedidoClasificacion,
  PEDIDO_CLASIFICACION_CONFIG,
  PEDIDO_CLASIFICACIONES,
  TIPO_PEDIDO,
} from "../../orders/constants/pedidoStatus";
import { EditEmbroideryDialog } from "./EditEmbroideryDialog";
import { EditReflectiveDialog } from "./EditReflectiveDialog";
import { EditSizesDialog } from "./EditSizesDialog";
import { AssignColorDialog } from "./AssignColorDialog";
import { getMissingColorState } from "../utils/requiredColor";
import { findLineProduct } from "../utils/lineProduct";
import { QuoteLineProductCodes } from "./QuoteLineProductCodes";
import { QuoteCreationSuccessMessage, type QuoteSuccessVariant } from "./QuoteCreationSuccessMessage";
import { QuoteFormErrorSummaryDialog } from "./QuoteFormErrorSummaryDialog";
import { useSessionCompanyId } from "@/src/features/workspace/hooks/useSessionCompany";
import { DIALOG_WIDTH_SECTIONED_FORM } from "@/src/constants/dialogWidths";

const LazyCustomerForm = dynamic(
  () => import("../../customers/components/CustomerForm"),
  {
    ssr: false,
    loading: () => (
      <div className="min-h-96 animate-pulse rounded-3xl bg-slate-100 dark:bg-white/5" />
    ),
  }
);
// Exporta el tipo del hook para compartir el contrato entre creación y edición
export type QuoteFormHookResult = ReturnType<typeof useQuoteForm>;

/** Capacidades que difieren entre los flujos que comparten `QuoteFormContent`. */
export interface QuoteFormCapabilities {
  /**
   * Capturar partidas de MUESTRA. Alta y edición de COTIZACIONES sí; la edición
   * de pedidos no: su guardado es un UPSERT por `id` con mapeo propio que no se
   * ha validado para partidas de muestra.
   */
  canAddMuestra: boolean;
  /**
   * Capturar `clasificacion` del pedido. SOLO la edición por Mesa de Control:
   * es un campo de `Pedido` que ninguna cotización envía.
   */
  canEditClasificacion: boolean;
}

export const QUOTE_FORM_CAPABILITIES = {
  createQuote: { canAddMuestra: true, canEditClasificacion: false },
  editQuote: { canAddMuestra: true, canEditClasificacion: false },
  editPedidoMesaControl: { canAddMuestra: false, canEditClasificacion: true },
} as const satisfies Record<string, QuoteFormCapabilities>;

/**
 * Centinela EXPLÍCITO de "sin clasificación", mismo molde que el
 * `{ value: 0, label: "Seleccionar..." }` de `tipo_pedido`. No es `""` a
 * propósito: `""` es justo el valor que el backend rechaza con 400, así que no
 * debe existir en ningún punto del control. Un `<select>` solo maneja strings,
 * por eso el centinela es texto; en el formulario se traduce a `null`.
 */
const CLASIFICACION_SIN_VALOR = "sin_clasificacion";

const CLASIFICACION_OPTIONS = [
  { value: CLASIFICACION_SIN_VALOR, label: "Sin clasificación" },
  ...PEDIDO_CLASIFICACIONES.map((codigo) => ({
    value: codigo,
    label: PEDIDO_CLASIFICACION_CONFIG[codigo].label,
  })),
];

// Props del formulario: resultado del hook más el label personalizable del botón principal
export type QuoteFormContentProps = QuoteFormHookResult & {
  submitLabel?: string;
  /**
   * IEPS de la cabecera que se pinta en el resumen. Lo pasan la edición de
   * cotización y la del pedido en Mesa de Control (el guardado, que ya entra en
   * el total); el alta pinta 0, como siempre.
   */
  iepsAmount?: number;
  /**
   * Qué puede hacer el usuario en el flujo que renderiza este formulario. Lo
   * pasan los WRAPPERS (`QuoteForm`, `QuoteEditForm`,
   * `PedidoMesaControlEditForm`) con los presets de `QUOTE_FORM_CAPABILITIES`,
   * no los hooks: ninguna prop del hook distingue los flujos.
   *
   * OBLIGATORIA a propósito, sin valor por defecto, y con TODAS las capacidades
   * requeridas: un wrapper nuevo que olvidara declarar una no puede caer en un
   * default abierto (así FALLABA el bloqueo de muestra cuando existía
   * `mode = "create"`).
   *
   * Sustituye a la antigua prop `mode: "create" | "edit" | "edit-pedido"`, que
   * tenía un solo consumidor (`canAddMuestra`). Se migró al aparecer la segunda
   * capacidad que difiere entre flujos: `canEditClasificacion`.
   */
  capabilities: QuoteFormCapabilities;
  /**
   * Motivo por el que NO se pueden quitar renglones ni servicios extras en este
   * flujo. Presente ⇒ los botones de papelera se pintan deshabilitados con este
   * texto como `title`; ausente ⇒ comportamiento de siempre.
   *
   * Existe porque la edición estricta de pedidos (`ab63ce2`) convirtió el
   * guardado en un UPSERT por `id`: omitir del payload un renglón que ya existe
   * no lo borra, lo rechaza con 400. Se pasa el MOTIVO y no un booleano para que
   * el usuario pueda leer por qué el control está apagado en vez de encontrarse
   * un botón muerto.
   *
   * Una partida AGREGADA en esta sesión sí se puede quitar —no existe en el
   * servidor— así que el bloqueo se aplica por fila, no a la tabla entera.
   */
  removalBlockedReason?: string;
  /**
   * Cuántos servicios extra del arreglo son los que ya existían en el servidor.
   * Solo esos quedan bloqueados por `removalBlockedReason`; los añadidos en la
   * sesión se anexan al final y se pueden quitar. Sin este dato el bloqueo sería
   * de tabla entera y el usuario no podría deshacer un "Agregar servicio".
   */
  removalBlockedExtraServicesCount?: number;
  /** Marca junto al título "Información Comercial" (p. ej. `RecompraBadge`). */
  headerBadge?: React.ReactNode;
  /**
   * Aviso persistente arriba del formulario (p. ej. el alta sin sucursal en el
   * workspace). Lo pasa el wrapper; ausente ⇒ nada.
   */
  topNotice?: React.ReactNode;
  /**
   * Aviso junto a los totales, bajo "Subtotal" y "Descuento global" (p. ej.
   * `CarriedDiscountNotice` en la edición de cotización). Ausente ⇒ nada.
   */
  totalsNotice?: React.ReactNode;
  /**
   * Empresa bajo la que se guarda la cotización. El alta de muestras ofrece
   * solo las categorías de producto de esa empresa. La pasan los wrappers que
   * permiten capturar muestras; ausente ⇒ sin filtro.
   */
  muestraCompanyId?: number;
  /**
   * Qué dice la vista de éxito tras guardar: "creada" (alta, por defecto) o
   * "actualizada" (edición de cotización).
   */
  successVariant?: QuoteSuccessVariant;
};

// Componente de contenido del formulario — reutilizable por creación y edición
export function QuoteFormContent({
  form,
  formRef,
  formKey,
  getError,
  clearFieldErrors,
  validateField,
  revalidateCrossRule,
  isPending,
  sellerName,
  userName,
  todayStr,
  tiposPedidoOptions,
  paymentConditionOptions,
  regimenFiscalOptions,
  usoCfdiOptions,
  currencyOptions,
  monedaCodigo,
  errorSummaryProps,
  formasPagoOptions,
  metodosPagoOptions,
  sizes,
  products,
  productsById,
  onProductsPicked,
  matrizCompatibilidad,
  isCustomersLoading,
  isCurrenciesLoading,
  isOnboardingLoading,
  isSizesLoading,
  isErrorSizes,
  showForm,
  isCreationSuccessVisible,
  isRouteTransitioning,
  handleFormSubmit,
  handleReset,
  handleBack,
  fields,
  append,
  remove,
  update,
  watchedItems,
  watchedFecha,
  watchedDocRelacionado,
  watchedEnviarDomicilioFiscal,
  watchedUsarMismoTelefono,
  watchedTelefonoPagos,
  watchedCondicionPago,
  selectedCustomerId,
  fiscalAddressBlockReason,
  handleToggleFiscalShipping,
  subtotal,
  descuentoTotal,
  ivaAmount,
  granTotal,
  saldoPendiente,
  itemsError,
  tipoPedidoError,
  isAddProductsOpen,
  setIsAddProductsOpen,
  editIndex,
  setEditIndex,
  clienteSearchTerm,
  setClienteSearchTerm,
  isCustomerDialogOpen,
  setIsCustomerDialogOpen,
  customers,
  handleSelectCustomer,
  handleCustomerCreated,
  extraServices,
  setExtraServices,
  embroideryEditIndex,
  isEmbroideryEditOpen,
  openEmbroideryEdit,
  handleEmbroideryEditSave,
  handleEmbroideryEditOpenChange,
  reflectiveEditIndex,
  isReflectiveEditOpen,
  openReflectiveEdit,
  handleReflectiveEditSave,
  handleReflectiveEditOpenChange,
  sizesEditIndex,
  isSizesEditOpen,
  openSizesEdit,
  handleSizesEditSave,
  handleSizesEditOpenChange,
  customerAddresses,
  handleSelectShippingAddress,
  submitLabel = "Guardar Cotización",
  iepsAmount = 0,
  capabilities,
  removalBlockedReason,
  removalBlockedExtraServicesCount = 0,
  headerBadge,
  topNotice,
  totalsNotice,
  muestraCompanyId,
  successVariant = "create",
}: QuoteFormContentProps) {
  // Categoría de cada partida de catálogo, para la matriz prenda/proceso.
  const productCategoryById = buildProductCategoryMap(products);
  // `productsById` (del hook): los productos resueltos de las partidas —por id
  // y los elegidos en el buscador (EC-1045)—. El color obligatorio (EC-641), los
  // códigos y las tallas de cada fila se leen de ahí.
  /** Lo que admite la categoría de la partida `index` (CO-04 / CO-05). */
  const rulesForIndex = (index: number | null) => {
    const item = index !== null ? watchedItems?.[index] : undefined;
    return item ? getItemRules(item, matrizCompatibilidad, productCategoryById) : UNRESTRICTED_RULES;
  };
  /**
   * Una partida solo está protegida si EXISTE en el servidor. Las que el usuario
   * acaba de agregar (sin `pedido_detalle_id`) se pueden quitar aunque el flujo
   * prohíba eliminar: no hay fila previa que el backend eche de menos.
   */
  const isRemovalBlocked = (item?: QuoteItem) =>
    Boolean(removalBlockedReason) && item?.pedido_detalle_id != null;
  /**
   * Variante con la que se abre el diálogo de partidas. Es estado EFÍMERO de UI
   * —qué botón lo abrió—, así que vive aquí y no en el hook: subirlo obligaría a
   * `useQuoteEditForm` a declararlo también, por el tipo de props compartido.
   */
  const [dialogVariant, setDialogVariant] = useState<AddProductVariant>("catalogo");
  /**
   * Partida a la que se le está asignando el color que le falta (EC-641). Estado
   * EFÍMERO de UI, como `dialogVariant`: el guardado pasa por `update`, que ya
   * exponen los tres hooks y limpia el error de la fila.
   */
  const [colorAssignIndex, setColorAssignIndex] = useState<number | null>(null);
  // "Limpiar" remonta los importes (`key`): un `MoneyInput` con estado numérico
  // solo se repinta si cambia el número, así que una captura a medias ("0.",
  // "5.0") seguiría a la vista aunque el formulario ya se restableció.
  const [resetCount, setResetCount] = useState(0);
  const fiscalBlockReasonId = useId();
  const handleClear = () => {
    handleReset();
    setResetCount((count) => count + 1);
  };
  // Etiqueta y color de la partida de muestra: MISMA fuente que el badge de la
  // columna "Tipo" del listado (`getTipoPedidoConfig`), no un estilo nuevo.
  const muestraBadge = getTipoPedidoConfig(TIPO_PEDIDO.MUESTRA);
  const { canAddMuestra, canEditClasificacion } = capabilities;
  /**
   * Una MUESTRA toma sus tallas del catálogo global y de ninguna otra fuente —
   * a diferencia de catálogo, que las saca de las variantes del producto. Si esa
   * lista llega vacía (la consulta falló, o no hay tallas activas), capturar una
   * muestra produce una partida sin tallas: `validateSelectedRows` SALTA su
   * validación cuando no hay tallas disponibles, así que no avisa nada y el
   * problema solo aparece al enviar, como un error de "Cantidad" que no explica
   * la causa. Se corta aquí, en el origen y con el motivo a la vista.
   *
   * `isErrorSizes` es la carga INICIAL fallida del catálogo (`useSizes` expone
   * `isInitialError`): un refetch fallido conserva las tallas ya cargadas y no
   * bloquea nada.
   */
  const areSizesUnavailable = isErrorSizes || sizes.length === 0;

  // Estado de carga del formulario. `isSizesLoading` entra porque sin él el
  // formulario se renderizaba con `sizes` todavía vacío y el bloqueo de arriba
  // se activaría por un instante durante una carga normal.
  const isFormLoading =
    isCustomersLoading ||
    isCurrenciesLoading ||
    isOnboardingLoading ||
    isSizesLoading ||
    !showForm;
  if (isFormLoading) {
    return (
      <div className="w-full pt-2 min-h-200">
        <Loader
          title="Cargando formulario"
          message="Obteniendo clientes y catálogos..."
        />
      </div>
    );
  }

  const routeTransitionClass = `transition-all duration-300 ease-out ${
    isRouteTransitioning ? "translate-x-12 opacity-0" : "translate-x-0 opacity-100"
  }`;

  // Producto de catálogo de la partida cuyas tallas se editan: el diálogo
  // muestra sus códigos (`QuoteItem` no los trae). `undefined` en una muestra.
  const sizesEditProduct = findLineProduct(
    sizesEditIndex !== null ? watchedItems?.[sizesEditIndex] : undefined,
    productsById,
  );

  if (isCreationSuccessVisible) {
    return (
      <div className={routeTransitionClass}>
        <QuoteCreationSuccessMessage variant={successVariant} />
      </div>
    );
  }

  return (
    <form
      ref={formRef}
      key={formKey}
      onSubmit={handleFormSubmit}
      aria-busy={isPending}
      noValidate
      className={`space-y-6 ${routeTransitionClass}`}
    >
      {topNotice}
      <section className="relative overflow-hidden bg-white dark:bg-zinc-900 rounded-3xl p-6 md:p-8 border border-slate-200 dark:border-white/5 shadow-sm dark:shadow-none">
        <div className="absolute top-0 right-0 w-96 h-96 bg-sky-500/5 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2 pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-64 h-64 bg-sky-500/5 rounded-full blur-3xl translate-y-1/2 -translate-x-1/2 pointer-events-none" />

        <div className="flex items-center justify-between mb-6 relative z-10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-500/10 flex items-center justify-center text-sky-600 dark:text-sky-400 shadow-sm">
              <PedidosIcon className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display font-semibold text-slate-900 dark:text-white text-xl">
                  Información Comercial
                </h2>
                {headerBadge}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Datos principales de la cotización y configuración comercial.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-4">
            {/* <div className="text-right">
              <p className="text-[10px] uppercase font-bold text-slate-400">
                Total Cotización
              </p>
              <p className="text-2xl font-bold text-slate-800 dark:text-white font-mono">
                {formatQuoteAmount(granTotal, monedaCodigo)}
              </p>
            </div> */}

            <FormSecondaryButton label="Regresar" onClick={handleBack} />
          </div>
        </div>

        <div className="flex flex-col xl:flex-row items-start gap-8 relative z-10">
          <div className="shrink-0 w-full xl:w-80 bg-slate-50 dark:bg-black/20 rounded-3xl p-6 border border-slate-100 dark:border-white/5">
            <div className="flex items-center justify-between mb-4">
              <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider">
                Vendedor
              </span>
            </div>
            <div className="text-3xl font-bold text-slate-900 dark:text-white font-mono mb-6">
              {sellerName}
            </div>
            <form.Field name="agente">
              {(field) => <input type="hidden" name={field.name} value={field.state.value} readOnly />}
            </form.Field>
            <div className="space-y-3">
              <form.Field name="tipo_pedido">
                {(field) => (
                  <FormSelect
                    className={COMPACT_FIELD_CLS}
                    label="Tipo de Pedido"
                    options={tiposPedidoOptions}
                    // Bloqueado por ahora en "Pedido de venta". El select se deja
                    // visible para que el usuario vea qué se envía, y el valor
                    // sigue viajando en el payload (React lo mantiene en el
                    // estado del formulario aunque el control esté deshabilitado).
                    disabled
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(Number(event.target.value));
                      clearFieldErrors("tipo_pedido");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("tipo_pedido", field.state.value);
                    }}
                    error={tipoPedidoError}
                  />
                )}
              </form.Field>
              {canEditClasificacion && (
                <form.Field name="clasificacion">
                  {(field) => (
                    <FormSelect
                      className={COMPACT_FIELD_CLS}
                      label="Clasificación"
                      options={CLASIFICACION_OPTIONS}
                      name={field.name}
                      value={field.state.value ?? CLASIFICACION_SIN_VALOR}
                      onChange={(event) => {
                        // Centinela → `null`; un código válido pasa tal cual. Nada
                        // más puede entrar al estado (el payload vuelve a
                        // normalizar por su cuenta).
                        const next = event.target.value;
                        if (next === CLASIFICACION_SIN_VALOR) {
                          field.handleChange(null);
                        } else if (isPedidoClasificacion(next)) {
                          field.handleChange(next);
                        }
                        clearFieldErrors("clasificacion");
                      }}
                      onBlur={() => {
                        field.handleBlur();
                        validateField("clasificacion", field.state.value);
                      }}
                      error={getError("clasificacion")}
                    />
                  )}
                </form.Field>
              )}
              <form.Field name="fecha">
                {(field) => (
                  <FormInput
                    label="Fecha"
                    type="date"
                    forceUppercase={false}
                    readOnly
                    tabIndex={-1}
                    className={`${COMPACT_FIELD_CLS} ${READ_ONLY_INPUT_CLS}`}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("fecha");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("fecha", field.state.value);
                    }}
                    error={getError("fecha")}
                  />
                )}
              </form.Field>
            </div>
          </div>

          <div className="flex-1 self-start w-full space-y-6">
            <FormSection
              title="Datos de Facturación"
              action={
                <>
                  <button
                    type="button"
                    className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer text-sky-600 hover:text-sky-700"
                    onClick={() => setIsCustomerDialogOpen(true)}
                  >
                    <PlusIcon className="w-4 h-4" />
                    Agregar nuevo cliente
                  </button>
                  <MainDialog
                    title={
                      <DialogHeader
                        title="Alta de Cliente"
                        subtitle="Registra un nuevo cliente"
                        statusColor="emerald"
                      />
                    }
                    open={isCustomerDialogOpen}
                    onOpenChange={setIsCustomerDialogOpen}
                    maxWidth={DIALOG_WIDTH_SECTIONED_FORM}
                  >
                    {isCustomerDialogOpen ? (
                      <LazyCustomerForm onCreated={handleCustomerCreated} invalidateOrderOnboarding />
                    ) : null}
                  </MainDialog>
                </>
              }
            >
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-4 gap-y-3">
                <div data-error-anchor="clienteBusqueda">
                  <CustomerSearchDropdown
                    // Su variante (`ghostSearch`) ya es `py-2` pero con `text-xl`:
                    // sin bajar la letra mediría 46px junto a vecinos de 38px.
                    className={`${COMPACT_FIELD_CLS} text-sm!`}
                    label="Cliente"
                    placeholder="Buscar Cliente..."
                    value={clienteSearchTerm}
                    onValueChange={setClienteSearchTerm}
                    customers={customers}
                    onSelect={handleSelectCustomer}
                    error={getError("clienteBusqueda")}
                  />
                </div>
                <form.Field name="clienteNombre">
                  {(field) => (
                    <FormInput
                      className={COMPACT_FIELD_CLS}
                      label="Nombre del Cliente"
                      placeholder="Nombre"
                      forceUppercase={false}
                      disabled
                      name={field.name}
                      value={field.state.value}
                      onChange={(event) => {
                        field.handleChange(event.target.value);
                        clearFieldErrors("clienteNombre");
                      }}
                      onBlur={() => {
                        field.handleBlur();
                        validateField("clienteNombre", field.state.value);
                      }}
                      error={getError("clienteNombre")}
                    />
                  )}
                </form.Field>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-x-4 gap-y-3">
                <form.Field name="razonSocial">
                  {(field) => (
                    <FormInput
                      className={COMPACT_FIELD_CLS}
                      label="Razón Social"
                      placeholder="Razón Social"
                      forceUppercase={false}
                      disabled
                      name={field.name}
                      value={field.state.value}
                      onChange={(event) => {
                        field.handleChange(event.target.value);
                        clearFieldErrors("razonSocial");
                      }}
                      onBlur={() => {
                        field.handleBlur();
                        validateField("razonSocial", field.state.value);
                      }}
                      error={getError("razonSocial")}
                    />
                  )}
                </form.Field>
                <form.Field name="rfc">
                  {(field) => (
                    <FormInput
                      className={COMPACT_FIELD_CLS}
                      label="RFC"
                      placeholder="RFC"
                      forceUppercase={false}
                      disabled
                      name={field.name}
                      value={field.state.value}
                      onChange={(event) => {
                        field.handleChange(event.target.value);
                        clearFieldErrors("rfc");
                      }}
                      onBlur={() => {
                        field.handleBlur();
                        validateField("rfc", field.state.value);
                      }}
                      error={getError("rfc")}
                    />
                  )}
                </form.Field>
                <form.Field name="regimenFiscal">
                  {(field) => (
                    <FormSelect
                      className={COMPACT_FIELD_CLS}
                      label="Régimen Fiscal"
                      options={regimenFiscalOptions}
                      disabled
                      name={field.name}
                      value={field.state.value}
                      onChange={(event) => {
                        field.handleChange(event.target.value);
                        clearFieldErrors("regimenFiscal");
                      }}
                      onBlur={() => {
                        field.handleBlur();
                        validateField("regimenFiscal", field.state.value);
                      }}
                      error={getError("regimenFiscal")}
                    />
                  )}
                </form.Field>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-x-4 gap-y-3">
                <form.Field name="direccionFiscal">
                  {(field) => (
                    <FormInput
                      className={COMPACT_FIELD_CLS}
                      label="Dirección Fiscal"
                      placeholder="Dirección Fiscal"
                      forceUppercase={false}
                      disabled
                      name={field.name}
                      value={field.state.value}
                      onChange={(event) => {
                        field.handleChange(event.target.value);
                        clearFieldErrors("direccionFiscal");
                      }}
                      onBlur={() => {
                        field.handleBlur();
                        validateField("direccionFiscal", field.state.value);
                      }}
                      error={getError("direccionFiscal")}
                    />
                  )}
                </form.Field>
                <form.Field name="coloniaFiscal">
                  {(field) => (
                    <FormInput
                      className={COMPACT_FIELD_CLS}
                      label="Colonia"
                      placeholder="Colonia"
                      forceUppercase={false}
                      disabled
                      name={field.name}
                      value={field.state.value}
                      onChange={(event) => {
                        field.handleChange(event.target.value);
                        clearFieldErrors("coloniaFiscal");
                      }}
                      onBlur={() => {
                        field.handleBlur();
                        validateField("coloniaFiscal", field.state.value);
                      }}
                      error={getError("coloniaFiscal")}
                    />
                  )}
                </form.Field>
                <form.Field name="codigoPostalFiscal">
                  {(field) => (
                    <FormInput
                      className={COMPACT_FIELD_CLS}
                      label="C.P."
                      placeholder="C.P."
                      forceUppercase={false}
                      disabled
                      name={field.name}
                      value={field.state.value}
                      onChange={(event) => {
                        field.handleChange(event.target.value);
                        clearFieldErrors("codigoPostalFiscal");
                      }}
                      onBlur={() => {
                        field.handleBlur();
                        validateField("codigoPostalFiscal", field.state.value);
                      }}
                      error={getError("codigoPostalFiscal")}
                    />
                  )}
                </form.Field>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-x-4 gap-y-3">
                <form.Field name="ciudadFiscal">
                  {(field) => (
                    <FormInput
                      className={COMPACT_FIELD_CLS}
                      label="Ciudad"
                      placeholder="Ciudad"
                      forceUppercase={false}
                      disabled
                      name={field.name}
                      value={field.state.value}
                      onChange={(event) => {
                        field.handleChange(event.target.value);
                        clearFieldErrors("ciudadFiscal");
                      }}
                      onBlur={() => {
                        field.handleBlur();
                        validateField("ciudadFiscal", field.state.value);
                      }}
                      error={getError("ciudadFiscal")}
                    />
                  )}
                </form.Field>
                <form.Field name="estadoFiscal">
                  {(field) => (
                    <FormInput
                      className={COMPACT_FIELD_CLS}
                      label="Estado"
                      placeholder="Estado"
                      forceUppercase={false}
                      disabled
                      name={field.name}
                      value={field.state.value}
                      onChange={(event) => {
                        field.handleChange(event.target.value);
                        clearFieldErrors("estadoFiscal");
                      }}
                      onBlur={() => {
                        field.handleBlur();
                        validateField("estadoFiscal", field.state.value);
                      }}
                      error={getError("estadoFiscal")}
                    />
                  )}
                </form.Field>
              </div>
            </FormSection>

          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6 mt-6 items-start relative z-10">
          <FormSection title="Forma de pago y contacto para envío de facturas">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3">
              <form.Field name="persona_pagos">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Persona Pagos"
                    placeholder="Persona Pagos"
                    forceUppercase
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("persona_pagos");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("persona_pagos", field.state.value);
                    }}
                    error={getError("persona_pagos")}
                  />
                )}
              </form.Field>
              <form.Field name="correo_facturas">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Correo Facturas"
                    placeholder="correo@empresa.com"
                    forceUppercase={false}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("correo_facturas");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("correo_facturas", field.state.value);
                    }}
                    error={getError("correo_facturas")}
                  />
                )}
              </form.Field>
              <form.Field name="telefono_pagos">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Teléfono Pagos"
                    placeholder="Teléfono"
                    type="tel"
                    forceUppercase={false}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("telefono_pagos");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("telefono_pagos", field.state.value);
                    }}
                    error={getError("telefono_pagos")}
                  />
                )}
              </form.Field>
              <form.Field name="oc">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="O.C."
                    placeholder="Orden de compra"
                    forceUppercase
                    name={field.name}
                    value={field.state.value ?? ""}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("oc");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("oc", field.state.value ?? "");
                    }}
                    error={getError("oc")}
                  />
                )}
              </form.Field>
              <form.Field name="forma_pago">
                {(field) => (
                  <FormSelect
                    className={COMPACT_FIELD_CLS}
                    label="Forma de Pago"
                    options={formasPagoOptions}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value as typeof field.state.value);
                      clearFieldErrors("forma_pago");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("forma_pago", field.state.value);
                    }}
                    error={getError("forma_pago")}
                  />
                )}
              </form.Field>
              <form.Field name="metodo_pago">
                {(field) => (
                  <FormSelect
                    className={COMPACT_FIELD_CLS}
                    label="Método de Pago"
                    options={metodosPagoOptions}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value as typeof field.state.value);
                      clearFieldErrors("metodo_pago");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("metodo_pago", field.state.value);
                    }}
                    error={getError("metodo_pago")}
                  />
                )}
              </form.Field>
              <form.Field name="uso_cfdi">
                {(field) => (
                  <FormSelect
                    className={COMPACT_FIELD_CLS}
                    label="Uso de CFDI"
                    options={usoCfdiOptions}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("uso_cfdi");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("uso_cfdi", field.state.value);
                    }}
                    error={getError("uso_cfdi")}
                  />
                )}
              </form.Field>
              <form.Field name="referenciarOcFactura">
                {(field) => (
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      className="w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                      name={field.name}
                      checked={Boolean(field.state.value)}
                      onChange={(event) => {
                        field.handleChange(event.target.checked);
                        clearFieldErrors("referenciarOcFactura");
                      }}
                      onBlur={field.handleBlur}
                    />
                    Referenciar OC en factura
                  </label>
                )}
              </form.Field>
            </div>
          </FormSection>

          <FormSection title="Condiciones de pago">
            <form.Field name="condicionPago">
              {(field) => (
                <FormSelect
                  className={COMPACT_FIELD_CLS}
                  label="Condición"
                  options={paymentConditionOptions.map((option) => ({
                    value: option.value,
                    label: option.label,
                  }))}
                  name={field.name}
                  value={field.state.value}
                  onChange={(event) => {
                    field.handleChange(event.target.value as typeof field.state.value);
                    clearFieldErrors("condicionPago");
                    // La condición decide si el monto es obligatorio: al salir
                    // de "otra_cantidad" el monto se deshabilita y su error ya
                    // no aplica; al volver con monto 0, reaparece.
                    revalidateCrossRule("condicionPago", event.target.value);
                  }}
                  onBlur={() => {
                    field.handleBlur();
                    validateField("condicionPago", field.state.value);
                  }}
                  error={getError("condicionPago")}
                />
              )}
            </form.Field>
            <form.Field name="condicionPagoMonto">
              {(field) => (
                <div>
                  <MoneyInput
                    key={resetCount}
                    label="Especificar monto"
                    placeholder={formatQuoteAmount(0, monedaCodigo)}
                    className={`${COMPACT_FIELD_CLS} text-right`}
                    disabled={watchedCondicionPago !== "otra_cantidad"}
                    name={field.name}
                    value={field.state.value}
                    onValueChange={(raw) => {
                      const nextValue = Number(raw);
                      field.handleChange(Number.isNaN(nextValue) ? 0 : nextValue);
                      clearFieldErrors("condicionPagoMonto");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("condicionPagoMonto", field.state.value);
                    }}
                    error={getError("condicionPagoMonto")}
                  />
                </div>
              )}
            </form.Field>
          </FormSection>
        </div>
      </section>

      <section className="bg-white dark:bg-zinc-900 rounded-3xl p-6 border border-slate-200 dark:border-white/5 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-500/10 flex items-center justify-center text-sky-600 dark:text-sky-400 shadow-sm">
              <EmbarquesIcon className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-800 dark:text-white">
                Datos de Envío
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Información para entrega y condiciones de envío.
              </p>
            </div>
          </div>
        </div>

        <FormSection
          title="Destinatario y dirección"
          action={
            <>
              {/* Selector de direcciones guardadas del cliente — visible solo cuando hay cliente con direcciones */}
              {selectedCustomerId !== 0 && customerAddresses.length > 0 && (
                <div className="w-56">
                  <FormSelect
                    // No controlado: se remonta en su texto inicial cuando lo elegido
                    // deja de ser lo aplicado (otro cliente, "Limpiar" o la casilla).
                    key={`${selectedCustomerId}-${resetCount}-${watchedEnviarDomicilioFiscal ? "fiscal" : "custom"}`}
                    label=""
                    disabled={Boolean(watchedEnviarDomicilioFiscal)}
                    className="py-2! text-xs!"
                    onChange={(event) => {
                      const addressId = Number(event.target.value);
                      if (!addressId) return;
                      const selected = customerAddresses.find((a) => a.id === addressId);
                      if (selected) handleSelectShippingAddress(selected);
                    }}
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Dirección guardada...
                    </option>
                    {customerAddresses
                      .filter((a) => a.activo)
                      .map((addr) => (
                        <option key={addr.id} value={addr.id}>
                          {addr.destinatario
                            ? `${addr.destinatario} — ${addr.direccion_envio}`
                            : addr.direccion_envio}
                        </option>
                      ))}
                  </FormSelect>
                </div>
              )}
              <form.Field name="enviarDomicilioFiscal">
                {(field) => (
                  <label className={`inline-flex items-center gap-2 text-xs font-medium transition-opacity ${
                    fiscalAddressBlockReason
                      ? "text-slate-400 dark:text-slate-600 opacity-50 cursor-not-allowed"
                      : "text-slate-600 dark:text-slate-300 cursor-pointer"
                  }`}>
                    <input
                      type="checkbox"
                      className="w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500 disabled:cursor-not-allowed"
                      name={field.name}
                      checked={Boolean(field.state.value)}
                      disabled={fiscalAddressBlockReason !== null}
                      aria-describedby={fiscalAddressBlockReason ? fiscalBlockReasonId : undefined}
                      onChange={(event) => {
                        handleToggleFiscalShipping(event.target.checked);
                        clearFieldErrors("enviarDomicilioFiscal");
                      }}
                      onBlur={field.handleBlur}
                    />
                    Enviar al domicilio fiscal
                  </label>
                )}
              </form.Field>
              <form.Field name="usarMismoTelefono">
                {(field) => (
                  <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      className="w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                      name={field.name}
                      checked={Boolean(field.state.value)}
                      onChange={(event) => {
                        // Al desmarcarla, los teléfonos de envío quedan editables
                        // con lo último que mostraban (el de "Teléfono pagos").
                        if (!event.target.checked) {
                          form.setFieldValue("telefonoEnvio", watchedTelefonoPagos ?? "");
                          form.setFieldValue("celularEnvio", watchedTelefonoPagos ?? "");
                          clearFieldErrors("telefonoEnvio");
                          clearFieldErrors("celularEnvio");
                        }
                        field.handleChange(event.target.checked);
                      }}
                      onBlur={field.handleBlur}
                    />
                    Usar el mismo teléfono
                  </label>
                )}
              </form.Field>
              <form.Field name="embarcarConOtrosPedidos">
                {(field) => (
                  <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      className="w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                      name={field.name}
                      checked={Boolean(field.state.value)}
                      onChange={(event) => {
                        field.handleChange(event.target.checked);
                        clearFieldErrors("embarcarConOtrosPedidos");
                      }}
                      onBlur={field.handleBlur}
                    />
                    Embarcar con otras cotizaciones
                  </label>
                )}
              </form.Field>
            </>
          }
        >
          {fiscalAddressBlockReason && (
            <p id={fiscalBlockReasonId} className="text-xs text-slate-500 dark:text-slate-400">
              {fiscalAddressBlockReason}
            </p>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-3">
            <div className="lg:col-span-1">
              <form.Field name="destinatario">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Destinatario"
                    placeholder="Nombre completo"
                    forceUppercase
                    disabled={Boolean(watchedEnviarDomicilioFiscal)}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("destinatario");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("destinatario", field.state.value);
                    }}
                    error={getError("destinatario")}
                  />
                )}
              </form.Field>
            </div>
            <div className="lg:col-span-1">
              <form.Field name="empresaEnvio">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Empresa"
                    placeholder="Razón Social"
                    forceUppercase
                    disabled={Boolean(watchedEnviarDomicilioFiscal)}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("empresaEnvio");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("empresaEnvio", field.state.value);
                    }}
                    error={getError("empresaEnvio")}
                  />
                )}
              </form.Field>
            </div>
            <div className="lg:col-span-1">
              <form.Field name="telefonoEnvio">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Teléfono"
                    placeholder="Teléfono"
                    type="tel"
                    forceUppercase={false}
                    // Solo "Usar el mismo teléfono" lo bloquea: entonces muestra el de
                    // "Teléfono pagos" (derivado, no copiado), donde vive su error.
                    disabled={Boolean(watchedUsarMismoTelefono)}
                    name={field.name}
                    value={watchedUsarMismoTelefono ? (watchedTelefonoPagos ?? "") : field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("telefonoEnvio");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("telefonoEnvio", field.state.value);
                    }}
                    error={watchedUsarMismoTelefono ? undefined : getError("telefonoEnvio")}
                  />
                )}
              </form.Field>
            </div>
            <div className="lg:col-span-1">
              <form.Field name="celularEnvio">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Celular"
                    placeholder="Celular"
                    type="tel"
                    forceUppercase={false}
                    // Solo "Usar el mismo teléfono" lo bloquea: entonces muestra el de
                    // "Teléfono pagos" (derivado, no copiado), donde vive su error.
                    disabled={Boolean(watchedUsarMismoTelefono)}
                    name={field.name}
                    value={watchedUsarMismoTelefono ? (watchedTelefonoPagos ?? "") : field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("celularEnvio");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("celularEnvio", field.state.value);
                    }}
                    error={watchedUsarMismoTelefono ? undefined : getError("celularEnvio")}
                  />
                )}
              </form.Field>
            </div>
            <div className="md:col-span-2 lg:col-span-2">
              <form.Field name="direccionEnvio">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Dirección"
                    placeholder="Calle y número"
                    forceUppercase
                    disabled={Boolean(watchedEnviarDomicilioFiscal)}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("direccionEnvio");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("direccionEnvio", field.state.value);
                    }}
                    error={getError("direccionEnvio")}
                  />
                )}
              </form.Field>
            </div>
            <div className="lg:col-span-1">
              <form.Field name="coloniaEnvio">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Colonia"
                    placeholder="Colonia"
                    forceUppercase
                    disabled={Boolean(watchedEnviarDomicilioFiscal)}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("coloniaEnvio");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("coloniaEnvio", field.state.value);
                    }}
                    error={getError("coloniaEnvio")}
                  />
                )}
              </form.Field>
            </div>
            <div className="lg:col-span-1">
              <form.Field name="codigoPostalEnvio">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Código Postal"
                    placeholder="C.P."
                    forceUppercase={false}
                    disabled={Boolean(watchedEnviarDomicilioFiscal)}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("codigoPostalEnvio");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("codigoPostalEnvio", field.state.value);
                    }}
                    error={getError("codigoPostalEnvio")}
                  />
                )}
              </form.Field>
            </div>
            <div className="lg:col-span-1">
              <form.Field name="ciudadEnvio">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Ciudad"
                    placeholder="Ciudad"
                    forceUppercase
                    disabled={Boolean(watchedEnviarDomicilioFiscal)}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("ciudadEnvio");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("ciudadEnvio", field.state.value);
                    }}
                    error={getError("ciudadEnvio")}
                  />
                )}
              </form.Field>
            </div>
            <div className="lg:col-span-1">
              <form.Field name="estadoEnvio">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Estado"
                    placeholder="Estado"
                    forceUppercase
                    disabled={Boolean(watchedEnviarDomicilioFiscal)}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("estadoEnvio");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("estadoEnvio", field.state.value);
                    }}
                    error={getError("estadoEnvio")}
                  />
                )}
              </form.Field>
            </div>
            <div className="md:col-span-2 lg:col-span-2">
              <form.Field name="referenciasEnvio">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Referencias adicionales"
                    placeholder="Entre calles, etc."
                    forceUppercase
                    disabled={Boolean(watchedEnviarDomicilioFiscal)}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("referenciasEnvio");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("referenciasEnvio", field.state.value);
                    }}
                    error={getError("referenciasEnvio")}
                  />
                )}
              </form.Field>
            </div>
          </div>

          <div className="space-y-3">
            <form.Field name="embarque_parcial">
              {(field) => (
                <label className="flex items-start gap-3 rounded-2xl cursor-pointer border border-amber-100 dark:border-amber-500/20 bg-amber-50/60 dark:bg-amber-500/10 p-4">
                  <input
                    type="checkbox"
                    className="mt-0.5 w-4 h-4 rounded border-amber-300 text-amber-600 focus:ring-amber-500"
                    name={field.name}
                    checked={Boolean(field.state.value)}
                    onChange={(event) => {
                      field.handleChange(event.target.checked);
                      clearFieldErrors("embarque_parcial");
                      // La casilla decide si los comentarios son obligatorios:
                      // reevalúa el error que la regla deja bajo ellos.
                      revalidateCrossRule("embarque_parcial", event.target.checked);
                    }}
                    onBlur={field.handleBlur}
                  />
                  <div className="space-y-1">
                    <p className="text-xs font-semibold uppercase text-amber-700 dark:text-amber-300">
                      Embarque parcial
                    </p>
                    <p className="text-[11px] text-amber-600/80 dark:text-amber-300/80">
                      Es posible embarcar parcialidad facturada de lo disponible en inventario.
                    </p>
                  </div>
                </label>
              )}
            </form.Field>
            <form.Field name="comentarios_parcialidad">
              {(field) => (
                <FormInput
                  className={COMPACT_FIELD_CLS}
                  label="Comentarios parcialidad"
                  placeholder="Especificaciones para el envío parcial..."
                  forceUppercase
                  name={field.name}
                  value={field.state.value}
                  onChange={(event) => {
                    field.handleChange(event.target.value);
                    clearFieldErrors("comentarios_parcialidad");
                  }}
                  onBlur={() => {
                    field.handleBlur();
                    validateField("comentarios_parcialidad", field.state.value);
                  }}
                  error={getError("comentarios_parcialidad")}
                />
              )}
            </form.Field>
          </div>
        </FormSection>
      </section>

      <section data-error-anchor="items" className="bg-white dark:bg-zinc-900 rounded-3xl p-6 border border-slate-200 dark:border-white/5 shadow-sm flex flex-col h-125">
        {itemsError && (
          <p className="text-xs text-rose-600 dark:text-rose-400 font-medium mb-2">
            {itemsError.message}
          </p>
        )}
        {/* El motivo va A LA VISTA, no solo en el `title` del botón: es la causa
            real, y sustituye al error tardío de "Cantidad" que aparecía al
            enviar sin explicar nada. Solo afecta a muestra — capturar de
            catálogo sigue disponible, porque sus tallas salen de las variantes
            del producto y no de esta lista. */}
        {canAddMuestra && areSizesUnavailable && (
          <p className="text-xs text-amber-600 dark:text-amber-400 font-medium mb-2">
            No se pudieron cargar las tallas del catálogo, así que no es posible
            capturar productos de muestra. Recarga la página para reintentarlo.
            Agregar productos de catálogo sigue disponible.
          </p>
        )}
        {/* Sin captura de muestra el aviso de arriba no aplica, pero las tallas
            del catálogo siguen haciendo falta para editar las de una partida
            de muestra: si nunca cargaron, se dice aquí en vez de dejar esa
            lista vacía sin explicación. */}
        {!canAddMuestra && isErrorSizes && (
          <p className="text-xs text-amber-600 dark:text-amber-400 font-medium mb-2">
            No se pudieron cargar las tallas del catálogo. Recarga la página para
            reintentarlo.
          </p>
        )}
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-slate-800 dark:text-white">
            Detalle de Productos
          </h2>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setEditIndex(null);
                setDialogVariant("catalogo");
                setIsAddProductsOpen(true);
              }}
              className="inline-flex items-center px-3 py-1.5 bg-sky-50 dark:bg-sky-500/10 text-sky-600 dark:text-sky-400 rounded-lg text-xs font-bold tracking-wide hover:bg-sky-100 dark:hover:bg-sky-500/20 transition-colors cursor-pointer"
              title="Agregar producto de catálogo a la cotización"
              aria-label="Agregar producto de catálogo a la cotización"
            >
              Agregar de Catálogo
            </button>
            {canAddMuestra && (
            <button
              type="button"
              disabled={areSizesUnavailable}
              onClick={() => {
                setEditIndex(null);
                setDialogVariant("muestra");
                setIsAddProductsOpen(true);
              }}
              className="inline-flex items-center px-3 py-1.5 bg-violet-50 dark:bg-violet-500/10 text-violet-600 dark:text-violet-400 rounded-lg text-xs font-bold tracking-wide hover:bg-violet-100 dark:hover:bg-violet-500/20 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-violet-50 dark:disabled:hover:bg-violet-500/10"
              title={
                areSizesUnavailable
                  ? "No se pudieron cargar las tallas del catálogo"
                  : "Agregar producto de muestra a la cotización"
              }
              aria-label="Agregar producto de muestra a la cotización"
            >
              Agregar de Muestra
            </button>
            )}
          </div>
        </div>

        {/* Diálogo de edición de bordado por partida. La `key` fuerza el remount al
            cambiar de partida, garantizando estado limpio sin reset manual. */}
        <EditEmbroideryDialog
          key={embroideryEditIndex ?? 'embroidery-edit'}
          open={isEmbroideryEditOpen}
          onOpenChange={handleEmbroideryEditOpenChange}
          item={embroideryEditIndex !== null ? (watchedItems?.[embroideryEditIndex] ?? null) : null}
          allowedPositions={rulesForIndex(embroideryEditIndex).bordado}
          onSave={handleEmbroideryEditSave}
        />

        {/* Diálogo de edición de reflejante por partida. La `key` fuerza el remount al
            cambiar de partida, garantizando estado limpio sin reset manual. */}
        <EditReflectiveDialog
          key={reflectiveEditIndex ?? 'reflective-edit'}
          open={isReflectiveEditOpen}
          onOpenChange={handleReflectiveEditOpenChange}
          item={reflectiveEditIndex !== null ? (watchedItems?.[reflectiveEditIndex] ?? null) : null}
          itemIndex={reflectiveEditIndex}
          allowedPositions={rulesForIndex(reflectiveEditIndex).reflejante}
          onSave={handleReflectiveEditSave}
        />

        {/* Diálogo de edición de tallas por partida. La `key` fuerza el remount al
            cambiar de partida, garantizando estado limpio sin reset manual. */}
        <EditSizesDialog
          key={sizesEditIndex ?? 'sizes-edit'}
          open={isSizesEditOpen}
          onOpenChange={handleSizesEditOpenChange}
          item={sizesEditIndex !== null ? (watchedItems?.[sizesEditIndex] ?? null) : null}
          itemIndex={sizesEditIndex}
          sizes={sizes}
          codigo={sizesEditProduct?.codigo?.trim() ?? ""}
          codProscai={sizesEditProduct?.cod_proscai?.trim() ?? ""}
          product={sizesEditProduct}
          onSave={handleSizesEditSave}
          monedaCodigo={monedaCodigo}
        />

        <AssignColorDialog
          open={colorAssignIndex !== null}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setColorAssignIndex(null);
          }}
          item={(() => {
            const target = colorAssignIndex !== null ? watchedItems?.[colorAssignIndex] : undefined;
            return target?.tipo === "catalogo" ? target : null;
          })()}
          productsById={productsById}
          onSave={(updatedItem) => {
            if (colorAssignIndex === null) return;
            update(colorAssignIndex, updatedItem);
            setColorAssignIndex(null);
          }}
        />

        <AddProductDialog
          key={`${editIndex ?? "new"}-${dialogVariant}`}
          monedaCodigo={monedaCodigo}
          open={isAddProductsOpen}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) {
              setEditIndex(null);
            }
            setIsAddProductsOpen(nextOpen);
          }}
          onAddItems={(items) => append(items)}
          onUpdateItem={
            editIndex !== null
              ? (item) => {
                update(editIndex, item);
              }
              : undefined
          }
          initialItem={editIndex !== null ? watchedItems?.[editIndex] : null}
          firstPartidaNumber={(editIndex ?? watchedItems?.length ?? 0) + 1}
          startStep={editIndex !== null ? "sizes" : undefined}
          variant={dialogVariant}
          sizes={sizes}
          resolvedProducts={products}
          onProductsPicked={onProductsPicked}
          companyId={muestraCompanyId}
          matrizCompatibilidad={matrizCompatibilidad}
        />

        {/* Detalle de productos */}
        <div className="flex-1 overflow-auto -mx-6 px-6 pb-2 border-b border-slate-200 dark:border-slate-800">
          <table className="w-full min-w-300 border-collapse text-left">
            <caption className="sr-only">
              Tabla de partidas de la cotización con acciones para editar o eliminar
            </caption>
            <thead className="sticky top-0 z-10 bg-slate-50/95 dark:bg-zinc-900/95 backdrop-blur shadow-sm">
              <tr>
                <th className="p-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider w-10 text-center">
                  #
                </th>
                <th className="p-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider w-24">
                  ID
                </th>
                <th className="p-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider min-w-40">
                  Descripción
                </th>
                <th className="p-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider w-32">
                  Color
                </th>
                <th className="p-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider w-56">
                  Tallas
                </th>
                <th className="p-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider w-20 text-center">
                  Bordado
                </th>
                <th className="p-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider w-20 text-center">
                  Reflejante
                </th>
                <th className="p-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider w-24 text-center">
                  Corte Manga
                </th>
                <th className="p-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider w-24 text-right">
                  Cantidad
                </th>
                <th className="p-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider w-32 text-right">
                  Precio
                </th>
                <th className="p-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider w-20 text-right">
                  Desc %
                </th>
                <th className="p-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider w-28 text-right">
                  Importe
                </th>
                <th className="p-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {fields.length === 0 ? (
                <tr>
                  <td
                    colSpan={13}
                    className="p-6 text-center text-sm text-slate-500 dark:text-slate-400"
                  >
                    No hay productos agregados.
                  </td>
                </tr>
              ) : (
                fields.map((field: { id: string }, index: number) => {
                  const productoIdError = getFieldError(getError(`items.${index}.productoId`));
                  const descripcionError = getFieldError(getError(`items.${index}.descripcion`));
                  const cantidadError = getFieldError(getError(`items.${index}.cantidad`));
                  const precioError = getFieldError(getError(`items.${index}.precio`));
                  const descuentoError = getFieldError(getError(`items.${index}.descuento`));
                  const importeError = getFieldError(getError(`items.${index}.importe`));
                  const colorIdError = getFieldError(getError(`items.${index}.colorId`));

                  const currentItem = watchedItems?.[index];
                  const missingColorState = getMissingColorState(currentItem, productsById);
                  const tallasLabel =
                    currentItem?.tallas && currentItem.tallas.length > 0
                      ? currentItem.tallas
                        .map(
                          (talla: { nombre: string; cantidad: number }) =>
                            `${talla.nombre} (${talla.cantidad})`
                        )
                        .join(", ")
                      : "—";
                  const bordadoLabel = currentItem?.bordados?.activo ? "Sí" : "No";
                  const reflejanteLabel = currentItem?.reflejantes?.activo ? "Sí" : "No";
                  const llevaCorteManga = Boolean(currentItem?.lleva_corte_manga);
                  // Lo que admite la categoría de esta partida (CO-04 / CO-05).
                  const lineRules = rulesForIndex(index);
                  const corteMangaAdmitido = admitsProcess(lineRules.corte_manga);
                  // Lo que la partida ya lleva y su categoría no admite: se marca
                  // aquí y bloquea el guardado (ver `getProcessCompatibilityIssues`).
                  const processIssueByField = new Map(
                    (currentItem ? getLineProcessIssues(currentItem, lineRules) : []).map(
                      (issue) => [issue.field, issue.message]
                    )
                  );
                  const bordadoIssue = processIssueByField.get("bordados");
                  const reflejanteIssue = processIssueByField.get("reflejantes");
                  const corteMangaIssue = processIssueByField.get("lleva_corte_manga");
                  const cantidad = Number(currentItem?.cantidad) || 0;
                  const precio = Number(currentItem?.precio) || 0;
                  const descuento = Number(currentItem?.descuento) || 0;
                  // Mismo bruto que `normalizeItem` y los totales: con precios por
                  // talla cargados (edición, EC-1128), Σ cantidad × precio de cada
                  // talla; sin ellos, `cantidad × precio`.
                  const linePricing = resolveQuoteFormLinePricing({
                    cantidad,
                    precio,
                    loadedLinePrice: currentItem?.loadedLinePrice,
                    tallas: currentItem?.tallas,
                  });
                  const amount = linePricing.amount;
                  const descuentoAmount = amount * (descuento / 100);
                  const calculatedImporte = Number((amount - descuentoAmount).toFixed(2));

                  return (
                    <tr
                      key={field.id}
                      className="group hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
                    >
                      <td className="p-2 text-center text-xs text-slate-400 select-none">
                        {index + 1}
                      </td>
                      <td className="p-2">
                        <div className="space-y-1">
                          {/* Una partida de MUESTRA no tiene id de catálogo:
                              en vez del "—" se marca con el mismo badge que usa
                              la columna "Tipo" del listado, para que ambas
                              vistas nombren y coloreen igual. */}
                          {currentItem?.tipo === "muestra" ? (
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${muestraBadge.className}`}
                            >
                              {muestraBadge.label}
                            </span>
                          ) : (
                            <div
                              className={`text-xs font-medium text-slate-700 dark:text-slate-200 ${productoIdError ? "text-rose-600 dark:text-rose-400" : ""}`}
                            >
                              {currentItem?.productoId || "—"}
                            </div>
                          )}
                          {productoIdError && (
                            <p className="text-[10px] text-rose-600 dark:text-rose-400">
                              {productoIdError.message}
                            </p>
                          )}
                        </div>
                      </td>
                      <td className="p-2">
                        <div className="space-y-1">
                          <div
                            className={`text-xs text-slate-600 dark:text-slate-300 ${descripcionError ? "text-rose-600 dark:text-rose-400" : ""}`}
                          >
                            {currentItem?.descripcion || "—"}
                          </div>
                          {descripcionError && (
                            <p className="text-[10px] text-rose-600 dark:text-rose-400">
                              {descripcionError.message}
                            </p>
                          )}
                          {/* Códigos del producto: distinguen homónimos del
                              catálogo oficial (EC-1058). */}
                          <QuoteLineProductCodes product={findLineProduct(currentItem, productsById)} />
                        </div>
                      </td>
                      {/* Columna Color. Una partida de catálogo sin color cuyo
                          producto tiene variantes la exige el backend al enviar
                          a revisión, autorizar y editar en mesa de control
                          (EC-641): se marca aquí y se ofrece asignarla. Un color
                          ya elegido no se cambia desde esta celda. */}
                      <td className="p-2" data-error-field={`items.${index}.colorId`}>
                        {currentItem?.colorNombre ? (
                          <div className="inline-flex items-center gap-1.5">
                            <span
                              className="shrink-0 w-3.5 h-3.5 rounded-full border border-black/10 dark:border-white/10 shadow-sm"
                              style={{ backgroundColor: currentItem.colorHex ?? "#e5e7eb" }}
                              aria-hidden="true"
                            />
                            <span className="text-xs text-slate-600 dark:text-slate-300 truncate max-w-24">
                              {currentItem.colorNombre}
                            </span>
                          </div>
                        ) : missingColorState === "assignable" ? (
                          <div className="space-y-1">
                            <button
                              type="button"
                              onClick={() => setColorAssignIndex(index)}
                              aria-label={`Asignar color a la partida ${index + 1}`}
                              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                                colorIdError
                                  ? "border-rose-300 text-rose-600 hover:bg-rose-50 dark:border-rose-700 dark:text-rose-400 dark:hover:bg-rose-900/20"
                                  : "border-amber-300 text-amber-700 hover:bg-amber-50 dark:border-amber-700 dark:text-amber-400 dark:hover:bg-amber-900/20"
                              }`}
                            >
                              <span
                                className="w-3 h-3 rounded-full border-2 border-dashed border-current"
                                aria-hidden="true"
                              />
                              Asignar color
                            </button>
                            <p
                              className={`text-[10px] ${colorIdError ? "text-rose-600 dark:text-rose-400" : "text-amber-700 dark:text-amber-400"}`}
                            >
                              {colorIdError?.message ?? "Requiere color"}
                            </p>
                          </div>
                        ) : colorIdError ? (
                          // Producto sin variantes activas o no cargado: solo se
                          // marca si un 400 real del backend lo señaló, con el
                          // mensaje de su estado (ver `requiredColor`).
                          <p className="text-[10px] max-w-32 text-rose-600 dark:text-rose-400">
                            {colorIdError.message}
                          </p>
                        ) : (
                          <span className="text-xs text-slate-400 dark:text-slate-600">—</span>
                        )}
                      </td>
                      <td className="p-2">
                        <div className="flex items-start gap-1">
                          <span
                            className="text-xs text-slate-500 dark:text-slate-400 whitespace-normal wrap-break-word"
                            aria-label="Tallas del producto"
                          >
                            {tallasLabel}
                          </span>
                          {/* Sirve a catálogo y a muestra por igual: el diálogo
                              resuelve por sí mismo la clave sintética de una
                              partida sin `productoId`. Completa el trío con los
                              lápices de bordado y reflejante, que ya operaban
                              sobre muestras. */}
                          <button
                            type="button"
                            onClick={() => openSizesEdit(index)}
                            aria-label="Editar tallas del producto"
                            title="Editar tallas"
                            className="shrink-0 text-slate-300 hover:text-sky-500 dark:text-slate-600 dark:hover:text-sky-400 transition-colors cursor-pointer p-0.5 rounded mt-px"
                          >
                            <EditIcon className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                      <td className="p-2">
                        <div className="flex items-center justify-center gap-1">
                          <span
                            className={`text-xs ${bordadoIssue ? "text-rose-600 dark:text-rose-400" : "text-slate-500 dark:text-slate-400"}`}
                          >
                            {bordadoLabel}
                          </span>
                          <button
                            type="button"
                            onClick={() => openEmbroideryEdit(index)}
                            aria-label="Editar configuración de bordado"
                            title="Editar bordado"
                            className="text-slate-300 hover:text-sky-500 dark:text-slate-600 dark:hover:text-sky-400 transition-colors cursor-pointer p-0.5 rounded"
                          >
                            <EditIcon className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                        {bordadoIssue && (
                          <p className="mt-1 text-[10px] text-center text-rose-600 dark:text-rose-400">
                            {bordadoIssue}
                          </p>
                        )}
                      </td>
                      <td className="p-2">
                        <div className="flex items-center justify-center gap-1">
                          <span
                            className={`text-xs ${reflejanteIssue ? "text-rose-600 dark:text-rose-400" : "text-slate-500 dark:text-slate-400"}`}
                          >
                            {reflejanteLabel}
                          </span>
                          <button
                            type="button"
                            onClick={() => openReflectiveEdit(index)}
                            aria-label="Editar configuración de reflejante"
                            title="Editar reflejante"
                            className="text-slate-300 hover:text-sky-500 dark:text-slate-600 dark:hover:text-sky-400 transition-colors cursor-pointer p-0.5 rounded"
                          >
                            <EditIcon className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                        {reflejanteIssue && (
                          <p className="mt-1 text-[10px] text-center text-rose-600 dark:text-rose-400">
                            {reflejanteIssue}
                          </p>
                        )}
                      </td>
                      {/* Corte de manga: se alterna en línea sobre la partida, sin diálogo.
                          Es una bandera booleana suelta (no un objeto con especificaciones
                          como bordado/reflejante), así que basta con reescribir el item. */}
                      <td className="p-2">
                        <div className="flex items-center justify-center">
                          {/* Una prenda que no admite corte de manga no ofrece la
                              casilla; si ya lo trae marcado, se sigue viendo para
                              poder quitarlo. */}
                          {corteMangaAdmitido || llevaCorteManga ? (
                            <input
                              type="checkbox"
                              // `name` con la ruta del error: el resumen del
                              // Guardar lleva la vista hasta aquí.
                              name={`items.${index}.lleva_corte_manga`}
                              className="w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500 cursor-pointer"
                              checked={llevaCorteManga}
                              aria-label={`Corte de manga en la partida ${index + 1}`}
                              title="Corte de manga"
                              onChange={(event) => {
                                if (!currentItem) return;
                                update(index, {
                                  ...currentItem,
                                  lleva_corte_manga: event.target.checked,
                                });
                              }}
                            />
                          ) : (
                            <span
                              className="text-xs text-slate-300 dark:text-slate-600"
                              title="Esta prenda no admite corte de manga"
                            >
                              —
                            </span>
                          )}
                        </div>
                        {corteMangaIssue && (
                          <p className="mt-1 text-[10px] text-center text-rose-600 dark:text-rose-400">
                            {corteMangaIssue}
                          </p>
                        )}
                      </td>
                      <td className="p-2">
                        <div className="space-y-1">
                          <div
                            className={`text-xs text-right text-slate-600 dark:text-slate-300 ${cantidadError ? "text-rose-600 dark:text-rose-400" : ""}`}
                          >
                            {cantidad || 0}
                          </div>
                          {cantidadError && (
                            <p className="text-[10px] text-rose-600 dark:text-rose-400 text-right">
                              {cantidadError.message}
                            </p>
                          )}
                        </div>
                      </td>
                      <td className="p-2">
                        <div className="space-y-1">
                          <div className="flex items-center justify-end gap-1">
                            {monedaCodigo && (
                              <span className="text-[10px] font-medium text-slate-400" aria-hidden="true">
                                {monedaCodigo}
                              </span>
                            )}
                            <MoneyInput
                              key={resetCount}
                              plain
                              aria-label={monedaCodigo ? `Precio unitario en ${monedaCodigo}` : "Precio unitario"}
                              value={precio}
                              onValueChange={(raw) => {
                                const nextValue = Number(raw);
                                const nextPrecio = Number.isNaN(nextValue) ? 0 : nextValue;
                                if (currentItem) {
                                  update(index, { ...currentItem, precio: nextPrecio });
                                }
                                clearFieldErrors(`items.${index}.precio`);
                              }}
                              onBlur={() => {
                                if (currentItem) {
                                  update(index, { ...currentItem });
                                }
                              }}
                              className={`w-28 bg-transparent border rounded px-2 py-0.5 text-xs text-right text-slate-600 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-sky-500 ${
                                precioError
                                  ? "border-rose-400 dark:border-rose-500 text-rose-600 dark:text-rose-400"
                                  : "border-slate-300 dark:border-slate-700"
                              }`}
                            />
                          </div>
                          {precioError && (
                            <p className="text-[10px] text-rose-600 dark:text-rose-400 text-right">
                              {precioError.message}
                            </p>
                          )}
                          {/* Tallas con precio distinto del renglón (p. ej. una
                              recompra): el precio del renglón solo no explica el
                              importe. Un precio común se pinta solo; si no, el rango. */}
                          {linePricing.sizePricesDifferFromLine && (
                            <div className="text-[10px] text-right leading-tight space-y-0.5">
                              <p className="text-slate-500 dark:text-slate-400 tabular-nums">
                                Por talla:{" "}
                                {linePricing.hasMixedPrices
                                  ? formatQuotePriceRange(linePricing.range, (value) =>
                                      formatQuoteAmount(value, monedaCodigo)
                                    )
                                  : formatQuoteAmount(linePricing.range.min, monedaCodigo)}
                              </p>
                              <p className="text-amber-700 dark:text-amber-400">
                                Cambiar el precio lo aplica a todas las tallas.
                              </p>
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="p-2">
                        <div className="space-y-1">
                          <div
                            className={`text-xs text-right text-slate-600 dark:text-slate-300 ${descuentoError ? "text-rose-600 dark:text-rose-400" : ""}`}
                          >
                            {descuento}
                          </div>
                          {descuentoError && (
                            <p className="text-[10px] text-rose-600 dark:text-rose-400 text-right">
                              {descuentoError.message}
                            </p>
                          )}
                        </div>
                      </td>
                      <td className="p-2">
                        <div className="space-y-1">
                          <div
                            className={`text-xs text-right text-slate-600 dark:text-slate-300 ${importeError ? "text-rose-600 dark:text-rose-400" : ""}`}
                          >
                            {formatQuoteAmount(calculatedImporte, monedaCodigo)}
                          </div>
                          {importeError && (
                            <p className="text-[10px] text-rose-600 dark:text-rose-400 text-right">
                              {importeError.message}
                            </p>
                          )}
                        </div>
                      </td>
                      <td className="p-2 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => remove(index)}
                            aria-label="Eliminar partida"
                            disabled={isRemovalBlocked(currentItem)}
                            title={
                              isRemovalBlocked(currentItem) ? removalBlockedReason : undefined
                            }
                            className="text-slate-400 hover:text-rose-500 transition-colors cursor-pointer p-1 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:text-slate-400"
                          >
                            ✕
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-2 pt-2 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <div className="text-slate-400">
            {fields.length} {plural(fields.length, "partida", "partidas")}
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
        <div className="lg:col-span-1 bg-white dark:bg-zinc-900 rounded-3xl p-6 border border-slate-200 dark:border-white/5 shadow-sm space-y-6">
          <div className="space-y-4">
            <div className="flex flex-col  justify-between text-xs">
              <span className="text-[10px] uppercase font-bold text-slate-400">
                Documento Relacionado
              </span>
              <span className="text-xs text-right font-medium text-slate-700 dark:text-slate-200">
                {watchedDocRelacionado}
              </span>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="text-[10px] uppercase font-bold text-slate-400">
                Usuario Captura
              </span>
              <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                {userName}
              </span>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="text-[10px] uppercase font-bold text-slate-400">
                Fecha Captura
              </span>
              <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                {watchedFecha || todayStr}
              </span>
            </div>

            <div className="space-y-1">
              <p className="text-[10px] uppercase font-bold text-slate-400">
                Observaciones
              </p>
              <form.Field name="observaciones">
                {(field) => (
                  <textarea
                    rows={3}
                    placeholder="Notas de la cotización..."
                    aria-label="Observaciones"
                    className="w-full bg-white dark:bg-black/20 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs resize-none focus:outline-none"
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("observaciones");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("observaciones", field.state.value);
                    }}
                  />
                )}
              </form.Field>
            </div>
          </div>
        </div>

        <div className="lg:col-span-3 bg-white dark:bg-zinc-900 rounded-3xl p-6 border border-slate-200 dark:border-white/5 shadow-sm">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div className="space-y-4">
              <h3 className="text-sm font-semibold text-slate-800 dark:text-white">
                Cargos Adicionales
              </h3>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] uppercase font-bold text-slate-400">
                    Flete
                  </label>
                  <form.Field name="flete">
                    {(field) => {
                      const amountError = getFieldError(getError("flete"));
                      return (
                        <div>
                          <div className="relative">
                            <span className="absolute left-2 top-1.5 text-xs text-slate-400">
                              {monedaCodigo ?? ""}
                            </span>
                            <MoneyInput
                              key={resetCount}
                              plain
                              aria-label="Flete"
                              aria-invalid={Boolean(amountError)}
                              aria-describedby={amountError ? "flete-error" : undefined}
                              className={`w-full bg-slate-50 dark:bg-black/20 border rounded-lg pl-11 pr-2 py-1.5 text-sm text-right focus:outline-none focus:ring-1 focus:ring-sky-500 ${
                                amountError
                                  ? "border-rose-400 dark:border-rose-500"
                                  : "border-slate-200 dark:border-slate-800"
                              }`}
                              name={field.name}
                              value={field.state.value}
                              onValueChange={(raw) => {
                                const nextValue = Number(raw);
                                field.handleChange(Number.isNaN(nextValue) ? 0 : nextValue);
                                clearFieldErrors("flete");
                              }}
                              onBlur={() => {
                                field.handleBlur();
                                validateField("flete", field.state.value);
                              }}
                            />
                          </div>
                          {amountError && (
                            <p id="flete-error" className="mt-1 text-[10px] text-rose-600 dark:text-rose-400">
                              {amountError.message}
                            </p>
                          )}
                        </div>
                      );
                    }}
                  </form.Field>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] uppercase font-bold text-slate-400">
                    Seguros
                  </label>
                  <form.Field name="seguros">
                    {(field) => {
                      const amountError = getFieldError(getError("seguros"));
                      return (
                        <div>
                          <div className="relative">
                            <span className="absolute left-2 top-1.5 text-xs text-slate-400">
                              {monedaCodigo ?? ""}
                            </span>
                            <MoneyInput
                              key={resetCount}
                              plain
                              aria-label="Seguros"
                              aria-invalid={Boolean(amountError)}
                              aria-describedby={amountError ? "seguros-error" : undefined}
                              className={`w-full bg-slate-50 dark:bg-black/20 border rounded-lg pl-11 pr-2 py-1.5 text-sm text-right focus:outline-none focus:ring-1 focus:ring-sky-500 ${
                                amountError
                                  ? "border-rose-400 dark:border-rose-500"
                                  : "border-slate-200 dark:border-slate-800"
                              }`}
                              name={field.name}
                              value={field.state.value}
                              onValueChange={(raw) => {
                                const nextValue = Number(raw);
                                field.handleChange(Number.isNaN(nextValue) ? 0 : nextValue);
                                clearFieldErrors("seguros");
                              }}
                              onBlur={() => {
                                field.handleBlur();
                                validateField("seguros", field.state.value);
                              }}
                            />
                          </div>
                          {amountError && (
                            <p id="seguros-error" className="mt-1 text-[10px] text-rose-600 dark:text-rose-400">
                              {amountError.message}
                            </p>
                          )}
                        </div>
                      );
                    }}
                  </form.Field>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] uppercase font-bold text-slate-400">
                    A cuenta (Anticipo)
                  </label>
                  <form.Field name="anticipo">
                    {(field) => {
                      const amountError = getFieldError(getError("anticipo"));
                      return (
                        <div>
                          <div className="relative">
                            <span className="absolute left-2 top-1.5 text-xs text-slate-400">
                              {monedaCodigo ?? ""}
                            </span>
                            <MoneyInput
                              key={resetCount}
                              plain
                              aria-label="Anticipo"
                              aria-invalid={Boolean(amountError)}
                              aria-describedby={amountError ? "anticipo-error" : undefined}
                              className={`w-full bg-slate-50 dark:bg-black/20 border rounded-lg pl-11 pr-2 py-1.5 text-sm text-right focus:outline-none focus:ring-1 focus:ring-sky-500 text-rose-500 font-medium ${
                                amountError
                                  ? "border-rose-400 dark:border-rose-500"
                                  : "border-slate-200 dark:border-slate-800"
                              }`}
                              name={field.name}
                              value={field.state.value}
                              onValueChange={(raw) => {
                                const nextValue = Number(raw);
                                field.handleChange(Number.isNaN(nextValue) ? 0 : nextValue);
                                clearFieldErrors("anticipo");
                              }}
                              onBlur={() => {
                                field.handleBlur();
                                validateField("anticipo", field.state.value);
                              }}
                            />
                          </div>
                          {amountError && (
                            <p id="anticipo-error" className="mt-1 text-[10px] text-rose-600 dark:text-rose-400">
                              {amountError.message}
                            </p>
                          )}
                        </div>
                      );
                    }}
                  </form.Field>
                </div>
              </div>

              <hr className="border-slate-200 dark:border-slate-700" />

              <h3 className="text-sm font-semibold text-slate-800 dark:text-white">
                Servicios Extras
              </h3>
              <div className="space-y-3" data-error-anchor="servicios_extras">
                {extraServices.map((service, index) => {
                  const nombreError = getFieldError(getError(`servicios_extras.${index}.nombre`));
                  const montoError = getFieldError(getError(`servicios_extras.${index}.monto`));
                  const quantityError = getFieldError(getError(`servicios_extras.${index}.cantidad`));

                  return (
                    <div key={service.id} className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <FormInput
                          variant="compact"
                          type="text"
                          name={`servicios_extras.${index}.nombre`}
                          placeholder="Nombre del servicio"
                          value={service.nombre}
                          onChange={(e) => {
                            const value = e.target.value;
                            setExtraServices((prev) =>
                              prev.map((current) =>
                                current.id === service.id
                                  ? { ...current, nombre: value }
                                  : current
                              )
                            );
                            clearFieldErrors(`servicios_extras.${index}.nombre`);
                          }}
                          aria-invalid={Boolean(nombreError)}
                          error={nombreError}
                          forceUppercase
                        />
                      </div>
                      <div className="shrink-0 w-36">
                        <MoneyInput
                          variant="compact"
                          name={`servicios_extras.${index}.monto`}
                          aria-label="Monto del servicio"
                          value={service.monto}
                          onValueChange={(rawValue) => {
                            const nextValue = rawValue === "" ? 0 : Number(rawValue);
                            setExtraServices((prev) =>
                              prev.map((current) =>
                                current.id === service.id
                                  ? {
                                      ...current,
                                      monto: Number.isNaN(nextValue) ? 0 : nextValue,
                                    }
                                  : current
                              )
                            );
                            clearFieldErrors(`servicios_extras.${index}.monto`);
                          }}
                          aria-invalid={Boolean(montoError)}
                          error={montoError}
                          leading={monedaCodigo ?? undefined}
                          className="text-right"
                        />
                      </div>
                      <div className="shrink-0 w-16">
                        <FormInput
                          variant="compact"
                          type="number"
                          inputMode="numeric"
                          min={1}
                          step={1}
                          name={`servicios_extras.${index}.cantidad`}
                          aria-label="Cantidad del servicio"
                          placeholder="Cant."
                          value={service.cantidad}
                          onChange={(e) => {
                            const rawValue = e.target.value;
                            const nextValue = rawValue === "" ? 0 : Number(rawValue);
                            setExtraServices((prev) =>
                              prev.map((current) =>
                                current.id === service.id
                                  ? {
                                      ...current,
                                      cantidad: Number.isNaN(nextValue)
                                        ? 0
                                        : Math.trunc(nextValue),
                                    }
                                  : current
                              )
                            );
                            clearFieldErrors(`servicios_extras.${index}.cantidad`);
                          }}
                          aria-invalid={Boolean(quantityError)}
                          error={quantityError}
                          forceUppercase={false}
                          className="text-right"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setExtraServices((prev) => prev.filter((s) => s.id !== service.id));
                          clearFieldErrors("servicios_extras");
                        }}
                        aria-label="Eliminar servicio"
                        disabled={
                          Boolean(removalBlockedReason) &&
                          index < removalBlockedExtraServicesCount
                        }
                        title={
                          index < removalBlockedExtraServicesCount
                            ? removalBlockedReason
                            : undefined
                        }
                        className="mt-0.5 text-slate-400 hover:text-rose-500 transition-colors cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:text-slate-400"
                      >
                        ✕
                      </button>
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    setExtraServices((prev) => [
                      ...prev,
                      { id: crypto.randomUUID(), nombre: "", monto: 0, cantidad: 1 },
                    ]);
                    clearFieldErrors("servicios_extras");
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 hover:text-sky-700 cursor-pointer transition-colors ease-in-out duration-200"
                >
                  <PlusIcon className="w-3.5 h-3.5" />
                  Agregar Servicio
                </button>
              </div>
            </div>

            <div className="space-y-3 pl-0 md:pl-8 md:border-l border-slate-100 dark:border-slate-800">
              <QuoteFormSubtotalRows
                subtotal={subtotal}
                descuentoTotal={descuentoTotal}
                monedaCodigo={monedaCodigo}
              />
              {totalsNotice}
              <div className="flex justify-between items-center text-sm">
                <span className="text-slate-500">IEPS</span>
                <span className="font-medium font-mono text-slate-700 dark:text-slate-200">
                  {formatQuoteAmount(iepsAmount, monedaCodigo)}
                </span>
              </div>
              <div className="flex justify-between items-center text-sm">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="text-slate-500">Moneda</span>
                  <div className="w-52 min-w-0">
                    <form.Field name="moneda">
                      {(field) => (
                        <FormSelect
                          className="px-2 py-1.5 text-xs bg-slate-100 dark:bg-white/10 rounded-lg"
                          aria-label="Moneda"
                          options={currencyOptions}
                          name={field.name}
                          value={field.state.value}
                          onChange={(event) => {
                            const nextValue = Number(event.target.value);
                            field.handleChange(Number.isNaN(nextValue) ? 0 : nextValue);
                            clearFieldErrors("moneda");
                          }}
                          onBlur={() => {
                            field.handleBlur();
                            validateField("moneda", field.state.value);
                          }}
                          error={getFieldError(getError("moneda"))}
                        />
                      )}
                    </form.Field>
                  </div>
                </div>
                <span className="font-medium font-mono text-slate-700 dark:text-slate-200" />
              </div>
              <div className="flex justify-between items-center text-sm">
                {/* Tasa fija, no editable en ningún flujo (ver `IVA_TASA_FIJA`). */}
                <div className="flex items-center gap-2">
                  <span className="text-slate-500">IVA</span>
                  <span className="px-2 py-1 text-xs font-medium rounded-lg bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300">
                    {IVA_TASA_FIJA}%
                  </span>
                </div>
                <span className="font-medium font-mono text-slate-700 dark:text-slate-200">
                  {formatQuoteAmount(ivaAmount, monedaCodigo)}
                </span>
              </div>
              <div className="border-t border-slate-200 dark:border-slate-700 my-2 pt-2">
                <div className="flex justify-between items-center">
                  <span className="text-lg font-bold text-slate-800 dark:text-white">
                    Gran Total
                  </span>
                  <span className="text-2xl font-bold font-mono text-sky-600 dark:text-sky-400">
                    {formatQuoteAmount(granTotal, monedaCodigo)}
                  </span>
                </div>
                <div className="flex justify-between items-center mt-1">
                  <span className="text-xs text-slate-400">Saldo Pendiente</span>
                  <span className="text-sm font-medium font-mono text-slate-500">
                    {formatQuoteAmount(saldoPendiente, monedaCodigo)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <QuoteFormErrorSummaryDialog {...errorSummaryProps} />

      <div className="flex justify-end gap-3 pb-8">
        <FormCancelButton
          onClick={handleClear}
          disabled={isPending}
        />
        <FormSubmitButton
          isPending={isPending}
          loadingLabel="Guardando..."
        >
          {submitLabel}
        </FormSubmitButton>
      </div>
    </form>
  );
}

// Wrapper de creación — usa el hook de creación y renderiza el contenido compartido
export default function QuoteForm() {
  const hookResult = useQuoteForm();
  // Misma empresa con la que `useQuoteForm` arma el payload (`pedido.empresa`).
  const selectedCompanyId = useSessionCompanyId();
  // Sin sucursal válida el guardado se bloquea (`useQuoteForm`); se avisa desde
  // el principio y no solo al pulsar Guardar. Misma consulta en caché que el hook.
  return (
    <QuoteFormContent
      {...hookResult}
      capabilities={QUOTE_FORM_CAPABILITIES.createQuote}
      muestraCompanyId={selectedCompanyId ?? undefined}
      topNotice={<WorkspaceBranchNotice documento={QUOTE_SUCURSAL_DOCUMENT} />}
    />
  );
}
