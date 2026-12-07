"use client";

import { useForm, useStore } from "@tanstack/react-form";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFormSubmitLock } from "@/src/hooks/useFormSubmitLock";
import { getLocalTodayDate } from "@/src/utils/formatDate";
import { AxiosError } from "axios";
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
  QuoteCreate,
  QuoteItem,
  QuoteOnboardingContext,
  type QuotePaymentCondition,
} from "../interfaces/quote.interface";
import { deriveTiposServicio } from "../utils/deriveTiposServicio";
import { scrollToFirstValidationError } from "../utils/scrollToFirstValidationError";
import {
  getPathValue,
  normalizeItem,
  setErrorByPath,
  type ErrorNode,
} from "../utils/quoteFormErrorTree";
import { TIPO_PEDIDO } from "../../orders/constants/pedidoStatus";
import { IVA_TASA_FIJA } from "../constants/iva";
import { useValidWorkspaceBranchId } from "../../workspace/hooks/useValidWorkspaceBranchId";
import {
  getSinSucursalMessage,
  WORKSPACE_BRANCH_LOADING_MESSAGE,
} from "../../workspace/utils/workspaceBranchMessages";
import { QUOTE_SUCURSAL_DOCUMENT } from "../utils/quoteSucursal";
import { useCreateQuote, type QuoteValidationIssue } from "./useCreateQuote";
import { buildMuestraDetalle } from "../utils/buildMuestraDetalle";
import { useQuoteOnboardingContext } from "./useQuoteOnboardingData";
import { useResolvedQuoteProducts } from "./useResolvedQuoteProducts";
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
import { useSatInfo } from "../../sat/hooks/useSatInfo";
import { useSizes } from "../../sizes/hooks/useSizes";
import { useSessionCompany } from "@/src/features/workspace/hooks/useSessionCompany";
import { getSessionCompanyBlockMessage } from "@/src/features/workspace/utils/sessionCompanyMessages";

type QuoteField = keyof QuoteFormValues;
type OnboardingCustomer = QuoteOnboardingContext["busqueda"]["clientes"][number];
export interface ExtraService {
  id: string;
  nombre: string;
  monto: number;
  cantidad: number;
}

/**
 * `tipo_pedido` DERIVADO de las partidas capturadas.
 *
 * Una cotización con al menos una partida de MUESTRA es una solicitud de
 * muestra (2); sin ninguna, es un pedido de venta (1). El usuario no lo elige:
 * el select sigue deshabilitado y solo refleja esta derivación.
 *
 * El discriminante `tipo` es la señal a nivel formulario. Se usa él y no
 * `productoId === null` porque es el campo que la unión discriminada garantiza.
 */
export const deriveTipoPedido = (items: QuoteFormValues["items"]): number =>
  items?.some((item) => item.tipo === "muestra")
    ? TIPO_PEDIDO.MUESTRA
    : TIPO_PEDIDO.PEDIDO_DE_VENTA;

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

// Estado inicial para flujo de creación.
export const createEmptyValues = (todayStr: string, userName: string): QuoteFormValues => ({
  clienteBusqueda: "",
  clienteNombre: "",
  razonSocial: "",
  rfc: "",
  regimenFiscal: "",
  direccionFiscal: "",
  coloniaFiscal: "",
  codigoPostalFiscal: "",
  ciudadFiscal: "",
  estadoFiscal: "",
  persona_pagos: "",
  correo_facturas: "",
  telefono_pagos: "",
  oc: "",
  forma_pago: "03",
  metodo_pago: "PUE",
  uso_cfdi: DEFAULT_USO_CFDI_VALUE,
  referenciarOcFactura: false,
  condicionPago: "100_anticipo",
  condicionPagoMonto: 0,
  fecha: todayStr,
  agente: userName,
  // Sin partidas todavía: arranca en pedido de venta. Ver `deriveTipoPedido`.
  tipo_pedido: TIPO_PEDIDO.PEDIDO_DE_VENTA,
  destinatario: "",
  empresaEnvio: "",
  telefonoEnvio: "",
  celularEnvio: "",
  direccionEnvio: "",
  coloniaEnvio: "",
  codigoPostalEnvio: "",
  ciudadEnvio: "",
  estadoEnvio: "",
  referenciasEnvio: "",
  enviarDomicilioFiscal: false,
  usarMismoTelefono: false,
  embarcarConOtrosPedidos: false,
  embarque_parcial: false,
  comentarios_parcialidad: "",
  servicioEnvioActivo: false,
  envio: 0,
  programaBordadosActivo: false,
  programa_bordados: 0,
  bordadoPantalonesExtrasActivo: false,
  bordado_pantalones_extras: 0,
  serigrafiaActivo: false,
  serigrafia: 0,
  reflejanteActivo: false,
  reflejante: 0,
  bordado_logotipo: true,
  estatusPedido: "Pendiente",
  docRelacionado: "",
  observaciones: "",
  flete: 0,
  seguros: 0,
  anticipo: 0,
  iva: IVA_TASA_FIJA,
  moneda: 0,
  items: [],
});

