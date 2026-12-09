"use client";

import { BACK_ARROW_CLASS, BACK_BUTTON_CLASS } from "@/src/components/backButtonClass";
import Link from "next/link";
import { useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { ArrowLeftIcon, EditIcon, RefreshIcon } from "@/src/components/Icons";
import { Button } from "@/src/components/Button";
import { canActAsMesaControl, meetsPermissionRequirement } from "@/src/utils/permissions";
import { MESA_CONTROL_PEDIDOS_PERMISSION } from "@/src/constants/mesaControlActionPermissions";
import { Loader } from "@/src/components/Loader";
import { ErrorState } from "@/src/components/ErrorState";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { useQueryClient } from "@tanstack/react-query";
import { useSatInfo } from "@/src/features/sat/hooks/useSatInfo";
import { getQuoteOnboardingContextQueryOptions } from "@/src/features/quotes/hooks/useQuoteOnboardingData";
import { usePedidoDetailPage } from "../hooks/usePedidoDetail";
import { usePedidoTrazabilidad } from "../hooks/usePedidoTrazabilidad";
import { usePedidoDocumentos } from "../hooks/usePedidoDocumentos";
import { useSessionRecovery } from "@/src/features/auth/components/SessionRecoveryProvider";
import { useSessionCompanyId } from "@/src/features/workspace/hooks/useSessionCompany";
import { DOCUMENT_AUDIT_PERMISSION } from "@/src/features/document-audit/constants/documentAuditValues";
import { useDocumentTimeline } from "@/src/features/document-audit/hooks/useDocumentTimeline";
import { useSampleSkuLinking } from "../hooks/useSampleSkuLinking";
import {
  canEditPedidoMesaControl,
  canRecomprarPedido,
  isPedidoTerminal,
  PEDIDO_ESTATUS,
} from "../constants/pedidoStatus";
import {
  INVOICE_ORIGIN_ID_PARAM,
  INVOICE_ORIGIN_SHEET_PARAM,
  OPPORTUNITY_ORIGIN_ID_PARAM,
  isPedidoDetailOrigin,
  type PedidoDetailOrigin,
} from "../constants/pedidoDetailOrigins";
import {
  buildInvoiceDetailHref,
  invoiceDetailPath,
} from "@/src/features/invoicing/constants/invoiceDetailOrigins";
import {
  OPPORTUNITIES_LIST_PATH,
  OPPORTUNITY_LIST_PARAM,
  opportunityDetailPath,
} from "@/src/features/opportunities/constants/opportunityRoutes";
import {
  opportunityDetailHref,
  readOpportunityListParam,
} from "@/src/features/opportunities/utils/opportunityListQuery";
import {
  readReceiptsListParam,
  receiptsListHref,
  RECEIPTS_LIST_PARAM,
  RECEIPTS_LIST_PATH,
} from "@/src/features/receipts/utils/receiptsListQuery";
import {
  QUALITY_LIST_PARAM,
  QUALITY_LIST_PATH,
  qualityListHref,
  readQualityListParam,
} from "@/src/features/quality-inspections/utils/qualityListQuery";
import { parsePositiveId } from "@/src/utils/parsePositiveId";
import { canAccessRoute } from "@/src/utils/routeAccess";
import { canLandOnQuoteEdit } from "@/src/features/quotes/utils/quoteEditRouteAccess";
import { resolveInvoiceDetailSheet } from "@/src/features/invoicing/constants/invoiceDetailSheets";
import {
  availableOrderDetailSheets,
  buildOrderDetailSheetHref,
  ORDER_DOCUMENTS_SHEET,
  ORDER_HISTORY_SHEET,
  resolveOrderDetailSheet,
  type OrderDetailSearchParams,
  type OrderDetailSheet,
} from "../constants/orderDetailSheets";
import type { SampleSkuLinkBlock } from "../constants/sampleSkuLinking";
import { canSeeAccounting } from "../utils/orderAccounting";
import { isSampleLine } from "../utils/orderLines";
import { OrderDetailSheetSelector } from "./OrderDetailSheetSelector";
import { OrderDocumentsSheet } from "./OrderDocumentsSheet";
import { OrderHistorySheet } from "./OrderHistorySheet";
import { OrderMainSheet } from "./OrderMainSheet";
import { OrderProgressSheet } from "./OrderProgressSheet";
import { OrderRecompraAction } from "./OrderRecompraAction";
import { digitalStockModuleForOrigin } from "@/src/features/digital-stock/utils/digitalStockOrderLink";
import { PedidoCancelDialog, type PedidoCancelTarget } from "./PedidoCancelDialog";
import { PedidoLiberarDialog } from "./PedidoLiberarDialog";
import { PedidoMoreActionsMenu } from "./PedidoMoreActionsMenu";
import { PedidoRetenerDialog } from "./PedidoRetenerDialog";
import { PedidoRetencionNotice } from "./PedidoRetencionNotice";
import { pedidoRetencionAction } from "../utils/pedidoRetencion";
import { PedidoPdfButton } from "./PedidoPdfButton";
import { CUSTOMERS_LIST_PATH } from "@/src/features/customers/constants/customerRoutes";
import { SampleSkuLinkDialog, SampleSkuSizeCatalogPrefetch } from "./SampleSkuLinkDialog";
import {
  hasOrderDocumentDialog,
  ORDER_DOCUMENT_DIALOGS,
  type OpenOrderDocument,
} from "./orderDocumentDialogs";

// ── Navegación "Volver" según el módulo de origen (?from=) ───────────────────
// La ruta es neutra, así que el destino de "Volver" lo decide quien enlazó.
// Sin `?from=` válido cae en `home` (ver abajo), no en un listado de módulo.
// Las llaves salen de `PEDIDO_DETAIL_ORIGINS`: el `Record` exige un destino por
// cada origen declarado y rechaza llaves que no lo estén.
const BACK_TARGETS: Record<PedidoDetailOrigin, { href: string; label: string }> = {
  operations: { href: "/operations/orders", label: "Volver a Mesa de Control" },
  // Quien llega desde "Pedidos programados" vuelve a ESA lista, no a "Pedidos".
  // Misma convención de llave por ORIGEN concreto que `embroidery`.
  "scheduled-orders": {
    href: "/operations/scheduled-orders",
    label: "Volver a Pedidos Programados",
  },
  // Sin esta entrada, un usuario solo-WMS caería en /operations/orders y el
  // proxy lo rebotaría al home por falta de R-MESACONTROL.
  wms: { href: "/wms/orders", label: "Volver a Pedidos" },
  // Pestaña "Surtidos" de Pedidos de Almacén (EC-993): vuelve a ESA pestaña.
  "wms-surtidos": { href: "/wms/orders?tab=surtidos", label: "Volver a Pedidos" },
  // Folio de pedido en las tablas de Surtido/Embarque/Envíos (`PedidoFolioLink`):
  // cada una vuelve a SU listado. Misma convención de llave por ORIGEN concreto
  // que `embroidery`.
  picking: { href: "/wms/picking", label: "Volver a Surtido" },
  // Estos dos vuelven a la vista de `?lista=` (pestaña, filtros, página): la arma
  // `resolveBack`. Estas entradas fijas son el respaldo sin un estado válido.
  quality: { href: QUALITY_LIST_PATH, label: "Volver a Calidad" },
  receipts: { href: RECEIPTS_LIST_PATH, label: "Volver a Recepciones" },
  // Avance de surtido por pedido (EC-913): vuelve a su listado.
  "order-fulfillment": { href: "/wms/order-fulfillment", label: "Volver a Avance de surtido" },
  // Stock digital (EC-977): la misma pantalla vive en Ventas y en Mesa de
  // Control, y cada una vuelve a la SUYA.
  "sales-digital-stock": { href: "/sales/digital-stock", label: "Volver a Stock digital" },
  "operations-digital-stock": {
    href: "/operations/digital-stock",
    label: "Volver a Stock digital",
  },
  packing: { href: "/wms/packing", label: "Volver a Embarque" },
  shipping: { href: "/wms/shipping", label: "Volver a Envíos" },
  procurement: { href: "/procurement/orders", label: "Volver a Compras" },
  sales: { href: "/sales/orders", label: "Volver a Mis Pedidos" },
  // Mismo motivo que `wms`: sin esta entrada, quien llega desde el detalle de
  // una orden de bordado caería en /operations/orders y el proxy lo rebotaría
  // al home por falta de R-MESACONTROL. La llave nombra el ORIGEN concreto
  // (`embroidery`) y no el módulo (`manufacturing`), porque Producción tiene
  // varias listas que pueden enlazar aquí y cada una vuelve a la suya.
  embroidery: {
    href: "/manufacturing/embroidery",
    label: "Volver a Órdenes de Bordado",
  },
  // Igual que `embroidery`, y con la misma llave por ORIGEN concreto: quien
  // llega desde el detalle de una orden de reflejante
  // (`ReflectiveOrderDetailContent`) vuelve a SU listado, no al de bordado ni a
  // Mesa de Control.
  reflective: {
    href: "/manufacturing/reflective-orders",
    label: "Volver a Órdenes de Reflejante",
  },
  // Igual que las dos anteriores: quien llega desde el detalle de una orden de
  // corte de manga (`CorteMangaOrderPageContent`) vuelve a SU listado.
  "corte-manga": {
    href: "/manufacturing/corte-manga",
    label: "Volver a Órdenes de Corte de Manga",
  },
  // Igual que las tres anteriores: quien llega desde el detalle de una orden de
  // producción (`ProductionOrderPageContent`) vuelve a SU listado.
  "production-orders": {
    href: "/manufacturing/production-orders",
    label: "Volver a Órdenes de Producción",
  },
  // Pedidos ligados a una pre-orden (resurtido): vuelve a la bandeja.
  "pre-orders": {
    href: "/manufacturing/pre-orders",
    label: "Volver a Pre-órdenes",
  },
  // Quien llega desde el detalle de una orden de COMPRA
  // (`PurchaseOrderPageContent`, por sus `pedidos_vinculados`) vuelve al listado
  // de órdenes de compra. Nótese que NO es la llave `procurement` de arriba:
  // esa apunta a `/procurement/orders`, el listado de PEDIDOS del módulo de
  // Compras, que es otra pantalla. Misma convención de llave por ORIGEN
  // concreto que `embroidery`/`reflective`/`corte-manga`.
  "purchase-orders": {
    href: "/procurement/purchase-orders",
    label: "Volver a Órdenes de Compra",
  },
  // Quien llega desde los pedidos recientes del detalle de un cliente
  // (`CustomerResumenPedidos`) vuelve al listado de clientes. La tabla es estática,
  // así que no puede volver al cliente CONCRETO.
  customers: { href: CUSTOMERS_LIST_PATH, label: "Volver a Clientes" },
  // Quien llega desde el detalle de una factura con su id (`?factura=`) vuelve a
  // ESA factura: el destino real lo arma `resolveBack` con el id validado. Esta
  // entrada fija es el respaldo cuando el id falta o no es válido.
  invoice: { href: "/finance/invoicing", label: "Volver a Facturación" },
  // Igual que `invoice`: quien llega desde las cotizaciones del detalle de una
  // oportunidad con su id (`?oportunidad=`) vuelve a ESA oportunidad
  // (`resolveBack`). Esta entrada fija es el respaldo sin id válido.
  opportunities: { href: OPPORTUNITIES_LIST_PATH, label: "Volver a Oportunidades" },
  // Quien llega desde la campana (`cotizacion_autorizada`, que solo recibe el
  // VENDEDOR) vuelve a su listado de pedidos, donde está el que se acaba de
  // generar: la campana no tiene página propia a la que volver. Sin
  // R-CRM-PEDIDOS cae al Home (`resolveBack`).
  notifications: { href: "/sales/orders", label: "Volver a Mis Pedidos" },
  // Quien llega desde la Bitácora de documentos (un evento de este pedido)
  // vuelve a ella. Exige R-CORE o R-CORE-REPORTES; sin ninguno cae al Home
  // (`resolveBack`).
  "document-audit": { href: "/system/document-audit", label: "Volver a la Bitácora" },
  // Destino universal: el Home no exige ningún permiso de módulo, así que sirve
  // como salida para quien llega sin `?from=` (URL pegada, recarga, enlace
  // externo). También es válido como valor explícito de `?from=home`.
  home: { href: "/", label: "Volver al inicio" },
};
// Fallback cuando `?from=` falta o no es una llave conocida. Apunta al Home y
// NO a un listado de módulo: la regla "/orders" admite once permisos distintos,
// así que cualquier listado concreto (antes /operations/orders) rebotaría al
// home a la mayoría de los usuarios que sí pueden ver esta pantalla.
const DEFAULT_BACK = BACK_TARGETS.home;

/**
 * "Volver" final. El origen `invoice` vuelve a la factura de `?factura=` (y a
 * su hoja de `?factura_sheet=`, validada contra la lista de hojas); nunca se
 * copia la query a un `href`, solo primitivos validados. Sin id válido cae a su
 * entrada fija de `BACK_TARGETS`. Si el usuario no puede abrir el detalle de
 * factura (un enlace compartido a quien no tiene facturación), cae al destino
 * por defecto, como sin origen: nunca a una ruta que el proxy rebotaría.
 *
 * El origen `opportunities` sigue la misma regla con `?oportunidad=`, y
 * devuelve al detalle el estado de SU listado (`?lista=`, validado con la
 * definición de ese listado) para que desde ahí se pueda seguir volviendo.
 *
 * Los orígenes `receipts` y `quality` vuelven a su pantalla con la vista de SU
 * `?lista=`, validada igual con las definiciones de sus tablas.
 *
 * Exportada para probarla.
 */
export function resolveBack(
  from: string | undefined,
  searchParams: OrderDetailSearchParams,
  canOpen: (pathname: string) => boolean,
): { href: string; label: string } {
  if (!isPedidoDetailOrigin(from)) return DEFAULT_BACK;
  if (from === "invoice") {
    const facturaId = parsePositiveId(searchParams[INVOICE_ORIGIN_ID_PARAM]);
    if (facturaId === null) {
      return canOpen(BACK_TARGETS.invoice.href) ? BACK_TARGETS.invoice : DEFAULT_BACK;
    }
    if (!canOpen(invoiceDetailPath(facturaId))) return DEFAULT_BACK;
    const rawSheet = searchParams[INVOICE_ORIGIN_SHEET_PARAM];
    const sheet = resolveInvoiceDetailSheet(Array.isArray(rawSheet) ? rawSheet[0] : rawSheet);
    return {
      href: buildInvoiceDetailHref(facturaId, {}, sheet),
      label: "Volver a la Factura",
    };
  }
  if (from === "opportunities") {
    const oportunidadId = parsePositiveId(searchParams[OPPORTUNITY_ORIGIN_ID_PARAM]);
    if (oportunidadId === null) {
      return canOpen(BACK_TARGETS.opportunities.href) ? BACK_TARGETS.opportunities : DEFAULT_BACK;
    }
    if (!canOpen(opportunityDetailPath(oportunidadId))) return DEFAULT_BACK;
    return {
      href: opportunityDetailHref(
        oportunidadId,
        readOpportunityListParam(searchParams[OPPORTUNITY_LIST_PARAM]),
      ),
      label: "Volver a la Oportunidad",
    };
  }
  if (from === "receipts") {
    if (!canOpen(RECEIPTS_LIST_PATH)) return DEFAULT_BACK;
    return {
      ...BACK_TARGETS.receipts,
      href: receiptsListHref(readReceiptsListParam(searchParams[RECEIPTS_LIST_PARAM])),
    };
  }
  if (from === "quality") {
    if (!canOpen(QUALITY_LIST_PATH)) return DEFAULT_BACK;
    return {
      ...BACK_TARGETS.quality,
      href: qualityListHref(readQualityListParam(searchParams[QUALITY_LIST_PARAM])),
    };
  }
  // Cualquier destino fijo pasa por la misma regla que el proxy: sin acceso al
  // módulo de origen, "Volver" lleva al Home en vez de a una ruta que rebota.
  // El permiso se evalúa sobre la ruta, sin su query (`?tab=` de `wms-surtidos`).
  const target = BACK_TARGETS[from];
  return canOpen(target.href.split("?")[0]) ? target : DEFAULT_BACK;
}

// ── Componente principal ─────────────────────────────────────────────────────

interface PedidoDetailContentProps {
  pedidoId: string;
  from?: string;
  /** Valor crudo de `?sheet=`; desconocido o ausente → hoja "Pedido". */
  sheet?: string;
  /** Parámetros actuales de la URL, para cambiar de hoja sin perder `from`. */
  searchParams: OrderDetailSearchParams;
}

/**
 * Detalle de pedido en hojas sobre la misma página:
 *
 * - "Pedido" (`OrderMainSheet`, por defecto): el pedido con el formato del
 *   formulario de cotización, en solo lectura.
 * - "Avances" (`OrderProgressSheet`): trazabilidad y surtido.
 * - "Documentos" (`OrderDocumentsSheet`, EC-914): los documentos del pedido,
 *   de `documentos/`, pedidos solo con la hoja abierta.
 * - "Historial" (`OrderHistorySheet`, EC-854): la línea de tiempo de la
 *   bitácora de documentos. Solo para quien puede leerla (`R-CORE` o
 *   `R-CORE-REPORTES`); sin ese permiso el selector no la ofrece y
 *   `?sheet=history` cae en "Pedido".
 *
 * La hoja activa vive en la URL (`?sheet=`, ver `orderDetailSheets`): sobrevive
 * a la recarga y cambiarla conserva `from` y el resto de parámetros. Esta
 * página solo compone: "Volver", las acciones de la barra superior (iguales en
 * ambas hojas), el cambio de hoja, los estados de carga/error y el diálogo de
 * documento, cuyo estado vive AQUÍ —por encima de las hojas— y se cierra al
 * cambiar de hoja.
 */
export function PedidoDetailContent({
  pedidoId,
  from,
  sheet: rawSheet,
  searchParams,
}: PedidoDetailContentProps) {
  const numericId = Number(pedidoId);
  const { data, isLoading, isInitialError, isFetching, error, refetch } =
    usePedidoDetailPage(numericId);
  const { data: session, status: sessionStatus } = useSession();
  const { phase: recoveryPhase } = useSessionRecovery();
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const companyId = useSessionCompanyId();
  // Permiso de la bitácora (hoja "Historial"). Sin él la hoja no existe:
  // el selector no la ofrece y `?sheet=history` cae en "Pedido".
  const isSessionPending = sessionStatus === "loading" || recoveryPhase === "recovering";
  const canSeeHistory = meetsPermissionRequirement(DOCUMENT_AUDIT_PERMISSION, session?.user);
  // `?sheet=history` con la sesión aún cargando: todavía no se sabe si existe
  // la hoja, así que ninguna se resuelve y la página sigue en "Cargando pedido"
  // hasta confirmarlo. Así hoja y selector nunca se contradicen (ni se pinta
  // "Pedido" para saltar luego a "Historial") y no sale `linea-tiempo` antes
  // del permiso.
  const isHistoryAccessPending =
    isSessionPending && !canSeeHistory && rawSheet === ORDER_HISTORY_SHEET;
  const sheet = resolveOrderDetailSheet(rawSheet, { canSeeHistory });
  // ¿Lo que pinta la página ya se sabe que NO es el pedido? Id inválido, o el
  // pedido en uno de los estados de error que cambian la página (404, carga
  // inicial fallida). Las consultas que van en paralelo con el pedido se
  // apagan con esto, que solo mira fallos ya ocurridos: nunca esperan a que el
  // pedido cargue, que reintroduciría la cascada (EC-768).
  const isValidPedidoId = Number.isInteger(numericId) && numericId > 0;
  const isPedidoUnavailable = !isValidPedidoId || isNotFoundError(error) || isInitialError;
  // Catálogo SAT de "Información Comercial" (régimen fiscal) pedido desde el
  // montaje, en paralelo con el pedido: la sección solo se monta cuando el
  // pedido ya llegó, y pedirlo ahí lo encadenaba detrás (EC-768). Misma llave
  // que la sección, que lo encuentra fresco (24 h) y no lo vuelve a pedir; sus
  // respaldos mientras carga no cambian. Solo en la hoja que lo pinta.
  useSatInfo({ enabled: sheet === "order" && !isPedidoUnavailable && !isHistoryAccessPending });
  // Acciones de Mesa de Control (edición en línea, SKU de muestra, Editar,
  // Cancelar, Retener y Liberar): la decisión del backend (`es_mesa_control` de la sesión,
  // EC-943), con el código `E-MESACONTROL-PEDIDOS` solo para una sesión
  // anterior que no la trae. Ver `canActAsMesaControl`.
  const canEditMesaControl = canActAsMesaControl(session?.user, MESA_CONTROL_PEDIDOS_PERMISSION);
  // Recompra aterriza en /sales/quotes/{id}/edit, así que exige EXACTAMENTE lo
  // que exige esa ruta (regla del proxy + guard de la página, ver
  // `canLandOnQuoteEdit`); si no, el usuario crearía la cotización y rebotaría
  // DESPUÉS, dejándola huérfana.
  const canRecomprar = canLandOnQuoteEdit(session?.user);

  // Documento abierto (`null` = cerrado). Un solo estado para todos los tipos
  // navegables; el diálogo se resuelve del registro según `openDoc.tipo`.
  const [openDoc, setOpenDoc] = useState<OpenOrderDocument | null>(null);
  // Línea de muestra cuyo diálogo de SKU está abierto (`null` = cerrado). Se
  // guarda el ID y no la línea: el diálogo la lee del detalle vigente, así que
  // refleja cada relectura (p. ej. la que sigue a vincular una talla).
  const [sampleSkuLineId, setSampleSkuLineId] = useState<number | null>(null);
  // Pedido cuyo diálogo de cancelación está abierto (`null` = cerrado).
  const [cancelTarget, setCancelTarget] = useState<PedidoCancelTarget | null>(null);
  // Pedido cuyo diálogo de Retener / Liberar está abierto (`null` = cerrado).
  const [retenerTarget, setRetenerTarget] = useState<PedidoCancelTarget | null>(null);
  const [liberarTarget, setLiberarTarget] = useState<PedidoCancelTarget | null>(null);
  // Botón "Más acciones". Cancelar, Retener y Liberar se abren desde un item
  // del menú que ya no existe al cerrar su diálogo: sin esto, el foco caería
  // en el `body`. Si el botón tampoco está (la página cambió de rama), Radix
  // hace lo de siempre.
  const moreActionsTriggerRef = useRef<HTMLButtonElement>(null);
  const returnFocusToMoreActions = (event: Event) => {
    const trigger = moreActionsTriggerRef.current;
    if (!trigger) return;
    event.preventDefault();
    trigger.focus();
  };
  // Ya cancelado, a la espera de que termine la navegación de salida: la página
  // deja de ofrecer acciones y hojas, que volverían a pedir el pedido (404).
  const [cancelled, setCancelled] = useState(false);
  // Trazabilidad de la hoja de Avances, pedida desde el montaje y en paralelo
  // con el pedido: la sección solo se monta cuando el pedido ya llegó (EC-768).
  // Esta es la ÚNICA consulta de la página: la sección la recibe por props.
  // Apagada en la hoja "Pedido" (no se pinta ahí), tras cancelar (respondería
  // 404) y mientras la página muestra un error del pedido; al volver a
  // encenderse se relee (`usePedidoTrazabilidad`).
  const trazabilidad = usePedidoTrazabilidad(numericId, {
    enabled: sheet === "progress" && !cancelled && !isPedidoUnavailable,
  });
  // Documentos de la hoja "Documentos" (EC-914): solo con esa hoja activa,
  // nunca junto con la trazabilidad (que es de "Avances"). Mismas reglas de
  // apagado que la trazabilidad; al volver a encenderse se relee.
  const documentos = usePedidoDocumentos(numericId, {
    enabled: sheet === ORDER_DOCUMENTS_SHEET && !cancelled && !isPedidoUnavailable,
  });
  // Línea de tiempo de la hoja "Historial": solo con la hoja activa y el
  // permiso ya CONFIRMADO (nunca mientras la sesión carga). En paralelo con el
  // pedido, como la trazabilidad (EC-768).
  const history = useDocumentTimeline("pedido", numericId, companyId, {
    enabled:
      sheet === ORDER_HISTORY_SHEET && canSeeHistory && !cancelled && !isPedidoUnavailable,
  });
  // La vinculación (corrida en curso, avance, resultados) vive AQUÍ y no en el
  // diálogo: así el diálogo se puede cerrar —o la hoja cambiar— a media corrida
  // sin perderla, y la celda SKU de la tabla ve el mismo avance.
  const sampleSkuLinking = useSampleSkuLinking({
    pedidoId: numericId,
    cotizacionId: data?.cotizacion ?? null,
  });
  // Al cambiar de hoja (botón, atrás/adelante del navegador) el documento
  // abierto se cierra en el mismo render: cada diálogo se abre desde UNA hoja
  // (los documentos, desde Documentos; las órdenes de trabajo y los folios de
  // surtido, desde Avances; el SKU de muestra, desde Pedido) y no debe
  // quedarse colgado sobre la otra.
  const [renderedSheet, setRenderedSheet] = useState<OrderDetailSheet>(sheet);
  if (renderedSheet !== sheet) {
    setRenderedSheet(sheet);
    setOpenDoc(null);
    setSampleSkuLineId(null);
  }
  const OpenDocDialog =
    openDoc && hasOrderDocumentDialog(openDoc.tipo) ? ORDER_DOCUMENT_DIALOGS[openDoc.tipo] : null;

  // `from` viene crudo de la URL: el guard lo compara contra la lista de
  // orígenes (no contra las llaves del objeto), así que `?from=constructor`
  // (o `toString`, `valueOf`) no resuelve a una función heredada de
  // `Object.prototype`. Faltante o desconocido → `DEFAULT_BACK`.
  const back = resolveBack(from, searchParams, (pathname) =>
    canAccessRoute(pathname, session?.user),
  );

  const BackLink = (
    <Link
      href={back.href}
      // Misma pastilla en ambos temas: un tono sobre la superficie de la tarjeta
      // (antes `bg-slate-50` se fundía con el fondo claro y solo se veía en
      // oscuro).
      className={BACK_BUTTON_CLASS}
    >
      <ArrowLeftIcon className={BACK_ARROW_CLASS} />
      <span className="text-sm font-medium">{back.label}</span>
    </Link>
  );

  // Tras cancelar, el pedido ya no existe para el backend (su detalle responde
  // 404): se sale a "Volver". `replace` para que el botón Atrás del navegador no
  // regrese a él. Va en TODAS las ramas de abajo: si un 404 llega a media
  // cancelación y la página cambia de rama, el diálogo sigue montado y la
  // navegación no se pierde. Las consultas del pedido salen de la caché cuando
  // esta página se desmonta (`useCancelPedido`).
  const cancelDialog = (
    <PedidoCancelDialog
      pedido={cancelTarget}
      onClose={() => setCancelTarget(null)}
      onCloseAutoFocus={returnFocusToMoreActions}
      onCancelled={() => {
        setCancelled(true);
        router.replace(back.href);
      }}
    />
  );

  if (Number.isNaN(numericId) || numericId <= 0) {
    return (
      <div className="w-full space-y-6">
        <div>{BackLink}</div>
        <ErrorState
          title="Pedido no válido"
          message="El identificador del pedido no es válido."
        />
      </div>
    );
  }

  if (cancelled) {
    return (
      <div className="w-full space-y-6">
        <div>{BackLink}</div>
        <Loader title="Pedido cancelado" message="Volviendo..." />
        {cancelDialog}
      </div>
    );
  }

  // 404: el pedido no existe, es de otra empresa o se desactivó. Reintentar no
  // cambiaría nada, así que no se ofrece (mismo criterio que el detalle de
  // factura). Aplica también si el 404 llega en un refetch.
  if (isNotFoundError(error)) {
    return (
      <div className="w-full space-y-6">
        <div>{BackLink}</div>
        <ErrorState
          title="Pedido no encontrado"
          message="El pedido no existe o no pertenece a tu empresa."
        />
        {cancelDialog}
      </div>
    );
  }

  // Solo la carga INICIAL fallida cambia la página por el error. Un refetch
  // fallido con datos en caché (p. ej. la relectura tras guardar un editor de
  // la cabecera) conserva la página y avisa por toast (`usePedidoDetailPage`).
  if (isInitialError) {
    return (
      <div className="w-full space-y-6">
        <div>{BackLink}</div>
        <ErrorState
          title="Error al cargar el pedido"
          message={extractErrorMessage(error, "No se pudo cargar la información.")}
        />
        <div className="flex justify-center">
          <Button
            type="button"
            variant="secondary"
            rounded="full"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RefreshIcon className="w-3.5 h-3.5" aria-hidden="true" />
            {isFetching ? "Reintentando..." : "Reintentar"}
          </Button>
        </div>
        {cancelDialog}
      </div>
    );
  }

  if (isLoading || !data || isHistoryAccessPending) {
    return (
      <div className="w-full space-y-6">
        <div>{BackLink}</div>
        <Loader title="Cargando pedido" message="Obteniendo detalle del pedido..." />
        {cancelDialog}
      </div>
    );
  }

  const showAccounting = canSeeAccounting(data);
  // Edición en línea de Fecha confirmada y Clasificación: ser Mesa de Control
  // y pedido no terminado. Independiente de `canEditPedidoMesaControl`,
  // que gobierna el botón Editar (guardado destructivo) con su propia regla.
  const canEditHeader = canEditMesaControl && !isPedidoTerminal(data.estatus);
  // Vincular SKU de muestra: misma regla que la edición en línea de la
  // cabecera (`canEditHeader`), partida en sus dos motivos para poder decirle
  // al usuario cuál aplica. Solo gobierna las ACCIONES; los indicadores, el
  // aviso y el diálogo se ven siempre, en solo lectura.
  const sampleSkuLinkBlock: SampleSkuLinkBlock | null = isPedidoTerminal(data.estatus)
    ? "closed"
    : canEditMesaControl
      ? null
      : "permission";
  // La línea se resuelve del detalle vigente. Si una relectura la quita (o deja
  // de ser muestra), el diálogo se cierra en este mismo render en vez de quedar
  // con un id que podría reabrirlo solo más adelante.
  const sampleSkuLine =
    sampleSkuLineId === null
      ? null
      : (data.detalles.find((linea) => linea.id === sampleSkuLineId && isSampleLine(linea)) ??
        null);
  if (sampleSkuLineId !== null && sampleSkuLine === null) {
    setSampleSkuLineId(null);
  }
  // Retener o Liberar (solo la que aplica): Mesa de Control y pedido no
  // cancelado (`pedidoRetencionAction`).
  const retencionAction = canEditMesaControl ? pedidoRetencionAction(data) : null;
  // Hojas que se ofrecen: "Historial" solo con el permiso confirmado.
  const sheets = availableOrderDetailSheets(canSeeHistory);

  return (
    <div className="w-full space-y-6">
      {/* ── Barra superior: "Volver" + cambio de hoja + acciones ───────────
          Tarjeta flotante con los mismos tokens que las secciones de la hoja
          (`SheetSection`: radio, borde y superficie), en versión
          semitransparente con desenfoque para que el contenido que pasa por
          debajo no se lea a través. `top-3`: al quedar fija deja un hueco, así
          que esquinas y borde siguen visibles. `z-10` la deja sobre el
          contenido y debajo de diálogos y popovers (van en portal). */}
      <div className="sticky top-3 z-10 flex flex-col gap-3 rounded-3xl border border-slate-200 dark:border-white/5 bg-white/90 dark:bg-zinc-900/90 backdrop-blur-md shadow-sm dark:shadow-none px-6 md:px-8 py-3">
        {/* Dos filas en la misma barra fija (EC-1079): arriba "Volver" y las
            acciones; abajo, en su propia fila, el cambio de hoja. Así las
            acciones caben en una línea en escritorio, sin importar lo largo
            de la etiqueta de "Volver". */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {BackLink}
          {/* Acciones a la derecha: a la vista las frecuentes (Recompra,
              Descargar PDF) y la principal (Editar); las ocasionales, en "Más
              acciones". En una pantalla angosta la fila baja de línea. */}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {/* Recompra: NO depende de `data.cotizacion` (el backend clona el
                pedido mismo, tenga o no cotización de origen). */}
            {canRecomprar && canRecomprarPedido(data.estatus) && (
              <OrderRecompraAction pedidoId={data.id} pedidoFolio={data.folio} />
            )}
            {/* En las tres hojas y en todo estatus legible (EC-856). */}
            <PedidoPdfButton pedido={data} />
            {/* Editar por Mesa de Control. Tres condiciones, todas necesarias:
                ser Mesa de Control (`canEditMesaControl`), tener
                cotización de origen —sin ella el endpoint responde 400, porque su
                contrato es editar-y-espejar— y un `estatus` editable (un pedido
                CANCELADO no se toca). */}
            {canEditMesaControl && data.cotizacion && canEditPedidoMesaControl(data.estatus) && (
              <Button asChild variant="primary">
                <Link
                  href={`/orders/${data.id}/edit-mesa-control`}
                  // El formulario de edición espera el contexto del onboarding de
                  // cotización (clientes y catálogos, sin productos: EC-1045;
                  // ninguna otra petición del detalle lo trae): se pide AL CLIC
                  // para que corra mientras llega la ruta y su chunk (EC-768).
                  // Sus productos van por id una vez leído el pedido. Misma llave
                  // y opciones que `useQuoteOnboardingContext`,
                  // que lo encuentra fresco al montar y no lo vuelve a pedir; si
                  // ya está fresco en caché, esto no pide nada. Un clic que abre
                  // la ruta en OTRA pestaña o ventana (modificadores, botón no
                  // principal) no navega aquí: no se pide nada en esta pestaña.
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    if (event.button !== 0) return;
                    void queryClient.prefetchQuery(getQuoteOnboardingContextQueryOptions());
                  }}
                  className="inline-flex items-center gap-2"
                >
                  <EditIcon className="w-4 h-4" aria-hidden="true" />
                  Editar
                </Link>
              </Button>
            )}
            {/* "Más acciones" (EC-1079), en este orden:
                - Ver stock digital (EC-1069): stock digital de los SKUs del
                  pedido en su sucursal; solo con acceso a alguna de las dos
                  pantallas de stock digital.
                - Retener / Liberar por Mesa de Control (nucleo-erp#1352):
                  congela el pedido sin cancelarlo, o lo libera. Solo la que
                  aplica.
                - Cancelar, separada y en rojo: misma regla que Editar. Un
                  CANCELADO legado (`activo = true`, de antes de `/cancelar/`)
                  no lo ofrece.
                Los diálogos siguen montados en la página (abajo): el menú solo
                fija su estado. Sin ningún item visible no se pinta. */}
            <PedidoMoreActionsMenu
              variantIds={data.detalles.flatMap((linea) =>
                isSampleLine(linea) ? [] : linea.tallas.map((talla) => talla.variante),
              )}
              sucursalId={data.sucursal}
              stockModule={digitalStockModuleForOrigin(from)}
              retencionAction={retencionAction}
              canCancel={canEditMesaControl && data.estatus !== PEDIDO_ESTATUS.CANCELADO}
              onRetener={() => setRetenerTarget({ id: data.id, folio: data.folio })}
              onLiberar={() => setLiberarTarget({ id: data.id, folio: data.folio })}
              onCancel={() => setCancelTarget({ id: data.id, folio: data.folio })}
              triggerRef={moreActionsTriggerRef}
            />
          </div>
        </div>
        {/* Cambio de hoja, en su propia fila y alineado a la izquierda: enlaces
            reales que conservan `from` y el resto de la query. `min-w-0
            max-w-full`: en un teléfono se desplaza dentro de la barra en vez
            de ensancharla. */}
        <div className="flex min-w-0 max-w-full">
          <OrderDetailSheetSelector
            sheets={sheets}
            active={sheet}
            hrefFor={(target) => buildOrderDetailSheetHref(pathname, searchParams, target)}
          />
        </div>
      </div>

      {/* Visible en todas las hojas mientras el pedido siga retenido. */}
      <PedidoRetencionNotice pedido={data} />

      {sheet === "order" ? (
        <OrderMainSheet
          pedido={data}
          showAccounting={showAccounting}
          canEditHeader={canEditHeader}
          sampleSkus={{
            onOpen: setSampleSkuLineId,
            block: sampleSkuLinkBlock,
            runningLineaIds: sampleSkuLinking.runningLineaIds,
            runProgress: sampleSkuLinking.runProgress,
            bulkRuns: sampleSkuLinking.bulkRuns,
            linkedSkus: sampleSkuLinking.linkedSkus,
            hasPendingSingle: sampleSkuLinking.pendingTallaIds.length > 0,
            onLinkAll: sampleSkuLinking.linkAll,
          }}
        />
      ) : sheet === "progress" ? (
        <OrderProgressSheet
          pedido={data}
          showAccounting={showAccounting}
          onOpenDoc={setOpenDoc}
          trazabilidad={trazabilidad}
        />
      ) : sheet === ORDER_DOCUMENTS_SHEET ? (
        <OrderDocumentsSheet pedido={data} documentos={documentos} onOpenDoc={setOpenDoc} />
      ) : (
        <OrderHistorySheet pedido={data} history={history} />
      )}

      {/* El diálogo de SKU de muestra ordena sus filas con el catálogo de
          tallas: se pide desde que carga el pedido (solo si tiene muestras)
          para que esté listo al abrirlo. */}
      {data.detalles.some(isSampleLine) && <SampleSkuSizeCatalogPrefetch />}

      {/* SKU de muestra por talla de una línea (se monta solo al abrir). */}
      {sampleSkuLine && (
        <SampleSkuLinkDialog
          linea={sampleSkuLine}
          block={sampleSkuLinkBlock}
          run={sampleSkuLinking.bulkRuns[sampleSkuLine.id]}
          runningLineaIds={sampleSkuLinking.runningLineaIds}
          runProgress={sampleSkuLinking.runProgress}
          pendingTallaIds={sampleSkuLinking.pendingTallaIds}
          onLinkOne={(tallaId) => sampleSkuLinking.linkOne(sampleSkuLine.id, tallaId)}
          onLinkAll={(tallaIds) =>
            sampleSkuLinking.linkAll([{ lineaId: sampleSkuLine.id, tallaIds }])
          }
          open={true}
          onOpenChange={(open) => {
            if (!open) setSampleSkuLineId(null);
          }}
        />
      )}

      {cancelDialog}
      <PedidoRetenerDialog
        pedido={retenerTarget}
        onClose={() => setRetenerTarget(null)}
        onCloseAutoFocus={returnFocusToMoreActions}
      />
      <PedidoLiberarDialog
        pedido={liberarTarget}
        onClose={() => setLiberarTarget(null)}
        onCloseAutoFocus={returnFocusToMoreActions}
      />

      {/* Detalle del documento (se monta solo al abrir; cada diálogo trae su
          propio detalle por id). El componente se resuelve del registro. */}
      {openDoc && OpenDocDialog && (
        <OpenDocDialog
          orderId={openDoc.id}
          pedidoId={numericId}
          open={true}
          onOpenChange={(open) => {
            if (!open) setOpenDoc(null);
          }}
        />
      )}
    </div>
  );
}
