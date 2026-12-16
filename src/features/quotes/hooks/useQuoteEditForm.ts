"use client";

import { useForm, useStore } from "@tanstack/react-form";
import { AxiosError } from "axios";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFormSubmitLock } from "@/src/hooks/useFormSubmitLock";
import { getLocalTodayDate } from "@/src/utils/formatDate";
import { quoteCaptureDateKey } from "../utils/quoteCaptureDate";
import toast from "react-hot-toast";
import type { Customer } from "../../customers/interfaces/customer.interface";
import { useCurrencies } from "../../currency/hooks/useCurrencies";
import { getCurrencyLabel } from "@/src/features/currency/utils/currencyLookup";
import { useCustomerAddresses } from "../../customers/hooks/useCustomerAddresses";
import type { CustomerAddress } from "../../customers/interfaces/customer-address.interface";
import type { FormFieldError } from "../../../utils/getFieldError";
import {
  quoteFormSchema,
  quoteSubmitSchema,
  type QuoteFormValues,
} from "../schemas/quote.schema";
import {
  type QuoteById,
  type QuoteCreate,
  type QuoteItem,
  type QuoteOnboardingContext,
  type QuoteOnboardingProduct,
  type QuotePaymentCondition,
} from "../interfaces/quote.interface";
import { deriveTiposServicio } from "../utils/deriveTiposServicio";
import { TIPO_PEDIDO } from "../../orders/constants/pedidoStatus";
import { IVA_TASA_FIJA } from "../constants/iva";
import { useQuoteOnboardingContext } from "./useQuoteOnboardingData";
import { useResolvedQuoteProducts } from "./useResolvedQuoteProducts";
import { lineProductIds } from "../utils/resolvedQuoteProducts";
import { useValidWorkspaceBranchId } from "../../workspace/hooks/useValidWorkspaceBranchId";
import {
  getSinSucursalMessage,
  WORKSPACE_BRANCH_LOADING_MESSAGE,
} from "../../workspace/utils/workspaceBranchMessages";
import {
  isQuoteSucursalMissing,
  QUOTE_SUCURSAL_DOCUMENT,
  resolveQuoteSucursal,
} from "../utils/quoteSucursal";
import { useSatInfo } from "../../sat/hooks/useSatInfo";
import { useSizes } from "../../sizes/hooks/useSizes";
import { useQuote } from "./useQuote";
import { createEmptyValues, deriveTipoPedido, type ExtraService } from "./useQuoteForm";
import { useUpdateQuote } from "./useUpdateQuote";
import {
  isQuoteCrossRuleField,
  useQuoteCrossRules,
  useRevalidateAnticipoOnTotalChange,
} from "./useQuoteCrossRules";
import {
  collectQuoteSubmitIssues,
  useQuoteSubmitErrorSummary,
} from "./useQuoteSubmitErrorSummary";
import { nonNegativeAmount } from "../utils/quoteAmounts";
import { withMirroredShippingPhones } from "../utils/shippingPhones";
import { EMPTY_MATRIZ } from "../utils/processCompatibility";
import type { QuoteValidationIssue } from "../utils/quoteValidationErrors";
import { canEditQuote } from "../utils/quoteStatusRules";
import {
  getQuoteEditLoadState,
  QUOTE_EDIT_REFETCH_ERROR_MESSAGE,
  quoteLoadErrorKind,
} from "../utils/quoteEditLoadState";
import { mapQuoteDetalleToItem } from "../utils/mapQuoteDetalleToItem";
import { computeCarriedDiscountSubtotals } from "../utils/quoteFormSubtotals";
import {
  keepLoadedSizePricesForSameLine,
  resolveQuoteFormLinePricing,
} from "../utils/quoteFormLinePricing";
import { buildMuestraDetalle } from "../utils/buildMuestraDetalle";
import { scrollToFirstValidationError } from "../utils/scrollToFirstValidationError";
import {
  getPathValue,
  normalizeItem,
  setErrorByPath,
  type ErrorNode,
} from "../utils/quoteFormErrorTree";

// ─── Catálogos y constantes compartidas ────────────────────────────────────────

const PAYMENT_CONDITION_OPTIONS: { value: QuotePaymentCondition; label: string }[] = [
  { value: "100_anticipo", label: "100% Anticipo" },
  { value: "50_anticipo", label: "50% Anticipo" },
  { value: "vendedor_autoriza", label: "Vendedor autoriza" },
  { value: "pago_antes_embarque", label: "Pago antes de embarque" },
  { value: "por_confirmar", label: "Por confirmar" },
  { value: "otra_cantidad", label: "Otra cantidad" },
];

const DEFAULT_USO_CFDI_VALUE = "G03";
const DEFAULT_USO_CFDI_LABEL = "G03 - Gastos en general";

type OnboardingCustomer = QuoteOnboardingContext["busqueda"]["clientes"][number];

// ─── Utilidades de mapeo ───────────────────────────────────────────────────────

// Convierte las banderas booleanas de condición de pago al enum QuotePaymentCondition
const reverseMapCondicionPago = (quote: QuoteById): QuotePaymentCondition => {
  if (quote.anticipo_total) return "100_anticipo";
  if (quote.anticipo_parcial) return "50_anticipo";
  if (quote.vendedor_autoriza) return "vendedor_autoriza";
  if (quote.pago_antes_embarque) return "pago_antes_embarque";
  if (quote.por_confirmar) return "por_confirmar";
  if (quote.otra_cantidad) return "otra_cantidad";
  return "100_anticipo";
};