/** Un alta no tiene partidas guardadas: nada que pedir por id. */
const NO_LINE_PRODUCT_IDS: readonly number[] = [];

export function useQuoteForm() {
  // Dependencias de navegación y fuentes de datos del formulario.
  const router = useRouter();
  const { data: session } = useSession();
  const { data: currencies, isLoading: isCurrenciesLoading } = useCurrencies();
  // Solo el contexto del onboarding (clientes, catálogos, matriz): los
  // productos se buscan en el servidor desde el diálogo y los elegidos se
  // guardan en `resolvedProducts` (EC-1045). Un alta no tiene partidas que
  // pedir por id.
  const { data: onboardingData, isLoading: isOnboardingLoading } = useQuoteOnboardingContext();
  const resolvedProducts = useResolvedQuoteProducts(NO_LINE_PRODUCT_IDS);
  const { data: satInfo } = useSatInfo();
  // Catálogo global de tallas activas (`GET /catalogo/talla/`). NO sale del
  // onboarding: su objeto `catalogos` nunca trajo `tallas`, así que el prop
  // `sizes` que llega al diálogo de productos era siempre `[]`.
  // `useSizes` ya default-ea a `[]`, así que nunca es `undefined`.
  //
  // `isLoading` se propaga porque una MUESTRA toma sus tallas de esta lista y
  // de ninguna otra: sin esperar a que resuelva, el diálogo se abría con cero
  // tallas y la partida se agregaba vacía sin aviso. Catálogo no depende de
  // ella —sus tallas salen de las variantes del onboarding—, así que esto solo
  // alarga la espera que el formulario ya hacía por las otras consultas.
  const { sizes, isLoading: isSizesLoading, isInitialError: isErrorSizes } = useSizes();
  // Empresa de la sesión (EC-842). Sin ella no se guarda: el backend descarta
  // `pedido.empresa` y usa `user.empresa`, que sin empresa responde 400.
  const sessionCompany = useSessionCompany();
  // Sucursal del payload: la del workspace, solo si es válida (ver
  // `useValidWorkspaceBranchId`).
  const {
    branchId: workspaceBranchId,
    isLoading: isWorkspaceBranchLoading,
    isError: isWorkspaceBranchError,
  } = useValidWorkspaceBranchId();
  // La lista de sucursales solo cuenta para la carga INICIAL del formulario.
  // Una recarga posterior (el usuario elige sucursal o cambia de empresa en el
  // encabezado a mitad de la captura) no debe cambiar el formulario por el
  // Loader: desmontaría diálogos abiertos y estado local. Mientras recarga, el
  // guardado se bloquea en el submit. Ajuste de estado derivado en render, el
  // mismo patrón que `hydrationPedido` en la edición de Mesa de Control.
  const [isBranchListSettled, setIsBranchListSettled] = useState(!isWorkspaceBranchLoading);
  if (!isBranchListSettled && !isWorkspaceBranchLoading) {
    setIsBranchListSettled(true);
  }

  const userName = session?.user?.name || "Usuario";
  const sellerName = userName;
  const todayStr = getLocalTodayDate();
  const formRef = useRef<HTMLFormElement | null>(null);
  const applyServerValidationIssues = useCallback((issues: QuoteValidationIssue[]) => {
    const nextErrors: ErrorNode = {};
    const issuePaths: string[] = [];

    issues.forEach((issue) => {
      const normalizedPath = issue.path.replace(/\[(\d+)\]/g, ".$1");
      const pathSegments = normalizedPath.split(".").filter(Boolean);

      if (pathSegments.length === 0) {
        return;
      }

      setErrorByPath(nextErrors, pathSegments, issue.message);
      issuePaths.push(normalizedPath);
    });

    if (issuePaths.length === 0) {
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-use-before-define -- setErrorTree (useState) se declara abajo y subirlo movería un hook; setter estable, ver CLAUDE.md (EC-701)
    setErrorTree(nextErrors);
    if (formRef.current) {
      requestAnimationFrame(() => {
        if (!formRef.current) {
          return;
        }
        scrollToFirstValidationError(formRef.current, issuePaths);
      });
    }
  }, []);
  const customers = useMemo(() => onboardingData?.busqueda.clientes ?? [], [onboardingData?.busqueda.clientes]);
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
  const [isCreationSuccessVisible, setIsCreationSuccessVisible] = useState(false);
  const [isRouteTransitioning, setIsRouteTransitioning] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState(0);
  // Indica si el cliente fue seleccionado mediante el buscador (no mediante creación).
  const [customerSelectedFromSearch, setCustomerSelectedFromSearch] = useState(false);
  const [extraServices, setExtraServices] = useState<ExtraService[]>([]);
  // Estado del diálogo de edición de bordado por partida.
  const [embroideryEditIndex, setEmbroideryEditIndex] = useState<number | null>(null);
  const [isEmbroideryEditOpen, setIsEmbroideryEditOpen] = useState(false);
  // Estado del diálogo de edición de reflejante por partida.
  const [reflectiveEditIndex, setReflectiveEditIndex] = useState<number | null>(null);
  const [isReflectiveEditOpen, setIsReflectiveEditOpen] = useState(false);
  // Estado del diálogo de edición de tallas por partida.
  const [sizesEditIndex, setSizesEditIndex] = useState<number | null>(null);
  const [isSizesEditOpen, setIsSizesEditOpen] = useState(false);

  // Obtiene las direcciones de envío del cliente seleccionado (solo si fue buscado, no creado).
  const { addresses: customerAddresses } = useCustomerAddresses({
    customerId: selectedCustomerId,
    enabled: customerSelectedFromSearch && selectedCustomerId > 0,
  });

  const showForm = true;

  const emptyValues = useMemo(() => createEmptyValues(todayStr, userName), [todayStr, userName]);

  const { mutateAsync: createQuoteMutation, isPending: isCreatingQuote } = useCreateQuote({
    onValidationError: applyServerValidationIssues,
  });

  const form = useForm({
    defaultValues: emptyValues,
    onSubmit: async ({ value }) => {
      // Empresa y sucursal salen del contexto, no de un campo: se revisan ANTES
      // que el resto para no hacer corregir todo el formulario y bloquear al final.
      if (sessionCompany.status !== "ready") {
        toast.error(getSessionCompanyBlockMessage(sessionCompany.status), { id: "quote-sin-empresa" });
        return;
      }
      const empresa = sessionCompany.companyId;
      if (isWorkspaceBranchLoading) {
        toast.error(WORKSPACE_BRANCH_LOADING_MESSAGE, { id: "quote-sin-sucursal" });
        return;
      }
      const sucursal = workspaceBranchId;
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

      const normalizedItems = (parsed.data.items ?? []).map(normalizeItem)
      const subtotal = normalizedItems.reduce((sum, item) => sum + item.importe, 0);
      const descuentoTotal = normalizedItems.reduce((sum, item) => {
        const rawAmount = (Number(item.cantidad) || 0) * (Number(item.precio) || 0);
        return sum + (rawAmount - item.importe);
      }, 0);

      const flete = parsed.data.flete ?? 0;
      const seguros = parsed.data.seguros ?? 0;
      const anticipo = parsed.data.anticipo ?? 0;
      const condicionPagoMonto = parsed.data.condicionPagoMonto ?? 0;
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
        flete +
        seguros +
        servicioEnvio +
        programaBordados +
        bordadoPantalones +
        serigrafia +
        reflejante +
        extraServicesTotal;
      const ivaRateDecimal = IVA_TASA_FIJA / 100;
      const ivaAmount = Number(((subtotal + extras) * ivaRateDecimal).toFixed(2));
      const granTotal = Number((subtotal + extras + ivaAmount).toFixed(2));
      const saldoPendiente = Number((granTotal - anticipo).toFixed(2));

      const totals = {
        subtotal: Number(subtotal.toFixed(2)),
        descuentoTotal: Number(descuentoTotal.toFixed(2)),
        ivaAmount,
        granTotal,
        saldoPendiente,
        flete: Number(flete.toFixed(2)),
        seguro: Number(seguros.toFixed(2)),
        anticipo: Number(anticipo.toFixed(2)),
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
        // `ubicaciones` se saca del literal para poder derivar `tipos_servicio`
        // DE LO QUE REALMENTE SE ENVÍA (ver `deriveTiposServicio`), no de otra
        // lectura del formulario. El payload resultante es idéntico al de
        // antes en ambas ramas: sin bordado, arreglo vacío y notas en blanco.
        const ubicaciones =
          llevaBordado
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
        const reflejanteConfig =
          llevaReflejante
            ? item.reflejantes?.especificaciones?.map((spec) => ({
              opcion: spec.opcion,
              posicion: spec.posicion,
              tipo: spec.tipo,
            })) ?? []
            : [];
        const llevaCorteManga = Boolean(item.lleva_corte_manga);
        const corteMangaConfig = llevaCorteManga ? { tipo: "1" } : null;
        const tallas =
          item.tallas?.map((t) => ({
            talla: t.tallaId,
            cantidad: Math.max(0, Number(t.cantidad) || 0),
            lleva_bordado: llevaBordado,
            bordado_config: bordadoConfig,
            lleva_reflejante: llevaReflejante,
            reflejante_config: reflejanteConfig,
            lleva_corte_manga: llevaCorteManga,
            corte_manga_config: corteMangaConfig,
          })) ?? [];
        const precio_unitario = String(Number(item.precio).toFixed(2));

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

      const quoteCreatePayload: QuoteCreate = {
        pedido: {
          empresa,
          sucursal,
          cliente: selectedCustomerId > 0 ? selectedCustomerId : null,
          moneda: parsed.data.moneda || 1, // Fallback si no viene moneda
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
          monto: condicionPagoMonto ? String(condicionPagoMonto) : "0",
          cliente_razon_social: parsed.data.razonSocial || "",
          cliente_nombre: parsed.data.clienteNombre || "",
          cliente_rfc: parsed.data.rfc || "",
          cliente_regimen_fiscal: parsed.data.regimenFiscal ? Number(parsed.data.regimenFiscal) : 1, // o el default que manejen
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
          bordado_pantalones_extras: bordadoPantalones ? String(bordadoPantalones.toFixed(2)) : "0.00",
          serigrafia: serigrafia ? String(serigrafia.toFixed(2)) : "0.00",
          reflejante: reflejante ? String(reflejante.toFixed(2)) : "0.00",
          bordado_logotipo: Boolean(parsed.data.bordado_logotipo),
          flete: flete ? String(flete.toFixed(2)) : "0.00",
          seguros: seguros ? String(seguros.toFixed(2)) : "0.00",
          anticipo: anticipo ? String(anticipo.toFixed(2)) : "0.00",
          subtotal: totals.subtotal ? String(totals.subtotal.toFixed(2)) : "0.00",
          descuento_global: totals.descuentoTotal ? String(totals.descuentoTotal.toFixed(2)) : "0.00",
          ieps: "0.00",
          iva: IVA_TASA_FIJA,
          gran_total: totals.granTotal ? String(totals.granTotal.toFixed(2)) : "0.00",
          activo: true,
          cotizacion: { id: 1 },
        },
        detalle,
        servicios_extras: parsed.data.servicios_extras.map((service) => ({
          nombre: service.nombre ?? "",
          monto: String((service.monto ?? 0).toFixed(2)),
          cantidad: service.cantidad ?? 0,
        })),
      };
      try {
        await createQuoteMutation(quoteCreatePayload);
      } catch (error) {
        if (error instanceof AxiosError && error.response?.status === 400) {
          return;
        }

        return;
      }

      // Antes de vaciar el formulario: un envío que llegara ahora mandaría el
      // formulario vacío, que es un borrador válido (ver `leavingRef`).
      leavingRef.current = true;
      setIsCreationSuccessVisible(true);
      setIsRouteTransitioning(true);

      form.reset(emptyValues);
      // eslint-disable-next-line @typescript-eslint/no-use-before-define -- crossRules (hook que necesita form) se declara abajo; binding no primitivo, ver CLAUDE.md (EC-701)
      crossRules.resetCrossRules();
      setExtraServices([]);
      router.push("/sales/quotes");
    },
  });

  // Reglas cruzadas del schema (condición de pago → monto, embarque parcial →
  // comentarios): se reevalúan fuera del submit. Ver `useQuoteCrossRules`.
  // El gran total se lee en vivo para la regla del anticipo (EC-563, CO-03).
  // eslint-disable-next-line @typescript-eslint/no-use-before-define -- granTotal (primitivo del store) se calcula abajo; el hook no se compila y, compilado, el compilador rechaza esta lectura en vez de memoizarla, ver CLAUDE.md (EC-701)
  const crossRules = useQuoteCrossRules(() => form.state.values, setErrorTree, () => granTotal);
  const { showErrorSummary, errorSummaryProps } = useQuoteSubmitErrorSummary(formRef);

  // Snapshot reactivo de valores del formulario para derivados y sincronizaciones.
  const values = useStore(form.baseStore, (state) => state.values);
  const wasEnviarDomicilioFiscalRef = useRef(values.enviarDomicilioFiscal);

  // Sincroniza automáticamente los datos de envío cuando se usa domicilio fiscal.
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
    if (values.docRelacionado === watchedDocRelacionado) {
      return;
    }
    form.setFieldValue("docRelacionado", watchedDocRelacionado);
  }, [form, values.docRelacionado, watchedDocRelacionado]);

  const normalizePath = (field: string) => field.replace(/\[(\d+)\]/g, ".$1");

  // Limpia el error de un campo puntual después de una corrección del usuario.
  const clearFieldErrors = useCallback((field: string) => {
    const path = field.replace(/\[(\d+)\]/g, ".$1").split(".");
    setErrorTree((prev) => {
      if (!prev || typeof prev !== "object") {
        return prev;
      }
      const next = structuredClone(prev) as ErrorNode;
      let current: unknown = next;
      for (let index = 0; index < path.length - 1; index += 1) {
        const key = path[index];
        if (!current || typeof current !== "object") {
          return next;
        }
        current = (current as Record<string, unknown>)[key];
      }
      if (current && typeof current === "object") {
        delete (current as Record<string, unknown>)[path[path.length - 1]];
      }
      return next;
    });
  }, []);

  const clienteSearchTerm = values.clienteBusqueda ?? "";

  // Controla el input de búsqueda de cliente, manteniendo sincronía con el estado del form.
  const setClienteSearchTerm = (value: string) => {
    form.setFieldValue("clienteBusqueda", value);
    clearFieldErrors("clienteBusqueda");
  };

  // Valida campo individual en blur para feedback inmediato.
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

  // Expone un error por ruta para componentes que renderizan errores con paths dinámicos.
  const getError = (field: string): FormFieldError | undefined => {
    const value = getPathValue(errorTree, normalizePath(field));
    if (value && typeof value === "object" && "message" in value) {
      return value as FormFieldError;
    }
    return undefined;
  };

  // Derivados de totales para render inmediato en resumen financiero.
  const watchedItems = useMemo(() => values.items ?? [], [values.items]);

  /**
   * Mantiene `tipo_pedido` en sincronía con las partidas.
   *
   * El select está deshabilitado, así que el usuario nunca lo mueve: este efecto
   * es lo único que lo escribe, y hace que muestre la verdad (Muestra en cuanto
   * hay una partida de muestra, Pedido de venta al quitar la última). El payload
   * vuelve a derivarlo por su cuenta en el submit, así que un desfase del campo
   * no puede persistir un valor incorrecto.
   */
  const derivedTipoPedido = deriveTipoPedido(watchedItems);
  useEffect(() => {
    if (values.tipo_pedido !== derivedTipoPedido) {
      form.setFieldValue("tipo_pedido", derivedTipoPedido);
    }
  }, [derivedTipoPedido, form, values.tipo_pedido]);
  const {
    subtotal,
    descuentoTotal,
    ivaAmount,
    granTotal,
    saldoPendiente,
  } = useMemo(() => {
    const nextSubtotal = watchedItems.reduce(
      (sum: number, item: QuoteItem) => sum + (Number(item.importe) || 0),
      0
    );
    const nextDescuentoTotal = watchedItems.reduce((sum: number, item: QuoteItem) => {
      const cantidad = Number(item.cantidad) || 0;
      const precio = Number(item.precio) || 0;
      const importe = Number(item.importe) || 0;
      return sum + (cantidad * precio - importe);
    }, 0);
    const servicioEnvioTotal = values.servicioEnvioActivo ? Number(values.envio) || 0 : 0;
    const programaBordadosTotal = values.programaBordadosActivo ? Number(values.programa_bordados) || 0 : 0;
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
      servicioEnvioTotal +
      programaBordadosTotal +
      bordadoPantalonesTotal +
      serigrafiaTotal +
      reflejanteTotal +
      extraServicesTotal;
    const nextIvaAmount = Number(((nextSubtotal + extras) * (IVA_TASA_FIJA / 100)).toFixed(2));
    const nextGranTotal = Number((nextSubtotal + extras + nextIvaAmount).toFixed(2));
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
  ]);

  useRevalidateAnticipoOnTotalChange(crossRules, granTotal);

  const fields = useMemo(
    () =>
      watchedItems.map((item: QuoteItem, index: number) => ({
        id: `${item.productoId || "item"}-${index}`,
      })),
    [watchedItems]
  );

  // API estilo field-array para tabla de productos.
  const append = (itemOrItems: QuoteItem | QuoteItem[]) => {
    const incomingItems = Array.isArray(itemOrItems) ? itemOrItems : [itemOrItems];
    if (incomingItems.length === 0) {
      return;
    }
    const normalizedItems = incomingItems.map((item) => normalizeItem(item));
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
    const normalized = normalizeItem(item);
    form.setFieldValue(
      "items",
      watchedItems.map((current: QuoteItem, itemIndex: number) =>
        itemIndex === index ? normalized : current
      )
    );
    clearFieldErrors(`items.${index}`);
  };

  // Abre el diálogo de edición de bordado para la partida en `index`.
  const openEmbroideryEdit = useCallback((index: number) => {
    setEmbroideryEditIndex(index);
    setIsEmbroideryEditOpen(true);
  }, []);

  // Persiste los cambios de bordado y cierra el diálogo.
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

  // Controla la apertura/cierre del diálogo de edición de bordado.
  const handleEmbroideryEditOpenChange = useCallback((nextOpen: boolean) => {
    setIsEmbroideryEditOpen(nextOpen);
    if (!nextOpen) {
      setEmbroideryEditIndex(null);
    }
  }, []);

  // Abre el diálogo de edición de reflejante para la partida en `index`.
  const openReflectiveEdit = useCallback((index: number) => {
    setReflectiveEditIndex(index);
    setIsReflectiveEditOpen(true);
  }, []);

  // Persiste los cambios de reflejante y cierra el diálogo.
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

  // Controla la apertura/cierre del diálogo de edición de reflejante.
  const handleReflectiveEditOpenChange = useCallback((nextOpen: boolean) => {
    setIsReflectiveEditOpen(nextOpen);
    if (!nextOpen) {
      setReflectiveEditIndex(null);
    }
  }, []);

  // Abre el diálogo de edición de tallas para la partida en `index`.
  const openSizesEdit = useCallback((index: number) => {
    setSizesEditIndex(index);
    setIsSizesEditOpen(true);
  }, []);

  // Persiste los cambios de tallas y cierra el diálogo.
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

  // Controla la apertura/cierre del diálogo de edición de tallas.
  const handleSizesEditOpenChange = useCallback((nextOpen: boolean) => {
    setIsSizesEditOpen(nextOpen);
    if (!nextOpen) {
      setSizesEditIndex(null);
    }
  }, []);

  // Autocompleta los campos de envío a partir de una dirección guardada del cliente.
  const handleSelectShippingAddress = useCallback((address: CustomerAddress) => {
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
  }, [form]);

  const handleSelectCustomer = useCallback((customer: OnboardingCustomer, fromSearch = true) => {
    // Hidrata facturación, contacto y envío al seleccionar cliente.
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
  }, [clearFieldErrors, form, onboardingData?.catalogos.regimenes_fiscales, selectedCustomerId, setCustomerSelectedFromSearch]);

  // Callback de alta de cliente desde modal.
  const handleCustomerCreated = (customer?: Customer) => {
    setIsCustomerDialogOpen(false);
    if (!customer) {
      return;
    }
    const satRegimen = satInfo?.regimenes_fiscales.find(
      (item) => item.id_sat_regimen_fiscal === customer.sat_regimen_fiscal
    );
    const regimenCodigo = satRegimen?.codigo ?? "";
    const regimenDescripcion = satRegimen?.descripcion ?? "";
    handleSelectCustomer({
      id: Number(customer.id),
      // fromSearch: false — cliente recién creado, sin direcciones guardadas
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
    }, false);
  };

  // Candado del envío, guarda del reinicio y "Guardando..." (EC-753).
  const { handleFormSubmit, isSubmitLocked, isFormSubmitting } = useFormSubmitLock(form, {
    leavingRef,
  });

  const handleReset = () => {
    // Con un envío en curso no se toca el formulario que se está enviando.
    if (isSubmitLocked()) return;
    form.reset(emptyValues);
    crossRules.resetCrossRules();
    setExtraServices([]);
    setSelectedCustomerId(0);
    setCustomerSelectedFromSearch(false);
    setErrorTree({});
    form.setFieldValue("clienteBusqueda", "");
    toast.success("Formulario restablecido");
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
  };

  // Navegación de salida del formulario.
  const handleBack = () => {
    router.push("/sales/quotes");
  };

  const isPending =
    isFormSubmitting ||
    isCreatingQuote ||
    isCreationSuccessVisible ||
    isRouteTransitioning;
  const itemErrors = getError("items");
  const tipoPedidoError = getError("tipo_pedido");

  // Opciones desde onboarding y SAT.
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

  const currencyOptions = useMemo(
    () => {
      const preferredCodes = ["MXN", "USD", "EUR"];
      const activeCurrencies = (currencies ?? []).filter((item) => item.activo);
      const sortedCurrencies = activeCurrencies.sort((left, right) => {
        const leftIndex = preferredCodes.indexOf(left.codigo_iso);
        const rightIndex = preferredCodes.indexOf(right.codigo_iso);
        const leftPriority = leftIndex === -1 ? Number.MAX_SAFE_INTEGER : leftIndex;
        const rightPriority = rightIndex === -1 ? Number.MAX_SAFE_INTEGER : rightIndex;
        if (leftPriority !== rightPriority) {
          return leftPriority - rightPriority;
        }
        return left.nombre.localeCompare(right.nombre);
      });
      return [
        { value: 0, label: "Seleccionar..." },
        ...sortedCurrencies.map((item) => ({
          value: item.id,
          label: getCurrencyLabel(item),
        })),
      ];
    },
    [currencies]
  );

  useEffect(() => {
    if (!values.moneda && currencyOptions.length > 1) {
      form.setFieldValue("moneda", Number(currencyOptions[1].value));
    }
  }, [currencyOptions, form, values.moneda]);

  useEffect(() => {
    if (usoCfdiOptions.length === 0) {
      return;
    }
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

  const formKey = "quote-new";

  return {
    form,
    formRef,
    formKey,
    getError,
    clearFieldErrors,
    validateField,
    revalidateCrossRule: crossRules.revalidateCrossRule,
    isPending,
    sellerName,
    userName,
    todayStr,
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
    isOnboardingLoading: isOnboardingLoading || !isBranchListSettled,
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
  };
}