// Construye los valores iniciales del formulario a partir de una cotización existente
const mapQuoteByIdToFormValues = (
  quote: QuoteById,
  todayStr: string,
  userName: string,
  customer?: OnboardingCustomer,
  regimenesFiscales?: { value: string; label: string }[],
  productsById?: ReadonlyMap<number, QuoteOnboardingProduct>
): QuoteFormValues => {
  const oc = quote.oc ?? "";
  const docRelacionado = `cotización-oc${oc.trim()}`;

  // Resuelve el código de régimen fiscal desde los catálogos
  const regimenFiscal = (() => {
    if (!customer) return "";
    const regimen = regimenesFiscales?.find(
      (r) => r.value === String(customer.sat_regimen_fiscal_id)
    );
    return regimen?.value ?? customer.sat_regimen_fiscal__codigo ?? "";
  })();

  return {
    clienteBusqueda: quote.cliente_razon_social || quote.cliente_nombre || "",
    clienteNombre: quote.cliente_nombre || "",
    razonSocial: quote.cliente_razon_social || "",
    // Los campos de facturación fiscal se obtienen del cliente registrado en los catálogos.
    rfc: customer?.rfc ?? "",
    regimenFiscal,
    direccionFiscal: customer?.direccion_fiscal ?? "",
    coloniaFiscal: customer?.colonia ?? "",
    codigoPostalFiscal: customer?.codigo_postal ?? "",
    ciudadFiscal: customer?.ciudad ?? "",
    estadoFiscal: customer?.estado ?? "",
    persona_pagos: quote.persona_pagos || "",
    correo_facturas: quote.correo_facturas || "",
    telefono_pagos: quote.telefono_pagos || "",
    oc,
    forma_pago: quote.forma_pago || "03",
    metodo_pago: quote.metodo_pago || "PUE",
    uso_cfdi: quote.uso_cfdi || DEFAULT_USO_CFDI_VALUE,
    referenciarOcFactura: false,
    condicionPago: reverseMapCondicionPago(quote),
    condicionPagoMonto: Number(quote.monto) || 0,
    fecha: quoteCaptureDateKey(quote.created_at, todayStr),
    agente: userName,
    // Valor inicial nada más: en cuanto hay partidas lo sobrescribe
    // `deriveTipoPedido`, igual que en el alta. Como el mapeo ya rehidrata las
    // muestras con `tipo: "muestra"`, abrir y guardar no reclasifica nada.
    tipo_pedido: quote.tipo_pedido ?? TIPO_PEDIDO.PEDIDO_DE_VENTA,
    destinatario: quote.destinatario || "",
    empresaEnvio: quote.empresa_envio || "",
    telefonoEnvio: quote.telefono_envio || "",
    celularEnvio: quote.celular_envio || "",
    direccionEnvio: quote.direccion_envio || "",
    coloniaEnvio: quote.colonia_envio || "",
    codigoPostalEnvio: quote.codigo_postal || "",
    ciudadEnvio: quote.ciudad_envio || "",
    estadoEnvio: quote.estado_envio || "",
    referenciasEnvio: quote.referencias || "",
    enviarDomicilioFiscal: false,
    usarMismoTelefono: false,
    embarcarConOtrosPedidos: false,
    embarque_parcial: Boolean(quote.embarque_parcial),
    comentarios_parcialidad: quote.comentarios_parcialidad || "",
    servicioEnvioActivo: Number(quote.envio) > 0,
    envio: Number(quote.envio) || 0,
    programaBordadosActivo: Number(quote.programa_bordados) > 0,
    programa_bordados: Number(quote.programa_bordados) || 0,
    bordadoPantalonesExtrasActivo: Number(quote.bordado_pantalones_extras) > 0,
    bordado_pantalones_extras: Number(quote.bordado_pantalones_extras) || 0,
    serigrafiaActivo: Number(quote.serigrafia) > 0,
    serigrafia: Number(quote.serigrafia) || 0,
    reflejanteActivo: Number(quote.reflejante) > 0,
    reflejante: Number(quote.reflejante) || 0,
    bordado_logotipo: Boolean(quote.bordado_logotipo),
    estatusPedido: "Pendiente",
    docRelacionado,
    observaciones: quote.observaciones || "",
    flete: Number(quote.flete) || 0,
    seguros: Number(quote.seguros) || 0,
    anticipo: Number(quote.anticipo) || 0,
    // Se ignora la tasa guardada (una cotización vieja puede traer 8 o 0): el
    // IVA es fijo y así el resumen muestra desde el inicio lo que se guardará.
    iva: IVA_TASA_FIJA,
    moneda: quote.moneda || 0,
    items: (quote.detalles ?? []).map((d) => mapQuoteDetalleToItem(d, productsById)),
  };
};

// ─── Utilidades de validación y scroll ────────────────────────────────────────

type QuoteField = keyof QuoteFormValues;

// ─── Hook principal ────────────────────────────────────────────────────────────

export function useQuoteEditForm(quoteId: number) {
  const router = useRouter();
  const { data: session } = useSession();
  const { data: currencies, isLoading: isCurrenciesLoading } = useCurrencies();
  // Contexto del onboarding (clientes, catálogos), en paralelo con la
  // cotización; sus productos, por id, en cuanto llegan sus partidas (EC-1045).
  const {
    data: onboardingData,
    isLoading: isContextLoading,
    isFetching: isContextFetching,
    isInitialError: isContextError,
    refetch: refetchContext,
  } = useQuoteOnboardingContext();
  const { data: satInfo } = useSatInfo();
  const { sizes, isLoading: isSizesLoading, isInitialError: isErrorSizes } = useSizes();
  // Respaldo de la sucursal solo para una cotización que no la trae (ver
  // `resolveQuoteSucursal`). Su carga solo entra en el gate del formulario en
  // ese caso: con la sucursal propia, la lista no se usa y no se espera.
  const {
    branchId: workspaceBranchId,
    isLoading: isWorkspaceBranchLoading,
    isError: isWorkspaceBranchError,
  } = useValidWorkspaceBranchId();

  // Consulta de la cotización a editar
  const {
    data: quoteData,
    isLoading: isQuoteLoading,
    isFetching: isQuoteFetching,
    isFetchedAfterMount: isQuoteFetchedAfterMount,
    latestError: latestQuoteError,
    refetch: refetchQuote,
  } = useQuote(quoteId, "cotizaciones", {
    // Aquí lo que se ve son los cambios del usuario, no "datos anteriores": el
    // formulario se llena una sola vez y una relectura no lo toca.
    refetchErrorMessage: QUOTE_EDIT_REFETCH_ERROR_MESSAGE,
  });
  const resolvedProducts = useResolvedQuoteProducts(lineProductIds(quoteData?.detalles));
  const { loadedProductsById } = resolvedProducts;
  const isOnboardingLoading = isContextLoading || resolvedProducts.isLoading;
  const isEditableQuoteStatus = canEditQuote(quoteData?.estatus);
  /* 404/403: denegaciones DEFINITIVAS del backend — la cotización no existe
   * (404) o el backend autenticó la petición y la denegó explícitamente (403).
   * Este hook es el punto AUTORITATIVO de verificación de acceso: el guard del
   * servidor (quoteEditAccess.server) solo valida la forma del id, porque en
   * esta topología `auth-jwt` vive en el dominio del backend y nunca llega al
   * servidor de Next — solo el navegador tiene credenciales. Ambas denegaciones
   * redirigen al listado igual que un estatus no editable, pero AVISANDO por
   * toast: quien llega por un enlace (p. ej. desde una oportunidad cuya
   * cotización creó otra persona) debe saber por qué no la ve. El redirect por
   * estatus sigue siendo silencioso.
   *
   * La denegación solo cuenta si la respondió una consulta de ESTE montaje
   * (`isFetchedAfterMount`). Al volver a abrir el enlace, la caché puede traer
   * el 404/403 de un intento anterior mientras la relectura apenas empieza: con
   * ese error viejo no se avisa ni se redirige (se sigue cargando), porque el
   * acceso pudo cambiar entretanto —p. ej. le transfirieron la cotización—. */
  /* Se decide con el error de la ÚLTIMA lectura (`latestError`), no con el
   * definitivo que `useQuote` recuerda: un 500 después de un 404/403 de antes
   * es un fallo técnico con reintento, no una denegación. */
  const {
    accessDenied: quoteAccessDenied,
    shouldRedirect: shouldRedirectToQuotesList,
    loadFailed: quoteLoadFailed,
  } = getQuoteEditLoadState({
    hasQuote: Boolean(quoteData),
    isEditableStatus: isEditableQuoteStatus,
    latestErrorKind: quoteLoadErrorKind(latestQuoteError),
    isFetchedAfterMount: isQuoteFetchedAfterMount,
  });

  const userName = session?.user?.name || "Usuario";
  const sellerName = userName;
  const todayStr = getLocalTodayDate();
  const formRef = useRef<HTMLFormElement | null>(null);
  // Sin "hoy" en `fecha` mientras carga la cotización: la Fecha Captura real
  // (`created_at`) llega con `form.reset`, y mostrar hoy antes sería un salto.
  const emptyValues = useMemo(() => createEmptyValues("", userName), [userName]);

  const customers = useMemo(
    () => onboardingData?.busqueda.clientes ?? [],
    [onboardingData?.busqueda.clientes]
  );
  const isCustomersLoading = isOnboardingLoading;

  const [errorTree, setErrorTree] = useState<ErrorNode>({});
  const [isAddProductsOpen, setIsAddProductsOpen] = useState(false);
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [isCustomerDialogOpen, setIsCustomerDialogOpen] = useState(false);
  /**
   * Salida tras un guardado correcto: `onSubmit` la marca antes de que el
   * candado se suelte y `useFormSubmitLock` deja de enviar (ver su doc: cubre
   * envíos programáticos, no un Enter). Se declara antes de `useForm` porque
   * su `onSubmit` la escribe.
   */
  const leavingRef = useRef(false);
  const [isEditSuccessVisible, setIsEditSuccessVisible] = useState(false);
  const [isRouteTransitioning, setIsRouteTransitioning] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState(0);
  const [customerSelectedFromSearch, setCustomerSelectedFromSearch] = useState(false);
  const [extraServices, setExtraServices] = useState<ExtraService[]>([]);

  // Estado de diálogos de edición por partida
  const [embroideryEditIndex, setEmbroideryEditIndex] = useState<number | null>(null);
  const [isEmbroideryEditOpen, setIsEmbroideryEditOpen] = useState(false);
  const [reflectiveEditIndex, setReflectiveEditIndex] = useState<number | null>(null);
  const [isReflectiveEditOpen, setIsReflectiveEditOpen] = useState(false);
  const [sizesEditIndex, setSizesEditIndex] = useState<number | null>(null);
  const [isSizesEditOpen, setIsSizesEditOpen] = useState(false);

  // Inicializa los servicios extras cuando se carga la cotización
  const [extraServicesInitialized, setExtraServicesInitialized] = useState(false);

  // Valores derivados de la cotización cargada para usarlos como defaultValues.
  // Depende de onboardingData para hidratar los campos de facturación desde el cliente.
  const initialFormValues = useMemo(() => {
    if (!quoteData || !onboardingData || !loadedProductsById || shouldRedirectToQuotesList) {
      return null;
    }
    const matchedCustomer = onboardingData.busqueda.clientes.find(
      (c) => c.id === quoteData.cliente
    );
    return mapQuoteByIdToFormValues(
      quoteData,
      todayStr,
      userName,
      matchedCustomer,
      onboardingData.catalogos.regimenes_fiscales,
      loadedProductsById
    );
  }, [quoteData, todayStr, userName, onboardingData, loadedProductsById, shouldRedirectToQuotesList]);

  /**
   * Descuento global GUARDADO (EC-1085): las partidas se hidratan con descuento
   * 0 (`mapQuoteDetalleToItem`), así que recalcularlo desde ellas lo borraba al
   * guardar. Se arrastra como en Mesa de Control
   * (`computeCarriedDiscountSubtotals`).
   *
   * Es el de la MISMA lectura con la que se llena el formulario (el primer
   * `initialFormValues`, que el efecto de abajo pasa a `form.reset`): una
   * relectura durante la edición no mueve el formulario, así que tampoco el
   * descuento ni los totales que se van a guardar. Se fija en render, no en un
   * efecto (`react-hooks/set-state-in-effect`), y antes de `useForm` porque su
   * `onSubmit` lo lee (ver CLAUDE.md, EC-676).
   */
  const [descuentoSnapshot, setDescuentoSnapshot] = useState<number | null>(null);
  if (initialFormValues && descuentoSnapshot === null) {
    setDescuentoSnapshot(Number(quoteData?.descuento_global) || 0);
  }
  const storedDescuentoGlobal = descuentoSnapshot ?? 0;

  /**
   * IEPS GUARDADO. El formulario no lo captura, pero una recompra lo copia del
   * pedido: se arrastra igual que el descuento (de la misma lectura) y se
   * reenvía como el MISMO string que devolvió el servidor. Mandarlo en "0.00"
   * lo borraba en cada edición. Desde nucleo-erp#1838 el servidor lo suma a la
   * base del IVA, así que también entra en el total que se pinta, el que se
   * envía y la regla del anticipo.
   */
  const [iepsSnapshot, setIepsSnapshot] = useState<string | null>(null);
  if (initialFormValues && iepsSnapshot === null) {
    setIepsSnapshot(quoteData?.ieps || "0.00");
  }
  const storedIeps = iepsSnapshot ?? "0.00";
  const iepsAmount = Number(storedIeps) || 0;

  // Redirige inmediatamente si la cotización no es editable para evitar acceso directo por URL.
  useEffect(() => {
    if (!shouldRedirectToQuotesList) return;
    // `id` fijo: el efecto puede correr dos veces (StrictMode) y debe avisar una.
    if (quoteAccessDenied) {
      toast.error("No tienes acceso a esta cotización", { id: "quote-edit-access-denied" });
    }
    router.replace("/sales/quotes");
  }, [shouldRedirectToQuotesList, quoteAccessDenied, router]);

  // Inicializa el cliente seleccionado y los servicios extras una sola vez al cargar la cotización.
  // Hacerlo dentro del render provoca rerenders extra justo cuando el formulario intenta hidratarse.
  useEffect(() => {
    if (!quoteData || !initialFormValues || extraServicesInitialized || shouldRedirectToQuotesList) {
      return;
    }

    setSelectedCustomerId(quoteData.cliente || 0);
    setCustomerSelectedFromSearch((quoteData.cliente ?? 0) > 0);
    setExtraServices(
      (quoteData.servicios_extras ?? []).map((s) => ({
        id: String(s.id),
        nombre: s.nombre,
        monto: Number(s.monto) || 0,
        cantidad: s.cantidad,
      }))
    );
    setExtraServicesInitialized(true);
  }, [extraServicesInitialized, initialFormValues, quoteData, shouldRedirectToQuotesList]);

  const { addresses: customerAddresses } = useCustomerAddresses({
    customerId: selectedCustomerId,
    enabled: customerSelectedFromSearch && selectedCustomerId > 0,
  });

  // showForm espera a que la cotización, los catálogos y la bootstrap inicial del modo edición estén listos.
  const showForm =
    Boolean(initialFormValues) &&
    extraServicesInitialized &&
    !isOnboardingLoading &&
    !isCurrenciesLoading;

  // Aplica los errores de validación del servidor al árbol de errores del formulario
  const applyServerValidationIssues = useCallback((issues: QuoteValidationIssue[]) => {
    const nextErrors: ErrorNode = {};
    issues.forEach((issue) => {
      setErrorByPath(
        nextErrors,
        issue.path.split(".").filter(Boolean),
        issue.message
      );
    });
    setErrorTree((prev) => ({ ...prev, ...nextErrors }));
    const issuePaths = issues.map((issue) => issue.path).filter(Boolean);
    if (formRef.current) {
      requestAnimationFrame(() => {
        if (!formRef.current) return;
        scrollToFirstValidationError(formRef.current, issuePaths);
      });
    }
  }, []);

  const { mutateAsync: updateQuoteMutation, isPending: isUpdatingQuote } = useUpdateQuote({
    onValidationError: applyServerValidationIssues,
  });

  // TanStack Form inicializado con valores vacíos bien tipados para mantener inputs siempre controlados.
  // Se hidrata con la cotización real mediante form.reset() en el useEffect de inicialización.
  const form = useForm({
    defaultValues: initialFormValues ?? emptyValues,
    onSubmit: async ({ value }) => {
      // La sucursal sale del registro o del contexto, no de un campo: se revisa
      // ANTES que el resto, como en el alta, para no hacer corregir todo el
      // formulario y bloquear al final (EC-753).
      // `empresa` es la del registro; sin ella no hay qué enviar (el backend
      // tampoco deja editar una cotización sin empresa).
      const empresa = quoteData?.empresa;
      if (empresa == null) {
        toast.error("Esta cotización no tiene empresa asignada; no se puede guardar.", {
          id: "quote-sin-empresa",
        });
        return;
      }
      if (!quoteData?.sucursal && isWorkspaceBranchLoading) {
        toast.error(WORKSPACE_BRANCH_LOADING_MESSAGE, { id: "quote-sin-sucursal" });
        return;
      }
      const sucursal = resolveQuoteSucursal(quoteData?.sucursal, workspaceBranchId);
      if (sucursal === null) {
        toast.error(getSinSucursalMessage(isWorkspaceBranchError, QUOTE_SUCURSAL_DOCUMENT), {
          id: "quote-sin-sucursal",
        });
        return;
      }

      // Con "Usar el mismo teléfono" se validan y envían los teléfonos derivados.
      const parsed = quoteSubmitSchema.safeParse({
        ...withMirroredShippingPhones(value),
        servicios_extras: extraServices,
      });

      // eslint-disable-next-line @typescript-eslint/no-use-before-define -- crossRules (hook que necesita form) se declara abajo; binding no primitivo, ver CLAUDE.md (EC-701)
      const anticipoIssue = crossRules.getAnticipoIssue(value);
      const submitIssues = collectQuoteSubmitIssues(
        parsed.success ? [] : parsed.error.issues,
        value,
        anticipoIssue,
        // Procesos que la categoría de la partida no admite (CO-04 / CO-05).
        {
          matriz: onboardingData?.catalogos.matriz_compatibilidad ?? EMPTY_MATRIZ,
          products: resolvedProducts.products,
        },
      );
      if (submitIssues.length > 0) {
        const nextErrors: ErrorNode = {};
        submitIssues.forEach((issue) => {
          if (issue.path.length === 0) return;
          setErrorByPath(nextErrors, issue.path, issue.message);
        });
        // eslint-disable-next-line @typescript-eslint/no-use-before-define -- crossRules (hook que necesita form) se declara abajo; binding no primitivo, ver CLAUDE.md (EC-701)
        crossRules.markCrossRulesFired(submitIssues, nextErrors);
        setErrorTree(nextErrors);
        // Resumen de errores; al cerrarlo, la vista va al primer campo inválido.
        // eslint-disable-next-line @typescript-eslint/no-use-before-define -- showErrorSummary sale de un hook declarado abajo; binding no primitivo, ver CLAUDE.md (EC-701)
        showErrorSummary(submitIssues);
        return;
      }
      // Inalcanzable (un schema fallido siempre trae issues); estrecha el tipo.
      if (!parsed.success) return;

      setErrorTree({});
      const normalizedItems = (parsed.data.items ?? []).map(normalizeItem);
      // `subtotal` bruto; IVA y total sobre la base sin descuento (EC-1084/1085).
      const { subtotal, descuentoTotal, baseSubtotal } = computeCarriedDiscountSubtotals(
        normalizedItems,
        storedDescuentoGlobal,
      );

      const servicioEnvio = parsed.data.servicioEnvioActivo ? (parsed.data.envio ?? 0) : 0;
      const programaBordados = parsed.data.programaBordadosActivo
        ? (parsed.data.programa_bordados ?? 0)
        : 0;
      const bordadoPantalones = parsed.data.bordadoPantalonesExtrasActivo
        ? (parsed.data.bordado_pantalones_extras ?? 0)
        : 0;
      const serigrafia = parsed.data.serigrafiaActivo ? (parsed.data.serigrafia ?? 0) : 0;
      const reflejante = parsed.data.reflejanteActivo ? (parsed.data.reflejante ?? 0) : 0;
      const extraServicesTotal = parsed.data.servicios_extras.reduce(
        (sum, service) => sum + (service.monto ?? 0) * (service.cantidad ?? 0),
        0
      );
      const extras =
        (parsed.data.flete ?? 0) +
        (parsed.data.seguros ?? 0) +
        iepsAmount +
        servicioEnvio +
        programaBordados +
        bordadoPantalones +
        serigrafia +
        reflejante +
        extraServicesTotal;
      const ivaRateDecimal = IVA_TASA_FIJA / 100;
      const ivaAmount = Number(((baseSubtotal + extras) * ivaRateDecimal).toFixed(2));
      const granTotal = Number((baseSubtotal + extras + ivaAmount).toFixed(2));
      const saldoPendiente = Number((granTotal - (parsed.data.anticipo ?? 0)).toFixed(2));

      const totals = {
        subtotal: Number(subtotal.toFixed(2)),
        descuentoTotal: Number(descuentoTotal.toFixed(2)),
        ivaAmount,
        granTotal,
        saldoPendiente,
        flete: Number((parsed.data.flete ?? 0).toFixed(2)),
        seguro: Number((parsed.data.seguros ?? 0).toFixed(2)),
        anticipo: Number((parsed.data.anticipo ?? 0).toFixed(2)),
        ivaRate: ivaRateDecimal,
      };

      const mapCondicionPagoFlags = (condicion: QuotePaymentCondition) => ({
        anticipo_total: condicion === "100_anticipo",
        anticipo_parcial: condicion === "50_anticipo",
        vendedor_autoriza: condicion === "vendedor_autoriza",
        pago_antes_embarque: condicion === "pago_antes_embarque",
        por_confirmar: condicion === "por_confirmar",
        otra_cantidad: condicion === "otra_cantidad",
      });

      const detalle = (parsed.data.items ?? []).map((item) => {
        const llevaBordado = Boolean(item.bordados?.activo);
        // Misma derivación que en el alta (`useQuoteForm`): los dos hooks
        // arman este bloque por separado —son copias, no un helper compartido—
        // y ambos POSTean al mismo endpoint de onboarding, así que el campo
        // tiene que salir de los dos o la edición borraría lo que puso el alta.
        const ubicaciones = llevaBordado
          ? item.bordados?.especificaciones?.map((spec) => ({
              codigo: spec.posicionCodigo,
              descripcion_posicion: spec.posicionPersonalizada?.trim() || null,
              ancho_cm: Math.max(0, Number(spec.ancho) || 0),
              alto_cm: Math.max(0, Number(spec.alto) || 0),
              color_hilo: spec.colorHilo ?? null,
              pantones: spec.pantones ?? null,
              imagen: spec.imagen,
              nuevo_ponchado: spec.nuevoPonchado,
              serigrafia: spec.serigrafia,
              sublimado: spec.sublimado,
              dtf: spec.dtf,
              revelado: spec.revelado,
            })) ?? []
          : [];
        const bordadoConfig = {
          ubicaciones,
          notas: llevaBordado ? item.bordados?.observaciones ?? "" : "",
          tipos_servicio: deriveTiposServicio(ubicaciones),
        };
        const llevaReflejante = Boolean(item.reflejantes?.activo);
        const reflejanteConfig = llevaReflejante
          ? item.reflejantes?.especificaciones?.map((spec) => ({
              opcion: spec.opcion,
              posicion: spec.posicion,
              tipo: spec.tipo,
            })) ?? []
          : [];
        const llevaCorteManga = Boolean(item.lleva_corte_manga);
        const corteMangaConfig = llevaCorteManga ? { tipo: "1" } : null;
        const precioRenglon = String(Number(item.precio).toFixed(2));
        // Precio EFECTIVO de cada talla, siempre: el cargado mientras el del
        // renglón no cambie; si no, el del renglón. Omitirlo dejaría que el
        // servidor lo dedujera por su llave y guardara otro (EC-1128).
        const { sizePricesToSend } = resolveQuoteFormLinePricing(item);
        const tallas =
          item.tallas?.map((t, sizeIndex) => ({
            talla: t.tallaId,
            cantidad: Math.max(0, Number(t.cantidad) || 0),
            precio_unitario: sizePricesToSend[sizeIndex] ?? precioRenglon,
            lleva_bordado: llevaBordado,
            bordado_config: bordadoConfig,
            lleva_reflejante: llevaReflejante,
            reflejante_config: reflejanteConfig,
            lleva_corte_manga: llevaCorteManga,
            corte_manga_config: corteMangaConfig,
          })) ?? [];
        const precio_unitario = precioRenglon;

        // `tipo` es SOLO DE FORMULARIO y no se copia al payload: se lee aquí
        // para decidir la forma de la partida y se queda fuera del objeto.
        if (item.tipo === "muestra") {
          return buildMuestraDetalle(item, tallas, precio_unitario);
        }

        return {
          producto: item.productoId,
          precio_unitario,
          color_id: item.colorId ?? null,
          tallas,
        };
      });

      const quoteUpdatePayload: QuoteCreate = {
        pedido: {
          empresa,
          sucursal,
          cliente: selectedCustomerId > 0 ? selectedCustomerId : null,
          moneda: parsed.data.moneda || 1,
          persona_pagos: parsed.data.persona_pagos ?? "",
          correo_facturas: parsed.data.correo_facturas ?? "",
          telefono_pagos: parsed.data.telefono_pagos ?? "",
          forma_pago: parsed.data.forma_pago ?? "",
          metodo_pago: parsed.data.metodo_pago ?? "",
          uso_cfdi: parsed.data.uso_cfdi ?? "",
          tipo_pedido: deriveTipoPedido(parsed.data.items),
          estatus:
            parsed.data.estatusPedido === "Pendiente"
              ? 1
              : parsed.data.estatusPedido === "Parcial"
                ? 2
                : parsed.data.estatusPedido === "Completo"
                  ? 3
                  : 4,
          ...mapCondicionPagoFlags(parsed.data.condicionPago ?? "100_anticipo"),
          oc: parsed.data.oc?.trim() || "",
          monto: parsed.data.condicionPagoMonto ? String(parsed.data.condicionPagoMonto) : "0",
          cliente_razon_social: parsed.data.razonSocial || "",
          cliente_nombre: parsed.data.clienteNombre || "",
          cliente_rfc: parsed.data.rfc || "",
          cliente_regimen_fiscal: parsed.data.regimenFiscal
            ? Number(parsed.data.regimenFiscal)
            : 1,
          cliente_direccion_fiscal: parsed.data.direccionFiscal || "",
          cliente_colonia: parsed.data.coloniaFiscal || "",
          cliente_codigo_postal: parsed.data.codigoPostalFiscal || "",
          cliente_ciudad: parsed.data.ciudadFiscal || "",
          cliente_estado: parsed.data.estadoFiscal || "",
          destinatario: parsed.data.destinatario || "",
          empresa_envio: parsed.data.empresaEnvio || "",
          telefono_envio: parsed.data.telefonoEnvio || "",
          celular_envio: parsed.data.celularEnvio || "",
          direccion_envio: parsed.data.direccionEnvio || "",
          colonia_envio: parsed.data.coloniaEnvio || "",
          codigo_postal: parsed.data.codigoPostalEnvio || "",
          ciudad_envio: parsed.data.ciudadEnvio || "",
          estado_envio: parsed.data.estadoEnvio || "",
          referencias: parsed.data.referenciasEnvio || "",
          embarque_parcial: Boolean(parsed.data.embarque_parcial),
          comentarios_parcialidad: parsed.data.embarque_parcial
            ? parsed.data.comentarios_parcialidad || ""
            : "",
          observaciones: parsed.data.observaciones || "",
          envio: servicioEnvio ? String(servicioEnvio.toFixed(2)) : "0.00",
          programa_bordados: programaBordados ? String(programaBordados.toFixed(2)) : "0.00",
          bordado_pantalones_extras: bordadoPantalones
            ? String(bordadoPantalones.toFixed(2))
            : "0.00",
          serigrafia: serigrafia ? String(serigrafia.toFixed(2)) : "0.00",
          reflejante: reflejante ? String(reflejante.toFixed(2)) : "0.00",
          bordado_logotipo: Boolean(parsed.data.bordado_logotipo),
          flete: parsed.data.flete ? String(parsed.data.flete.toFixed(2)) : "0.00",
          seguros: parsed.data.seguros ? String(parsed.data.seguros.toFixed(2)) : "0.00",
          anticipo: parsed.data.anticipo ? String(parsed.data.anticipo.toFixed(2)) : "0.00",
          subtotal: totals.subtotal ? String(totals.subtotal.toFixed(2)) : "0.00",
          descuento_global: totals.descuentoTotal
            ? String(totals.descuentoTotal.toFixed(2))
            : "0.00",
          ieps: storedIeps,
          iva: IVA_TASA_FIJA,
          gran_total: totals.granTotal ? String(totals.granTotal.toFixed(2)) : "0.00",
          activo: true,
          cotizacion: { id: quoteId },
        },
        detalle,
        servicios_extras: parsed.data.servicios_extras.map((service) => ({
          nombre: service.nombre ?? "",
          monto: String((service.monto ?? 0).toFixed(2)),
          cantidad: service.cantidad ?? 0,
        })),
      };

      try {
        await updateQuoteMutation({ quoteId, payload: quoteUpdatePayload });
      } catch (error) {
        if (error instanceof AxiosError && error.response?.status === 400) {
          return;
        }
        return;
      }

      // Un reenvío ahora repetiría la misma edición (ver `leavingRef`).
      leavingRef.current = true;
      setIsEditSuccessVisible(true);
      setIsRouteTransitioning(true);
      router.push("/sales/quotes");
    },
  });

  // Reglas cruzadas del schema (condición de pago → monto, embarque parcial →
  // comentarios): se reevalúan fuera del submit. Ver `useQuoteCrossRules`.
  // El gran total se lee en vivo para la regla del anticipo (EC-563, CO-03).
  // eslint-disable-next-line @typescript-eslint/no-use-before-define -- granTotal (primitivo del store) se calcula abajo; el hook no se compila y, compilado, el compilador rechaza esta lectura en vez de memoizarla, ver CLAUDE.md (EC-701)
  const crossRules = useQuoteCrossRules(() => form.state.values, setErrorTree, () => granTotal);
  const { showErrorSummary, errorSummaryProps } = useQuoteSubmitErrorSummary(formRef);

  // Hidrata el formulario con los valores de la cotización en cuanto están disponibles.
  // Se ejecuta una sola vez gracias al ref de guardia.
  const wasInitializedRef = useRef(false);
  useEffect(() => {
    if (initialFormValues && !wasInitializedRef.current) {
      wasInitializedRef.current = true;
      form.reset(initialFormValues);
      crossRules.resetCrossRules();
    }
  }, [form, initialFormValues, crossRules]);

  // Snapshot reactivo de valores del formulario
  const values = useStore(form.baseStore, (state) => state.values);
  const wasEnviarDomicilioFiscalRef = useRef(values.enviarDomicilioFiscal);

  // Sincroniza datos de envío cuando se usa domicilio fiscal
  // Los teléfonos NO se copian (EC-563, T-021): el fiscal no trae teléfono de
  // envío, y copiar "Teléfono pagos" solo se hace a petición con la casilla
  // "Usar el mismo teléfono".
  useEffect(() => {
    if (values.enviarDomicilioFiscal) {
      form.setFieldValue("destinatario", values.clienteNombre || "");
      form.setFieldValue("empresaEnvio", values.razonSocial || "");
      form.setFieldValue("direccionEnvio", values.direccionFiscal || "");
      form.setFieldValue("coloniaEnvio", values.coloniaFiscal || "");
      form.setFieldValue("codigoPostalEnvio", values.codigoPostalFiscal || "");
      form.setFieldValue("ciudadEnvio", values.ciudadFiscal || "");
      form.setFieldValue("estadoEnvio", values.estadoFiscal || "");
      wasEnviarDomicilioFiscalRef.current = true;
      return;
    }
    wasEnviarDomicilioFiscalRef.current = false;
  }, [
    form,
    values.ciudadFiscal,
    values.clienteNombre,
    values.codigoPostalFiscal,
    values.coloniaFiscal,
    values.direccionFiscal,
    values.enviarDomicilioFiscal,
    values.estadoFiscal,
    values.razonSocial,
  ]);

  const watchedDocRelacionado = useMemo(
    () => `cotización-oc${(values.oc ?? "").trim()}`,
    [values.oc]
  );

  useEffect(() => {
    if (values.docRelacionado === watchedDocRelacionado) return;
    form.setFieldValue("docRelacionado", watchedDocRelacionado);
  }, [form, values.docRelacionado, watchedDocRelacionado]);

  const normalizePath = (field: string) => field.replace(/\[(\d+)\]/g, ".$1");

  const clearFieldErrors = useCallback((field: string) => {
    const path = field.replace(/\[(\d+)\]/g, ".$1").split(".");
    setErrorTree((prev) => {
      if (!prev || typeof prev !== "object") return prev;
      const next = structuredClone(prev) as ErrorNode;
      let current: unknown = next;
      for (let index = 0; index < path.length - 1; index += 1) {
        const key = path[index];
        if (!current || typeof current !== "object") return next;
        current = (current as Record<string, unknown>)[key];
      }
      if (current && typeof current === "object") {
        delete (current as Record<string, unknown>)[path[path.length - 1]];
      }
      return next;
    });
  }, []);

  const clienteSearchTerm = values.clienteBusqueda ?? "";

  const setClienteSearchTerm = (value: string) => {
    form.setFieldValue("clienteBusqueda", value);
    clearFieldErrors("clienteBusqueda");
  };

  const validateField = (field: QuoteField, value: QuoteFormValues[QuoteField]) => {
    const fieldSchema = quoteFormSchema.shape[field];
    const parsed = fieldSchema.safeParse(value);
    // El schema de UN campo no ve las reglas cruzadas (0 pasa `min(0)`, ""
    // pasa `.optional()`): sin esto, salir del campo borraba su error aunque
    // la regla siguiera rota.
    if (parsed.success && isQuoteCrossRuleField(field) && crossRules.validateCrossRuleOnBlur(field, value)) {
      return false;
    }
    if (parsed.success) {
      // En un campo de regla cruzada el blur solo retira el error PROPIO de la
      // regla: uno del servidor (el del anticipo trae el mismo texto) se queda
      // hasta que se edite el campo, que lo limpia en su `onChange`.
      if (isQuoteCrossRuleField(field)) {
        crossRules.clearOwnCrossRuleError(field);
      } else {
        clearFieldErrors(field);
      }
      return true;
    }
    setErrorTree((prev) => {
      const next = structuredClone(prev) as ErrorNode;
      next[field] = { message: parsed.error.issues[0]?.message ?? "Valor inválido" };
      return next;
    });
    return false;
  };

  const getError = (field: string): FormFieldError | undefined => {
    const value = getPathValue(errorTree, normalizePath(field));
    if (value && typeof value === "object" && "message" in value) {
      return value as FormFieldError;
    }
    return undefined;
  };

  // Derivados de totales
  const watchedItems = useMemo(() => values.items ?? [], [values.items]);

  // Mismo mecanismo que el alta: el select de tipo refleja en vivo si hay
  // alguna partida de muestra. El submit vuelve a derivarlo por su cuenta.
  const derivedTipoPedido = deriveTipoPedido(watchedItems);
  useEffect(() => {
    if (values.tipo_pedido !== derivedTipoPedido) {
      form.setFieldValue("tipo_pedido", derivedTipoPedido);
    }
  }, [derivedTipoPedido, form, values.tipo_pedido]);

  const { subtotal, descuentoTotal, ivaAmount, granTotal, saldoPendiente } = useMemo(() => {
    // MISMA cuenta que el submit (`computeCarriedDiscountSubtotals`).
    const {
      subtotal: nextSubtotal,
      descuentoTotal: nextDescuentoTotal,
      baseSubtotal: nextBaseSubtotal,
    } = computeCarriedDiscountSubtotals(watchedItems, storedDescuentoGlobal);
    const servicioEnvioTotal = values.servicioEnvioActivo ? Number(values.envio) || 0 : 0;
    const programaBordadosTotal = values.programaBordadosActivo
      ? Number(values.programa_bordados) || 0
      : 0;
    const bordadoPantalonesTotal = values.bordadoPantalonesExtrasActivo
      ? Number(values.bordado_pantalones_extras) || 0
      : 0;
    const serigrafiaTotal = values.serigrafiaActivo ? Number(values.serigrafia) || 0 : 0;
    const reflejanteTotal = values.reflejanteActivo ? Number(values.reflejante) || 0 : 0;
    const extraServicesTotal = extraServices.reduce(
      (sum, service) => sum + (Number(service.monto) || 0) * (Number(service.cantidad) || 0),
      0
    );
    const extras =
      nonNegativeAmount(values.flete) +
      nonNegativeAmount(values.seguros) +
      iepsAmount +
      servicioEnvioTotal +
      programaBordadosTotal +
      bordadoPantalonesTotal +
      serigrafiaTotal +
      reflejanteTotal +
      extraServicesTotal;
    const nextIvaAmount = Number(((nextBaseSubtotal + extras) * (IVA_TASA_FIJA / 100)).toFixed(2));
    const nextGranTotal = Number((nextBaseSubtotal + extras + nextIvaAmount).toFixed(2));
    const nextSaldoPendiente = Number(
      (nextGranTotal - nonNegativeAmount(values.anticipo)).toFixed(2)
    );
    return {
      subtotal: nextSubtotal,
      descuentoTotal: nextDescuentoTotal,
      ivaAmount: nextIvaAmount,
      granTotal: nextGranTotal,
      saldoPendiente: nextSaldoPendiente,
    };
  }, [
    watchedItems,
    values.anticipo,
    values.bordadoPantalonesExtrasActivo,
    values.bordado_pantalones_extras,
    values.envio,
    values.flete,
    values.programaBordadosActivo,
    values.programa_bordados,
    values.reflejante,
    values.reflejanteActivo,
    values.serigrafia,
    values.serigrafiaActivo,
    values.seguros,
    values.servicioEnvioActivo,
    extraServices,
    storedDescuentoGlobal,
    iepsAmount,
  ]);

  useRevalidateAnticipoOnTotalChange(crossRules, granTotal);

  const fields = useMemo(
    () =>
      watchedItems.map((item: QuoteItem, index: number) => ({
        id: `${item.productoId || "item"}-${index}`,
      })),
    [watchedItems]
  );

  // API estilo field-array para tabla de productos
  const append = (itemOrItems: QuoteItem | QuoteItem[]) => {
    const incomingItems = Array.isArray(itemOrItems) ? itemOrItems : [itemOrItems];
    if (incomingItems.length === 0) return;
    const normalizedItems = incomingItems.map(normalizeItem);
    const currentItems = form.state.values.items ?? [];
    form.setFieldValue("items", [...currentItems, ...normalizedItems]);
    clearFieldErrors("items");
  };

  const remove = (index: number) => {
    form.setFieldValue(
      "items",
      watchedItems.filter((_: QuoteItem, itemIndex: number) => itemIndex !== index)
    );
    // Los errores de las partidas van por índice (`items.N.*`) y quitar una
    // corre los índices: se limpian para que ninguno quede en otra fila.
    clearFieldErrors("items");
  };

  const update = (index: number, item: QuoteItem) => {
    // Otra prenda (producto, color o nombre de muestra): los precios por talla
    // cargados eran de la anterior y se descartan (EC-1128). Hoy solo «Asignar
    // color» cambia la identidad de una partida en la edición.
    const normalized = normalizeItem(keepLoadedSizePricesForSameLine(watchedItems[index], item));
    form.setFieldValue(
      "items",
      watchedItems.map((current: QuoteItem, itemIndex: number) =>
        itemIndex === index ? normalized : current
      )
    );
    clearFieldErrors(`items.${index}`);
  };

  const openEmbroideryEdit = useCallback((index: number) => {
    setEmbroideryEditIndex(index);
    setIsEmbroideryEditOpen(true);
  }, []);

  const handleEmbroideryEditSave = useCallback(
    (updatedItem: QuoteItem) => {
      if (embroideryEditIndex === null) return;
      update(embroideryEditIndex, updatedItem);
      setIsEmbroideryEditOpen(false);
      setEmbroideryEditIndex(null);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [embroideryEditIndex]
  );

  const handleEmbroideryEditOpenChange = useCallback((nextOpen: boolean) => {
    setIsEmbroideryEditOpen(nextOpen);
    if (!nextOpen) setEmbroideryEditIndex(null);
  }, []);

  const openReflectiveEdit = useCallback((index: number) => {
    setReflectiveEditIndex(index);
    setIsReflectiveEditOpen(true);
  }, []);

  const handleReflectiveEditSave = useCallback(
    (updatedItem: QuoteItem) => {
      if (reflectiveEditIndex === null) return;
      update(reflectiveEditIndex, updatedItem);
      setIsReflectiveEditOpen(false);
      setReflectiveEditIndex(null);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reflectiveEditIndex]
  );

  const handleReflectiveEditOpenChange = useCallback((nextOpen: boolean) => {
    setIsReflectiveEditOpen(nextOpen);
    if (!nextOpen) setReflectiveEditIndex(null);
  }, []);

  const openSizesEdit = useCallback((index: number) => {
    setSizesEditIndex(index);
    setIsSizesEditOpen(true);
  }, []);

  const handleSizesEditSave = useCallback(
    (updatedItem: QuoteItem) => {
      if (sizesEditIndex === null) return;
      update(sizesEditIndex, updatedItem);
      setIsSizesEditOpen(false);
      setSizesEditIndex(null);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sizesEditIndex]
  );

  const handleSizesEditOpenChange = useCallback((nextOpen: boolean) => {
    setIsSizesEditOpen(nextOpen);
    if (!nextOpen) setSizesEditIndex(null);
  }, []);

  const handleSelectShippingAddress = useCallback(
    (address: CustomerAddress) => {
      form.setFieldValue("destinatario", address.destinatario ?? "");
      form.setFieldValue("empresaEnvio", address.empresa_envio ?? "");
      form.setFieldValue("telefonoEnvio", address.telefono_envio ?? "");
      form.setFieldValue("celularEnvio", address.celular_envio ?? "");
      form.setFieldValue("direccionEnvio", address.direccion_envio ?? "");
      form.setFieldValue("coloniaEnvio", address.colonia_envio ?? "");
      form.setFieldValue("codigoPostalEnvio", address.codigo_postal ?? "");
      form.setFieldValue("ciudadEnvio", address.ciudad_envio ?? "");
      form.setFieldValue("estadoEnvio", address.estado_envio ?? "");
      form.setFieldValue("referenciasEnvio", address.referencias ?? "");
    },
    [form]
  );

  const handleSelectCustomer = useCallback(
    (customer: OnboardingCustomer, fromSearch = true) => {
      const selectedRegimen = onboardingData?.catalogos.regimenes_fiscales.find(
        (item) => item.value === String(customer.sat_regimen_fiscal_id)
      );
      const regimenValue =
        selectedRegimen?.value ??
        customer.sat_regimen_fiscal__codigo ??
        String(customer.sat_regimen_fiscal_id);
      form.setFieldValue("clienteBusqueda", customer.razon_social ?? customer.nombre ?? "");
      form.setFieldValue("clienteNombre", customer.nombre ?? "");
      form.setFieldValue("razonSocial", customer.razon_social ?? "");
      form.setFieldValue("rfc", customer.rfc ?? "");
      form.setFieldValue("regimenFiscal", regimenValue);
      form.setFieldValue("direccionFiscal", customer.direccion_fiscal ?? "");
      form.setFieldValue("coloniaFiscal", customer.colonia ?? "");
      form.setFieldValue("codigoPostalFiscal", customer.codigo_postal ?? "");
      form.setFieldValue("ciudadFiscal", customer.ciudad ?? "");
      form.setFieldValue("estadoFiscal", customer.estado ?? "");
      // Cambiar de un cliente a OTRO deja sin sentido los teléfonos de envío del
      // anterior: se vacían, sin copiar el del nuevo (EC-563, T-021). Con "Usar el
      // mismo teléfono" se siguen derivando de "Teléfono pagos". La hidratación de
      // una cotización guardada no pasa por aquí, así que no los toca.
      const nextCustomerId = Number(customer.id) || 0;
      if (selectedCustomerId > 0 && selectedCustomerId !== nextCustomerId) {
        form.setFieldValue("telefonoEnvio", "");
        form.setFieldValue("celularEnvio", "");
      }
      setSelectedCustomerId(nextCustomerId);
      setCustomerSelectedFromSearch(fromSearch);
      form.setFieldValue("telefono_pagos", customer.telefono ?? "");
      form.setFieldValue("correo_facturas", customer.correo ?? "");
      form.setFieldValue("enviarDomicilioFiscal", true);
      form.setFieldValue("destinatario", customer.nombre ?? "");
      form.setFieldValue("empresaEnvio", customer.razon_social ?? "");
      form.setFieldValue("direccionEnvio", customer.direccion_fiscal ?? "");
      form.setFieldValue("coloniaEnvio", customer.colonia ?? "");
      form.setFieldValue("codigoPostalEnvio", customer.codigo_postal ?? "");
      form.setFieldValue("ciudadEnvio", customer.ciudad ?? "");
      form.setFieldValue("estadoEnvio", customer.estado ?? "");
      clearFieldErrors("clienteBusqueda");
    },
    [clearFieldErrors, form, onboardingData?.catalogos.regimenes_fiscales, selectedCustomerId]
  );

  const handleCustomerCreated = (customer?: Customer) => {
    setIsCustomerDialogOpen(false);
    if (!customer) return;
    const satRegimen = satInfo?.regimenes_fiscales.find(
      (item) => item.id_sat_regimen_fiscal === customer.sat_regimen_fiscal
    );
    const regimenCodigo = satRegimen?.codigo ?? "";
    const regimenDescripcion = satRegimen?.descripcion ?? "";
    handleSelectCustomer(
      {
        id: Number(customer.id),
        razon_social: customer.razon_social,
        nombre: customer.nombre,
        rfc: customer.rfc,
        correo: customer.correo,
        telefono: customer.telefono,
        direccion_fiscal: customer.direccion_fiscal,
        colonia: customer.colonia,
        codigo_postal: customer.codigo_postal,
        ciudad: customer.ciudad,
        estado: customer.estado,
        sat_regimen_fiscal_id: Number(customer.sat_regimen_fiscal),
        sat_regimen_fiscal__codigo: regimenCodigo,
        sat_regimen_fiscal__descripcion: regimenDescripcion,
      },
      false
    );
  };

  // Candado del envío, guarda del reinicio y "Guardando..." (EC-753).
  const { handleFormSubmit, isSubmitLocked, isFormSubmitting } = useFormSubmitLock(form, {
    leavingRef,
  });

  // Al limpiar se restablece al estado inicial de la cotización cargada (no a valores vacíos)
  const handleReset = () => {
    // Con un envío en curso no se toca el formulario que se está enviando.
    if (isSubmitLocked()) return;
    if (initialFormValues) {
      form.reset(initialFormValues);
      // Mismo snapshot que el formulario restablecido.
      setDescuentoSnapshot(Number(quoteData?.descuento_global) || 0);
      crossRules.resetCrossRules();
      setExtraServices(
        (quoteData?.servicios_extras ?? []).map((s) => ({
          id: String(s.id),
          nombre: s.nombre,
          monto: Number(s.monto) || 0,
          cantidad: s.cantidad,
        }))
      );
      setSelectedCustomerId(quoteData?.cliente || 0);
      setCustomerSelectedFromSearch((quoteData?.cliente ?? 0) > 0);
    }
    setErrorTree({});
    toast.success("Formulario restablecido a los datos originales de la cotización");
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
  };

  const handleBack = () => {
    router.push("/sales/quotes");
  };

  const isPending = isFormSubmitting || isUpdatingQuote || isEditSuccessVisible || isRouteTransitioning;

  const itemErrors = getError("items");
  const tipoPedidoError = getError("tipo_pedido");

  // Opciones desde onboarding y catálogos
  const tiposPedidoOptions = useMemo(
    () => [
      { value: 0, label: "Seleccionar..." },
      ...(onboardingData?.catalogos.tipos_pedido ?? []),
    ],
    [onboardingData?.catalogos.tipos_pedido]
  );

  const formasPagoOptions = useMemo(
    () => [
      { value: "", label: "Seleccionar..." },
      ...(onboardingData?.catalogos.formas_pago ?? []),
    ],
    [onboardingData?.catalogos.formas_pago]
  );

  const metodosPagoOptions = useMemo(
    () => [
      { value: "", label: "Seleccionar..." },
      ...(onboardingData?.catalogos.metodos_pago ?? []),
    ],
    [onboardingData?.catalogos.metodos_pago]
  );

  const regimenFiscalOptions = useMemo(
    () => [
      { value: "", label: "Seleccionar..." },
      ...(onboardingData?.catalogos.regimenes_fiscales ?? []),
    ],
    [onboardingData?.catalogos.regimenes_fiscales]
  );

  const usoCfdiOptions = useMemo(
    () => onboardingData?.catalogos.usos_cfdi ?? [],
    [onboardingData?.catalogos.usos_cfdi]
  );

  /**
   * Código ISO de la moneda elegida (`moneda` es su id): todos los importes del
   * formulario lo muestran (EC-563, CO-02). `null` mientras no hay una elegida.
   */
  const monedaCodigo =
    (currencies ?? []).find((item) => item.id === Number(values.moneda))?.codigo_iso ?? null;

  const currencyOptions = useMemo(() => {
    const preferredCodes = ["MXN", "USD", "EUR"];
    const activeCurrencies = (currencies ?? []).filter((item) => item.activo);
    const sortedCurrencies = activeCurrencies.sort((left, right) => {
      const leftIndex = preferredCodes.indexOf(left.codigo_iso);
      const rightIndex = preferredCodes.indexOf(right.codigo_iso);
      const leftPriority = leftIndex === -1 ? Number.MAX_SAFE_INTEGER : leftIndex;
      const rightPriority = rightIndex === -1 ? Number.MAX_SAFE_INTEGER : rightIndex;
      if (leftPriority !== rightPriority) return leftPriority - rightPriority;
      return left.nombre.localeCompare(right.nombre);
    });
    return [
      { value: 0, label: "Seleccionar..." },
      ...sortedCurrencies.map((item) => ({
        value: item.id,
        label: getCurrencyLabel(item),
      })),
    ];
  }, [currencies]);

  useEffect(() => {
    if (!values.moneda && currencyOptions.length > 1) {
      form.setFieldValue("moneda", Number(currencyOptions[1].value));
    }
  }, [currencyOptions, form, values.moneda]);

  useEffect(() => {
    if (usoCfdiOptions.length === 0) return;
    const preferredCfdiOption = usoCfdiOptions.find(
      (option) =>
        option.value === DEFAULT_USO_CFDI_VALUE ||
        option.label.trim().toLowerCase() === DEFAULT_USO_CFDI_LABEL.toLowerCase()
    );
    const fallbackCfdiOption = usoCfdiOptions[0];
    const defaultCfdiValue = preferredCfdiOption?.value ?? fallbackCfdiOption.value;
    const isCurrentValueValid = usoCfdiOptions.some((option) => option.value === values.uso_cfdi);
    if (!values.uso_cfdi || !isCurrentValueValid) {
      form.setFieldValue("uso_cfdi", defaultCfdiValue);
    }
  }, [form, usoCfdiOptions, values.uso_cfdi]);

  return {
    /* Estado de fallo técnico de la consulta de la cotización — consumido por
     * QuoteEditForm (no por QuoteFormContent) para renderizar el estado de
     * error con reintento en lugar del formulario. */
    quoteLoadFailed:
      quoteLoadFailed || isContextError || resolvedProducts.isInitialError,
    /* La cotización sí cargó y lo que falló es el onboarding (clientes,
     * catálogos o los productos de sus partidas): el wrapper lo dice así. */
    onboardingLoadFailed:
      !quoteLoadFailed && (isContextError || resolvedProducts.isInitialError),
    /* Empresa bajo la que se guarda la cotización: acota las categorías que
     * ofrece el alta de muestras (QuoteEditForm la pasa a QuoteFormContent). */
    quoteCompanyId: quoteData?.empresa,
    // Registro sin sucursal y workspace sin una válida: el guardado se bloquea
    // (`onSubmit`) y el wrapper lo avisa desde el principio.
    isSucursalMissing:
      Boolean(quoteData) &&
      isQuoteSucursalMissing(quoteData?.sucursal, {
        branchId: workspaceBranchId,
        isLoading: isWorkspaceBranchLoading,
      }),
    // El reintento puede ser de la cotización, del contexto o de sus productos.
    isQuoteRetrying: isQuoteFetching || isContextFetching || resolvedProducts.isFetching,
    retryQuoteLoad: () => {
      if (quoteLoadFailed) void refetchQuote();
      if (isContextError) void refetchContext();
      if (resolvedProducts.isInitialError) void resolvedProducts.refetch();
    },
    /* Solo de lectura, para el badge de la cabecera (QuoteEditForm). No entra
     * al formulario ni al payload: la edición conserva `recompra` porque nunca
     * lo envía. */
    isRecompra: Boolean(quoteData?.recompra),
    form,
    formRef,
    formKey: `quote-edit-${quoteId}`,
    getError,
    clearFieldErrors,
    validateField,
    revalidateCrossRule: crossRules.revalidateCrossRule,
    isPending,
    sellerName,
    userName,
    // La vista cae en `todayStr` cuando `fecha` está vacía; en edición no hay
    // respaldo que mostrar (el de `created_at` vacío ya va en `fecha`).
    todayStr: "",
    tiposPedidoOptions,
    paymentConditionOptions: PAYMENT_CONDITION_OPTIONS,
    regimenFiscalOptions,
    usoCfdiOptions,
    currencyOptions,
    monedaCodigo,
    errorSummaryProps,
    formasPagoOptions,
    metodosPagoOptions,
    sizes,
    products: resolvedProducts.products,
    productsById: resolvedProducts.productsById,
    onProductsPicked: resolvedProducts.registerProducts,
    // Matriz prenda/proceso: qué admite cada categoría (CO-04 / CO-05).
    matrizCompatibilidad: onboardingData?.catalogos.matriz_compatibilidad ?? EMPTY_MATRIZ,
    isCustomersLoading,
    isCurrenciesLoading,
    isOnboardingLoading:
      isOnboardingLoading ||
      isQuoteLoading ||
      (Boolean(quoteData) && !quoteData?.sucursal && isWorkspaceBranchLoading),
    isSizesLoading,
    isErrorSizes,
    showForm,
    isCreationSuccessVisible: isEditSuccessVisible,
    isRouteTransitioning,
    handleFormSubmit,
    handleReset,
    handleBack,
    fields,
    append,
    remove,
    update,
    watchedItems,
    watchedFecha: values.fecha,
    watchedDocRelacionado,
    watchedEnviarDomicilioFiscal: values.enviarDomicilioFiscal,
    watchedUsarMismoTelefono: values.usarMismoTelefono,
    watchedTelefonoPagos: values.telefono_pagos,
    watchedCondicionPago: values.condicionPago,
    hasCustomerSelected: selectedCustomerId !== 0,
    subtotal,
    descuentoTotal,
    ivaAmount,
    granTotal,
    saldoPendiente,
    itemsError: itemErrors,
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
    customerAddresses,
    handleSelectShippingAddress,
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
    iepsAmount,
  };
}
