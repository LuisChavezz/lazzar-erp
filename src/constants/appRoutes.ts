import type { ComponentType, SVGProps } from "react";
import { permissionRequirementCodes, type PermissionRequirement } from "../utils/permissions";
import { getRouteRequirement } from "../utils/routeAccess";
import { FINANCE_READ_PERMISSION } from "./financePermissions";
import {
  CapitalHumanoIcon,
  ClientesIcon,
  CalendarDaysIcon,
  ContractIcon,
  TrainingIcon,
  IncidentIcon,
  EvaluationIcon,
  ProductivityIcon,
  VacationIcon,
  AbsenceIcon,
  PayrollIcon,
  AttendanceIcon,
  ClipboardListIcon,
  ClockIcon,
  LayersIcon,
  UserIcon,
  ComprasIcon,
  CxcIcon,
  CxpIcon,
  DashboardIcon,
  ExistenciasIcon,
  FacturacionIcon,
  InventariosIcon,
  ListaPreciosIcon,
  OrdenesIcon,
  PedidosIcon,
  HistoryIcon,
  SettingsIcon,
  TasksIcon,
  OperationsIcon,
  EmailIcon,
  ScissorsIcon,
  SliceIcon,
  SpecialOrdersIcon,
  ProductIcon,
  ProductVariantsIcon,
  RulerIcon,
  ProduccionIcon,
  RecepcionesIcon,
  RouteIcon,
  PackingIcon,
  EmbarquesIcon,
  LabelsIcon,
  ScanLineIcon,
  ShieldCheckIcon,
  PackageXIcon,
  BancosIcon,
  WalletIcon,
  ReceiptIcon,
  NotaCreditoIcon,
  FacturaProveedorIcon,
  ContabilidadIcon,
  PlanCuentasIcon,
  CentrosCostoIcon,
  ConciliacionIcon,
  TrendingUpIcon,
} from "../components/Icons";

/**
 * Marca de tipo (no existe en runtime) que solo pone `withDerivedPermissions`.
 * Sin ella ningún literal es un `AppRouteItem`, así que no hay forma de
 * escribir a mano el `permission` de una hoja (EC-960).
 */
declare const derivedLeaf: unique symbol;

export interface AppRouteItem {
  key: string;
  label: string;
  path: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  description?: string;
  /**
   * Código que abre la hoja, o un ARREGLO que se cumple con CUALQUIERA de sus
   * códigos (misma forma que `routePermissions`). NO se declara: se DERIVA de
   * `path` con la misma regla que el proxy (`getRouteRequirement`, EC-960), así
   * que el sidebar nunca ofrece un enlace que el proxy rebote. Para cambiar el
   * permiso de una hoja se cambia su regla en `routePermissions`. `undefined`
   * solo si la ruta no tiene regla, y un test unitario lo impide.
   */
  readonly permission?: PermissionRequirement;
  parentPath?: string;
  showInSidebar?: boolean;
  /**
   * Sub-grupo de NAVEGACIÓN al que pertenece la hoja: la `key` de una entrada
   * de `sections` de su grupo. Solo tiene efecto si el grupo declara
   * `sections`. No confundir con los códigos de permiso "de sección"
   * (`R-<MODULO>-<SECCION>`): esto solo agrupa visualmente, no gatea nada.
   */
  section?: string;
  readonly [derivedLeaf]: true;
}

/** Sub-grupo de navegación intermedio entre el módulo y sus hojas. */
export interface AppRouteSection {
  key: string;
  label: string;
}

/**
 * Grupo de navegación. Solo es válido el que produce `withDerivedPermissions`
 * (es decir, los de `appRouteGroups`): sus hojas llevan la marca de derivación,
 * y un grupo escrito como literal no compila.
 */
export interface AppRouteGroup {
  key: string;
  label: string;
  description?: string;
  permission?: string;
  moduleLabel: string;
  modulePath: string;
  moduleDescription?: string;
  moduleIcon: ComponentType<SVGProps<SVGSVGElement>>;
  showInHome?: boolean;
  /**
   * Sub-grupos, en el orden en que se muestran. Opcional y gradual: un grupo
   * SIN `sections` se navega plano, como siempre. Con `sections`, el sidebar,
   * `ModuleNav` y el landing del módulo agrupan las hojas por su `section`
   * (ver `src/utils/routeSections.ts`). `items` sigue siendo la lista plana de
   * siempre, así que quien la recorre (p. ej. `getGroupAccessPermissions`) no
   * cambia; el orden de las hojas dentro de un sub-grupo es el de `items`.
   */
  sections?: AppRouteSection[];
  items: AppRouteItem[];
}

/**
 * Todos los permisos que dan acceso a ALGUNA pantalla del módulo: el del propio
 * módulo más el de cada una de sus secciones.
 *
 * Lo consumen los puntos de ENTRADA (tarjetas de Home, item de módulo del
 * sidebar) con `hasAnyPermission`. Usar solo `group.permission` dejaría sin
 * enlace a quien tenga una sección pero no el módulo, que es justo la
 * granularidad que persigue el catálogo.
 *
 * Solo cuentan las hojas NAVEGABLES (`showInSidebar !== false`), las mismas
 * entre las que `getModuleEntryHref` busca destino (EC-813). Una hoja oculta
 * (alta, detalle) no se abre desde el menú: con solo su código (p. ej.
 * `C-CRM-COTIZACIONES`) el módulo se ofrecería sin ningún sitio al que llevar.
 */
export const getGroupAccessPermissions = (group: AppRouteGroup): string[] => [
  ...new Set(
    [
      group.permission,
      ...group.items
        .filter((item) => item.showInSidebar !== false)
        .flatMap((item) => (item.permission ? permissionRequirementCodes(item.permission) : [])),
    ].filter(
      (permission): permission is string => Boolean(permission)
    )
  ),
];

/**
 * Hoja tal como se DECLARA en el catálogo: sin `permission`, que se deriva de
 * su `path` (ver `AppRouteItem.permission`). Escribirlo a mano no compila.
 */
type AppRouteItemDefinition = Omit<AppRouteItem, "permission" | typeof derivedLeaf>;

/** Grupo tal como se declara: sus hojas sin `permission`. */
type AppRouteGroupDefinition = Omit<AppRouteGroup, "items"> & {
  items: AppRouteItemDefinition[];
};

/** Hoja de un grupo con sub-grupos: `section` obligatorio y tipado a sus claves. */
type SectionedRouteItem<SectionKey extends string> =
  | (Omit<AppRouteItemDefinition, "section"> & { section: SectionKey })
  // Las rutas ocultas (detalle, alta) no se listan, así que pueden omitirlo.
  | (Omit<AppRouteItemDefinition, "section"> & { section?: SectionKey; showInSidebar: false });

/**
 * Declara un grupo con `sections` de forma que una `section` mal escrita, no
 * declarada u olvidada en una hoja navegable falle en COMPILACIÓN. Las claves
 * se infieren de `sections` (`const`); `NoInfer` impide que una hoja amplíe esa
 * unión con su propio valor. Devuelve una declaración de grupo normal: el resto
 * del catálogo y sus consumidores no cambian.
 */
const defineSectionedGroup = <const SectionKey extends string>(
  group: Omit<AppRouteGroupDefinition, "sections" | "items"> & {
    sections: readonly { key: SectionKey; label: string }[];
    items: SectionedRouteItem<NoInfer<SectionKey>>[];
  }
): AppRouteGroupDefinition => ({ ...group, sections: [...group.sections] });

/**
 * Completa cada hoja con el permiso que el proxy exige para su `path`
 * (`getRouteRequirement`, EC-960): la única fuente es `routePermissions`.
 */
const withDerivedPermissions = (group: AppRouteGroupDefinition): AppRouteGroup => ({
  ...group,
  items: group.items.map(
    (item) => ({ ...item, permission: getRouteRequirement(item.path) }) as AppRouteItem,
  ),
});

const appRouteGroupDefinitions: AppRouteGroupDefinition[] = [
  defineSectionedGroup({
    key: "system",
    label: "Panel de Control",
    description: "Reportes del sistema y bitácora de documentos.",
    permission: "R-CORE",
    moduleLabel: "Panel de Control",
    modulePath: "/system",
    moduleDescription:
      "Reportes del sistema (existencias, movimientos y auxiliar de inventario) y bitácora de documentos.",
    moduleIcon: DashboardIcon,
    showInHome: true,
    sections: [
      { key: "reports", label: "Reportes de inventario" },
      { key: "audit", label: "Auditoría" },
    ],
    items: [
      // Una ruta por reporte, todas con el código de Reportes: la regla
      // `/system/reports` de `routePermissions` las cubre por prefijo.
      {
        key: "system-reports-stock",
        label: "Reporte de Existencias",
        path: "/system/reports/existencias",
        icon: ExistenciasIcon,
        description: "Entradas, salidas y existencias por almacén y periodo.",
        section: "reports",
      },
      {
        key: "system-reports-movements",
        label: "Reporte de Movimientos",
        path: "/system/reports/movimientos",
        icon: HistoryIcon,
        description: "Entradas, salidas, ajustes y transferencias registrados por periodo.",
        section: "reports",
      },
      {
        key: "system-reports-ledger",
        label: "Auxiliar de Movimientos",
        path: "/system/reports/auxiliar",
        icon: LayersIcon,
        description: "Kardex de un SKU: cada movimiento con su saldo corrido.",
        section: "reports",
      },
      // Fuera de `/system/reports` a propósito: esa regla exige solo
      // R-CORE-REPORTES y la bitácora la abre también R-CORE (los mismos dos
      // códigos que exige el backend). La cubre la regla `/system`.
      {
        key: "system-document-audit",
        label: "Bitácora de documentos",
        path: "/system/document-audit",
        icon: HistoryIcon,
        description: "Altas, cambios de estatus, bajas y borrados de los documentos del ERP.",
        section: "audit",
      },
    ],
  }),
  {
    key: "sales",
    label: "CRM y ventas",
    description: "Prospectos, oportunidades, pedidos y clientes.",
    permission: "R-CRM",
    moduleLabel: "CRM y Ventas",
    modulePath: "/sales",
    moduleDescription: "Prospectos, oportunidades, actividades, cotizaciones y pedidos centralizados.",
    moduleIcon: ClientesIcon,
    showInHome: true,
    items: [
      {
        key: "sales-customers",
        label: "Clientes",
        path: "/sales/customers",
        icon: ClientesIcon,
      },
      {
        key: "sales-customer",
        label: "Cliente",
        path: "/sales/customers/[id]",
        icon: ClientesIcon,
        parentPath: "/sales/customers",
        showInSidebar: false,
      },
      {
        key: "sales-opportunities",
        label: "Oportunidades",
        path: "/sales/opportunities",
        icon: TrendingUpIcon,
        description: "Prospectos y negocios en curso, de la primera llamada a la cotización.",
        // Sin código propio en el catálogo de permisos: el backend solo exige
        // sesión y acota por vendedor. La cubre la regla "/sales" → R-CRM.
      },
      {
        key: "sales-quotes",
        label: "Cotizaciones",
        path: "/sales/quotes",
        icon: PedidosIcon,
      },
      {
        key: "sales-quotes-new",
        label: "Nuevo Cotización",
        path: "/sales/quotes/new",
        icon: PedidosIcon,
        // Su permiso sale de la regla de esta MISMA ruta en `routePermissions`
        // ("/sales/quotes/new" → C-CRM-COTIZACIONES): el alta exige el código de
        // creación, no el de lectura de la sección.
        parentPath: "/sales/quotes",
        showInSidebar: false,
      },
      {
        key: "sales-quotes-edit",
        label: "Editar Cotización",
        path: "/sales/quotes/[id]/edit",
        icon: PedidosIcon,
        parentPath: "/sales/quotes",
        showInSidebar: false,
      },
      {
        key: "sales-orders",
        label: "Mis Pedidos",
        path: "/sales/orders",
        icon: PedidosIcon,
        description: "Pedidos originados en las cotizaciones que creaste.",
      },
      {
        // EC-977: la misma pantalla que `operations-digital-stock`, con los
        // códigos de CRM (su regla en `routePermissions`).
        key: "sales-digital-stock",
        label: "Stock digital",
        path: "/sales/digital-stock",
        icon: InventariosIcon,
        description: "Existencia ALM-00, comprometido y entradas por SKU.",
      },
      {
        key: "sales-emails",
        label: "Correos",
        path: "/sales/emails",
        icon: EmailIcon,
      },
      {
        key: "sales-calendar",
        label: "Calendario",
        path: "/sales/calendar",
        icon: TasksIcon,
      },
    ],
  },
  defineSectionedGroup({
    key: "wms",
    label: "Operaciones de almacén - WMS",
    description: "Pedidos, recepción, calidad, surtido, embarque, envío, existencias y RFID.",
    permission: "R-WMS",
    moduleLabel: "Operaciones de Almacén",
    modulePath: "/wms",
    moduleDescription: "Recepción, calidad, surtido, embarque y envío de mercancía, existencias y etiquetado RFID.",
    moduleIcon: InventariosIcon,
    showInHome: true,
    sections: [
      { key: "operation", label: "Operación" },
      { key: "inventory", label: "Inventario" },
      { key: "rfid", label: "RFID" },
    ],
    items: [
      // ── Operación ───────────────────────────────────────────────────────────
      {
        key: "wms-orders",
        label: "Pedidos",
        path: "/wms/orders",
        icon: PedidosIcon,
        description: "Pedidos programados por Mesa de Control, listos para planear el surtido en almacén.",
        section: "operation",
      },
      {
        key: "wms-receipts",
        label: "Recepciones",
        path: "/wms/receipts",
        icon: RecepcionesIcon,
        section: "operation",
      },
      {
        key: "wms-quality-inspections",
        label: "Calidad",
        path: "/wms/quality-inspections",
        icon: ShieldCheckIcon,
        description: "Inspección de calidad de las recepciones: lo aprobado entra a existencias.",
        section: "operation",
      },
      {
        key: "wms-supplier-returns",
        label: "Devoluciones a proveedor",
        path: "/wms/supplier-returns",
        icon: PackageXIcon,
        description: "Devolución al proveedor de lo que calidad rechazó o puso en cuarentena.",
        section: "operation",
      },
      {
        key: "wms-picking",
        label: "Surtido",
        path: "/wms/picking",
        icon: RouteIcon,
        description: "Surtido de pedidos: recolección de productos en almacén.",
        section: "operation",
      },
      {
        key: "wms-order-fulfillment",
        label: "Avance de surtido",
        path: "/wms/order-fulfillment",
        icon: TrendingUpIcon,
        description: "Cuánto lleva surtido cada pedido y cuánto tiene todavía comprometido.",
        // Sin código de sección propio en el catálogo: es una vista de Surtido.
        section: "operation",
      },
      {
        key: "wms-packing",
        label: "Embarque",
        path: "/wms/packing",
        icon: PackingIcon,
        description: "Empaque de la mercancía proveniente de un surtido.",
        section: "operation",
      },
      {
        key: "wms-shipping",
        label: "Envíos",
        path: "/wms/shipping",
        icon: EmbarquesIcon,
        description: "Entrega de cajas empacadas al transportista.",
        section: "operation",
      },
      // ── Inventario ──────────────────────────────────────────────────────────
      {
        key: "wms-stock",
        label: "Existencias",
        path: "/wms/stock",
        icon: ExistenciasIcon,
        section: "inventory",
      },
      // OCULTO EN NAVEGACION: usa datos mock (src/features/locations/mocks/locations-dashboard.mock.ts:11). Restaurar cuando el backend exponga el endpoint real.
      // Sin código de sección en el catálogo (no existe R-WMS-UBICACIONES): al
      // restaurarse se queda a nivel de módulo salvo que se dé de alta el código.
      // {
      //   key: "wms-locations",
      //   label: "Ubicaciones",
      //   path: "/wms/locations",
      //   icon: MapPinIcon,
      //   section: "inventory",
      // },
      // ── RFID ────────────────────────────────────────────────────────────────
      {
        key: "wms-rfid-labels",
        label: "Etiquetas RFID",
        path: "/wms/rfid-labels",
        icon: LabelsIcon,
        description: "Consulta de etiquetas de producto: vista previa, ZPL generado y estatus de impresión.",
        section: "rfid",
      },
      {
        key: "wms-rfid-scanner",
        label: "Scanner RFID",
        path: "/wms/rfid-scanner",
        icon: ScanLineIcon,
        description: "Monitor en vivo del lector RFID: lecturas recibidas y su match contra las etiquetas impresas.",
        section: "rfid",
      },
      {
        key: "wms-rfid-readers",
        label: "Lectores RFID",
        path: "/wms/rfid-readers",
        icon: ScanLineIcon,
        description: "Alta y baja de los lectores RFID (cajones) y la URL de cada uno para el FX.",
        section: "rfid",
      },
      {
        key: "wms-rfid-reconciliations",
        label: "Encuadres RFID",
        path: "/wms/rfid-reconciliations",
        icon: ClipboardListIcon,
        description: "Conteo de etiquetas contra una OC u OP antes de la recepción: esperado, leído y diferencia.",
        section: "rfid",
      },
    ],
  }),
  defineSectionedGroup({
    key: "procurement",
    label: "Compras y abastecimiento",
    description: "Requisiciones, compras y recepciones.",
    permission: "R-COMPRAS",
    moduleLabel: "Compras y SCM",
    modulePath: "/procurement",
    moduleDescription: "Requisiciones, cotizaciones proveedor, órdenes de compra y recepciones.",
    moduleIcon: ComprasIcon,
    showInHome: true,
    sections: [
      { key: "operation", label: "Operación" },
      { key: "inventory", label: "Inventario" },
      { key: "master-data", label: "Terceros" },
      { key: "analytics", label: "Indicadores" },
    ],
    items: [
      // ── Operación ───────────────────────────────────────────────────────────
      {
        key: "procurement-sales-orders",
        label: "Pedidos",
        path: "/procurement/orders",
        icon: PedidosIcon,
        description: "Consulta de pedidos y su detalle para planear el abastecimiento.",
        section: "operation",
      },
      {
        key: "procurement-purchase-needs",
        label: "Necesidades de compra",
        path: "/procurement/purchase-needs",
        icon: OrdenesIcon,
        description: "Faltantes de material de las pre-órdenes de producción, agrupados por material para crear la orden de compra (dos si se mezclan materia prima y producto terminado).",
        // Cae en la regla de módulo `/procurement` (R-COMPRAS).
        section: "operation",
      },
      {
        key: "procurement-orders",
        label: "Órdenes de Compra",
        path: "/procurement/purchase-orders",
        icon: OrdenesIcon,
        section: "operation",
      },
      {
        key: "procurement-purchase-order-receipts",
        label: "Recepciones",
        path: "/procurement/purchase-order-receipts",
        icon: RecepcionesIcon,
        description: "Recepciones generadas a partir de órdenes de compra.",
        section: "operation",
      },
      // ── Inventario ──────────────────────────────────────────────────────────
      {
        key: "procurement-stock",
        label: "Existencias",
        path: "/procurement/stock",
        icon: ExistenciasIcon,
        description: "Consulta de existencias por almacén para planear el abastecimiento.",
        // Sin código de sección propio en el catálogo: la ruta cae en la regla
        // de módulo `/procurement` de `routePermissions` (R-COMPRAS).
        section: "inventory",
      },
      // ── Maestros ────────────────────────────────────────────────────────────
      {
        key: "procurement-suppliers",
        label: "Proveedores",
        path: "/procurement/suppliers",
        icon: ComprasIcon,
        description: "Catálogo de proveedores registrados en el sistema.",
        section: "master-data",
      },
      {
        key: "procurement-supplier",
        label: "Proveedor",
        path: "/procurement/suppliers/[id]",
        icon: ComprasIcon,
        parentPath: "/procurement/suppliers",
        showInSidebar: false,
      },
      // ── Indicadores ─────────────────────────────────────────────────────────
      {
        // Antes era el landing del módulo; vive aparte para que entrar a
        // Compras no espere al listado completo de OC (EC-695). Sin código de
        // sección propio: cae en la regla de módulo `/procurement` (R-COMPRAS).
        key: "procurement-dashboard",
        label: "Panel de compras",
        path: "/procurement/dashboard",
        icon: DashboardIcon,
        description: "Resumen de órdenes de compra activas, en curso y de mayor valor.",
        section: "analytics",
      },
      // OCULTO EN NAVEGACION: usa datos mock (src/features/purchase-order-reviews/mocks/purchase-order-review.mock.ts:11). Restaurar cuando el backend exponga el endpoint real.
      // {
      //   key: "procurement-order-reviews",
      //   label: "Revisión de Pedidos",
      //   path: "/procurement/order-reviews",
      //   icon: ComprasIcon,
      //   description: "Seguimiento del flujo completo de revisión de pedidos: desde la solicitud hasta el cierre con CxP.",
      // },
      // OCULTO EN NAVEGACION: usa datos mock (src/features/expense-purchase-requests/mocks/expense-purchase-request.mock.ts:14). Restaurar cuando el backend exponga el endpoint real.
      // {
      //   key: "procurement-expense-requests",
      //   label: "Solicitudes de Gastos",
      //   path: "/procurement/expense-requests",
      //   icon: CxpIcon,
      //   description: "Gestión de solicitudes de compras de gastos: desde el requerimiento hasta el cierre con Cobranza.",
      // },
      // OCULTO EN NAVEGACION: usa datos mock (src/features/pq-orders/mocks/pq-order.mock.ts:14). Restaurar cuando el backend exponga el endpoint real.
      // {
      //   key: "procurement-pq-orders",
      //   label: "Pedidos P.Q.",
      //   path: "/procurement/pq-orders",
      //   icon: PedidosIcon,
      //   description: "Seguimiento de pedidos de quincena vinculados a órdenes de compra: desde la generación hasta el surtido.",
      // },
    ],
  }),
  defineSectionedGroup({
    key: "manufacturing",
    label: "Producción",
    description: "BOM, rutas y producción.",
    permission: "R-PRODUCCION",
    moduleLabel: "Manufactura (Producción)",
    modulePath: "/manufacturing",
    moduleDescription: "BOM, rutas, órdenes de producción, avances y consumos de material.",
    moduleIcon: SettingsIcon,
    showInHome: true,
    sections: [
      { key: "operation", label: "Operación" },
      { key: "inventory", label: "Inventario" },
      { key: "catalog", label: "Catálogo" },
      { key: "analytics", label: "Indicadores" },
    ],
    items: [
      // ── Operación ───────────────────────────────────────────────────────────
      {
        key: "manufacturing-special-orders",
        label: "Fabricación Especial",
        path: "/manufacturing/special-orders",
        icon: SpecialOrdersIcon,
        description: "Pedidos con líneas de muestra (productos fuera de catálogo) y los servicios que llevan sus tallas.",
        // Regla propia en `routePermissions` (con su detalle `[id]`):
        // C-PRODUCCION-OP, quien puede crear OP.
        section: "operation",
      },
      {
        key: "manufacturing-pre-orders",
        label: "Pre-órdenes",
        path: "/manufacturing/pre-orders",
        icon: OrdenesIcon,
        description: "Materiales que necesita cada pedido especial antes de su OP: almacén valida, compras surte y producción crea la orden.",
        // Regla propia en `routePermissions`: C-PRODUCCION-OP.
        section: "operation",
      },
      {
        key: "manufacturing-production-orders",
        label: "Órdenes de Producción",
        path: "/manufacturing/production-orders",
        icon: ProduccionIcon,
        description: "Gestión del flujo de órdenes de producción: verificación de materiales, fabricación, avances y cierre.",
        section: "operation",
      },
      {
        key: "manufacturing-embroidery",
        label: "Órdenes de Bordado",
        path: "/manufacturing/embroidery",
        icon: ScissorsIcon,
        section: "operation",
      },
      {
        key: "manufacturing-reflective-orders",
        label: "Órdenes de Reflejante",
        path: "/manufacturing/reflective-orders",
        icon: RulerIcon,
        description: "Órdenes de trabajo para la aplicación de cinta reflejante sobre las prendas del pedido.",
        section: "operation",
      },
      {
        key: "manufacturing-corte-manga",
        label: "Órdenes de Corte de Manga",
        path: "/manufacturing/corte-manga",
        icon: SliceIcon,
        description: "Órdenes de trabajo para el corte de manga de las prendas del pedido.",
        section: "operation",
      },
      {
        key: "manufacturing-maquila-outputs",
        label: "Salidas a Maquila",
        path: "/manufacturing/maquila-outputs",
        icon: EmbarquesIcon,
        description: "Prendas que salen a confeccionarse con un maquilero o bordador (SM) y su recepción.",
        // Mismo permiso que las OP: la SM se genera desde la OP.
        section: "operation",
      },
      // ── Inventario ──────────────────────────────────────────────────────────
      {
        key: "manufacturing-stock",
        label: "Existencias",
        path: "/manufacturing/stock",
        icon: ExistenciasIcon,
        description: "Consulta de existencias por almacén para planear la producción.",
        // Sin código de sección propio en el catálogo: la ruta cae en la regla
        // de módulo `/manufacturing` de `routePermissions` (R-PRODUCCION).
        section: "inventory",
      },
      // ── Catálogo ────────────────────────────────────────────────────────────
      {
        key: "manufacturing-products",
        label: "Productos",
        path: "/manufacturing/products",
        icon: ProductIcon,
        description: "Catálogo de productos y alta rápida con código generado automáticamente.",
        // Sin código de sección propio en el catálogo de permisos: la ruta cae
        // en la regla de módulo `/manufacturing` de `routePermissions`.
        section: "catalog",
      },
      {
        key: "manufacturing-product-variants",
        label: "Variantes",
        path: "/manufacturing/product-variants",
        icon: ProductVariantsIcon,
        description: "Variantes de producto y alta rápida con SKU generado automáticamente.",
        // Igual que Productos: cae en la regla de módulo `/manufacturing`.
        section: "catalog",
      },
      // ── Indicadores ─────────────────────────────────────────────────────────
      {
        // Antes era el landing del módulo; ahora `/manufacturing` muestra los
        // accesos (como Mesa de Control) y el resumen vive aquí.
        key: "manufacturing-dashboard",
        label: "Dashboard",
        path: "/manufacturing/dashboard",
        icon: DashboardIcon,
        description: "Resumen operativo de los procesos de producción y bordado.",
        section: "analytics",
      },
      {
        key: "manufacturing-planning",
        label: "Planeación",
        path: "/manufacturing/planning",
        icon: TrendingUpIcon,
        description:
          "Rotación de producto terminado: qué resurtir, qué sobra, qué se vende lento y qué descontinuar.",
        // Sin código de sección propio en el catálogo de permisos (tampoco lo
        // exige el backend todavía, EC-875): la ruta cae en la regla de módulo
        // `/manufacturing` de `routePermissions` (R-PRODUCCION).
        section: "analytics",
      },
      // OCULTO EN NAVEGACION: usa datos mock (src/features/cedicor/mocks/cedicor-new-development.mock.ts:11). Restaurar cuando el backend exponga el endpoint real.
      // {
      //   key: "manufacturing-cedicor-product-development-orders",
      //   label: "Cedicor - Nuevo Desarrollo",
      //   path: "/manufacturing/cedicor-product-development-orders",
      //   icon: FactoryIcon,
      //   description: "Seguimiento del flujo de producción para nuevos desarrollos de producto.",
      // },
      // OCULTO EN NAVEGACION: usa datos mock (src/features/cedicor/mocks/cedicor-production-order.mock.ts:11). Restaurar cuando el backend exponga el endpoint real.
      // {
      //   key: "manufacturing-cedicor-production-orders",
      //   label: "Cedicor - Producción",
      //   path: "/manufacturing/cedicor-production-orders",
      //   icon: FactoryIcon,
      //   description: "Gestión de órdenes de producción para artículos de resurtido y stock.",
      // },
    ],
  }),
  defineSectionedGroup({
    key: "finance",
    label: "Finanzas y contabilidad",
    description: "Facturación, cuentas y bancos.",
    permission: FINANCE_READ_PERMISSION,
    moduleLabel: "Finanzas y Contabilidad",
    modulePath: "/finance",
    moduleDescription: "Facturación, CxC, CxP, tesorería, bancos y contabilidad general.",
    moduleIcon: ListaPreciosIcon,
    showInHome: true,
    // Primer módulo con sub-grupos. `items` va en el mismo orden que los
    // sub-grupos para que cada uno liste sus hojas en el orden acordado.
    sections: [
      { key: "receivables", label: "Cuentas por Cobrar" },
      { key: "payables", label: "Cuentas por Pagar" },
      { key: "treasury", label: "Tesorería" },
      { key: "accounting", label: "Contabilidad" },
      { key: "master-data", label: "Terceros" },
    ],
    items: [
      // ── Cuentas por Cobrar ──────────────────────────────────────────────────
      {
        key: "finance-invoicing",
        label: "Facturación",
        path: "/finance/invoicing",
        icon: FacturacionIcon,
        section: "receivables",
      },
      {
        key: "finance-accounts-receivable",
        label: "CxC (Cobrar)",
        path: "/finance/accounts-receivable",
        icon: CxcIcon,
        section: "receivables",
      },
      {
        // EC-542. Mismo código que CxC: un cobro se aplica contra cuentas por
        // cobrar. El backend no tiene código propio para cobros.
        key: "finance-collections",
        label: "Cobros",
        path: "/finance/collections",
        icon: ReceiptIcon,
        description: "Cobros de clientes aplicados contra cuentas por cobrar.",
        section: "receivables",
      },
      {
        key: "finance-credit-notes",
        label: "Notas de Crédito",
        path: "/finance/credit-notes",
        icon: NotaCreditoIcon,
        description: "Créditos sobre facturas de cliente, aplicados a cuentas por cobrar.",
        section: "receivables",
      },
      // ── Cuentas por Pagar ───────────────────────────────────────────────────
      {
        // EC-142. Junto a CxP porque registrar una factura de proveedor es lo que
        // genera su cuenta por pagar. Sin código de sección propio: la cubre el
        // `R-CONTABILIDAD` del prefijo `/finance`.
        key: "finance-supplier-invoices",
        label: "Facturas de Proveedor",
        path: "/finance/supplier-invoices",
        icon: FacturaProveedorIcon,
        description: "Facturas de mercancía recibida; al registrarse generan su cuenta por pagar.",
        section: "payables",
      },
      {
        // Reconstruida en EC-133 contra `/finanzas/cuentas-por-pagar/` (la
        // maqueta faker que ocupaba la ruta se eliminó en EC-134). Sin código de
        // sección propio: la cubre el `R-CONTABILIDAD` del prefijo `/finance`.
        key: "finance-accounts-payable",
        label: "CxP (Pagar)",
        path: "/finance/accounts-payable",
        icon: CxpIcon,
        description: "Cuentas por pagar a proveedores, con saldo y vencimiento.",
        section: "payables",
      },
      {
        key: "finance-payments",
        label: "Pagos",
        path: "/finance/payments",
        icon: ReceiptIcon,
        description: "Pagos a proveedor aplicados contra cuentas por pagar.",
        section: "payables",
      },
      // ── Tesorería ───────────────────────────────────────────────────────────
      {
        key: "finance-banks",
        label: "Bancos",
        path: "/finance/banks",
        icon: BancosIcon,
        description: "Catálogo de instituciones bancarias de la empresa.",
        section: "treasury",
      },
      {
        key: "finance-bank-accounts",
        label: "Cuentas Bancarias",
        path: "/finance/bank-accounts",
        // `WalletIcon`, no `BancosIcon`: ese (un `Landmark`, la institución) ya
        // es el de "Bancos", la hoja inmediatamente anterior en este mismo
        // sub-grupo (Tesorería), y dos entradas contiguas con el mismo icono no
        // se distinguen de un vistazo. Una cartera lee como la CUENTA, no como
        // el banco que la emite.
        icon: WalletIcon,
        description: "Cuentas bancarias por banco y moneda, con saldo y estatus.",
        section: "treasury",
      },
      {
        // Junto a Cuentas Bancarias porque se concilia UNA cuenta contra su
        // estado de cuenta. Sin código de sección propio: la cubre el
        // `R-CONTABILIDAD` del prefijo `/finance`.
        key: "finance-bank-reconciliations",
        label: "Conciliaciones",
        path: "/finance/bank-reconciliations",
        icon: ConciliacionIcon,
        description:
          "Cuadre del estado de cuenta contra los libros, por cuenta y periodo.",
        section: "treasury",
      },
      // ── Contabilidad ────────────────────────────────────────────────────────
      {
        // Sustituye a la entrada "finance-accounting" que estaba comentada aquí
        // ("restaurar cuando el backend exponga el endpoint real"): el endpoint
        // real es `/finanzas/polizas/` y esta pantalla lo consume. NO se
        // reutilizó aquella ruta: `/finance/accounting` seguía sirviendo una
        // maqueta faker con campos que el backend no tiene (`naturaleza`,
        // `saldo`, un tipo "cierre"), así que apuntar la entrada ahí habría
        // llevado a datos inventados. Esa maqueta y su ruta se eliminaron en
        // EC-139, con la llegada del catálogo real de cuentas contables.
        //
        // Segmento en español, contra la convención kebab-inglés del resto de
        // finanzas, por el mismo motivo que `/manufacturing/corte-manga`: es el
        // término que usa el negocio, el que nombra al endpoint
        // (`/finanzas/polizas/`), el de la etiqueta visible y el del módulo de
        // features. "accounting-entries" habría chocado además con
        // `accounting-entry.interface.ts`, que es de la maqueta.
        key: "finance-polizas",
        label: "Pólizas",
        path: "/finance/polizas",
        icon: ContabilidadIcon,
        description:
          "Asientos contables de partida doble, con cuadre de cargos y abonos.",
        section: "accounting",
      },
      {
        // EC-139. Junto a Pólizas porque es el catálogo que alimenta sus
        // movimientos: una cuenta activa que acepta movimientos es lo único que
        // el selector de la póliza ofrece. Sin código de sección propio: la
        // cubre el `R-CONTABILIDAD` del prefijo `/finance`.
        //
        // Segmento en kebab-inglés como el resto de finanzas
        // (`bank-accounts`, `credit-notes`, `supplier-invoices`); `polizas`, en
        // español, es la excepción documentada arriba.
        key: "finance-chart-of-accounts",
        label: "Plan de Cuentas",
        path: "/finance/chart-of-accounts",
        icon: PlanCuentasIcon,
        description:
          "Catálogo de cuentas contables por tipo y nivel, con su estatus.",
        section: "accounting",
      },
      {
        // EC-140. Junto al Plan de Cuentas porque es el otro catálogo que
        // alimenta la captura de una póliza: el centro de costo es opcional en
        // la cabecera y en cada movimiento. Sin código de sección propio: la
        // cubre el `R-CONTABILIDAD` del prefijo `/finance`.
        key: "finance-cost-centers",
        label: "Centros de Costo",
        path: "/finance/cost-centers",
        icon: CentrosCostoIcon,
        description:
          "Catálogo de centros de costo para imputar los movimientos de una póliza.",
        section: "accounting",
      },
      // ── Maestros ────────────────────────────────────────────────────────────
      {
        key: "finance-accounting-customers",
        label: "Clientes",
        path: "/finance/accounting-customers",
        icon: ClientesIcon,
        section: "master-data",
      },
      // OCULTO EN NAVEGACION: usa datos mock (src/features/price-lists/components/PriceListList.tsx:5, arreglo literal). Restaurar cuando el backend exponga el endpoint real.
      // {
      //   key: "finance-price-lists",
      //   label: "Lista de Precios",
      //   path: "/finance/price-lists",
      //   icon: ListaPreciosIcon,
      // },
    ],
  }),
  defineSectionedGroup({
    key: "hr",
    label: "Capital humano",
    description: "Plantilla, nómina y asistencia.",
    permission: "R-RH",
    moduleLabel: "Capital Humano (HR)",
    modulePath: "/hr",
    moduleDescription: "Plantilla, asistencia, nómina y desempeño del talento de la organización.",
    moduleIcon: CapitalHumanoIcon,
    showInHome: true,
    sections: [
      { key: "organization", label: "Organización" },
      { key: "labor-administration", label: "Administración Laboral" },
      { key: "attendance-incidents", label: "Asistencia e Incidencias" },
      { key: "development", label: "Desarrollo" },
    ],
    items: [
      // ── Organización ──────────────────────────────────────────────────────────
      {
        key: "hr-employees",
        label: "Empleados",
        path: "/hr/employees",
        icon: UserIcon,
        description: "Plantilla de la organización.",
        section: "organization",
      },
      {
        key: "hr-areas",
        label: "Áreas",
        path: "/hr/areas",
        icon: LayersIcon,
        description: "Áreas operativas de cada departamento.",
        section: "organization",
      },
      {
        key: "hr-positions",
        label: "Puestos",
        path: "/hr/positions",
        icon: ClipboardListIcon,
        description: "Catálogo de puestos y su área asignada.",
        section: "organization",
      },
      {
        key: "hr-shifts",
        label: "Turnos",
        path: "/hr/shifts",
        icon: ClockIcon,
        description: "Horarios, días laborales y tolerancia de retardo.",
        section: "organization",
      },
      // ── Administración Laboral ────────────────────────────────────────────────
      {
        key: "hr-contracts",
        label: "Contratos",
        path: "/hr/contracts",
        icon: ContractIcon,
        description: "Contratos laborales, vigencia y salario de cada empleado.",
        section: "labor-administration",
      },
      {
        key: "hr-calendars",
        label: "Calendarios",
        path: "/hr/calendars",
        icon: CalendarDaysIcon,
        description: "Días laborables, descansos y festivos por turno.",
        section: "labor-administration",
      },
      {
        key: "hr-vacations",
        label: "Vacaciones",
        path: "/hr/vacations",
        icon: VacationIcon,
        description: "Solicitudes de vacaciones, su aprobación y trazabilidad.",
        section: "labor-administration",
      },
      {
        key: "hr-absences",
        label: "Permisos y Ausencias",
        path: "/hr/absences",
        icon: AbsenceIcon,
        description: "Permisos, incapacidades y faltas injustificadas.",
        section: "labor-administration",
      },
      {
        key: "hr-payroll",
        label: "Nóminas",
        path: "/hr/payroll",
        icon: PayrollIcon,
        description: "Nóminas quincenales: percepciones, deducciones y pago.",
        section: "labor-administration",
      },
      // ── Asistencia e Incidencias ──────────────────────────────────────────────
      {
        key: "hr-attendance",
        label: "Asistencia",
        path: "/hr/attendance",
        icon: AttendanceIcon,
        description: "Pase de lista diario: entradas, salidas e historial.",
        section: "attendance-incidents",
      },
      {
        key: "hr-incidents",
        label: "Incidencias",
        path: "/hr/incidents",
        icon: IncidentIcon,
        description: "Retardos, faltas y otras incidencias de cada empleado.",
        section: "attendance-incidents",
      },
      // ── Desarrollo ────────────────────────────────────────────────────────────
      {
        key: "hr-trainings",
        label: "Capacitaciones",
        path: "/hr/trainings",
        icon: TrainingIcon,
        description: "Cursos de cada empleado: estado, horas y calificación.",
        section: "development",
      },
      {
        key: "hr-evaluations",
        label: "Evaluaciones",
        path: "/hr/evaluations",
        icon: EvaluationIcon,
        description: "Evaluaciones de desempeño, competencias y objetivos.",
        section: "development",
      },
      {
        key: "hr-productivity",
        label: "Productividad",
        path: "/hr/productivity",
        icon: ProductivityIcon,
        description: "Metas y resultados de cada empleado, con su cumplimiento.",
        section: "development",
      },
    ],
  }),
  defineSectionedGroup({
    key: "operations",
    label: "Mesa de Control",
    description: "Panel de control general de la organización, con visión global de las operaciones y rendimiento.",
    permission: "R-MESACONTROL",
    moduleLabel: "Mesa de Control",
    modulePath: "/operations",
    moduleDescription: "Panel de control general de la organización, con visión global de las operaciones y rendimiento.",
    moduleIcon: OperationsIcon,
    showInHome: true,
    sections: [
      { key: "commercial-operations", label: "Operación Comercial" },
      { key: "tracking", label: "Existencias" },
      { key: "master-data", label: "Terceros" },
      { key: "communication", label: "Comunicación" },
      { key: "analytics", label: "Indicadores" },
    ],
    items: [
      // ── Operación Comercial ─────────────────────────────────────────────────
      {
        key: "operations-quotes",
        label: "Cotizaciones",
        path: "/operations/quotes",
        icon: PedidosIcon,
        section: "commercial-operations",
      },
      {
        key: "operations-orders",
        label: "Pedidos",
        path: "/operations/orders",
        icon: PedidosIcon,
        section: "commercial-operations",
      },
      {
        // Ruta HERMANA de `/operations/orders`, no anidada: `SidebarItem` y
        // `ModuleNav` marcan activo por prefijo, así que anidada resaltaría
        // también "Pedidos". Su permiso vive en su propia regla de
        // `routePermissions`.
        key: "operations-scheduled-orders",
        label: "Pedidos Programados",
        path: "/operations/scheduled-orders",
        icon: CalendarDaysIcon,
        section: "commercial-operations",
      },
      // ── Existencias ─────────────────────────────────────────────────────────
      {
        key: "operations-inventory-pipeline",
        label: "Existencias, Producción y Compras",
        path: "/operations/inventory-pipeline",
        icon: InventariosIcon,
        section: "tracking",
      },
      {
        // EC-977: la misma pantalla que `sales-digital-stock`, con los códigos
        // de Mesa de Control (su regla en `routePermissions`).
        key: "operations-digital-stock",
        label: "Stock digital",
        path: "/operations/digital-stock",
        icon: InventariosIcon,
        section: "tracking",
      },
      // OCULTO EN NAVEGACION: pagina placeholder sin datos. Restaurar cuando tenga implementacion real.
      // {
      //   key: "operations-samples",
      //   label: "Muestras",
      //   path: "/operations/samples",
      //   icon: SamplesIcon,
      // },
      // ── Maestros ────────────────────────────────────────────────────────────
      {
        key: "operations-customers",
        label: "Clientes",
        path: "/operations/customers",
        icon: ClientesIcon,
        section: "master-data",
      },
      // ── Comunicación ────────────────────────────────────────────────────────
      {
        key: "operations-emails",
        label: "Correos",
        path: "/operations/emails",
        icon: EmailIcon,
        section: "communication",
      },
      {
        key: "operations-calendar",
        label: "Calendario",
        path: "/operations/calendar",
        icon: TasksIcon,
        section: "communication",
      },
      // ── Indicadores ─────────────────────────────────────────────────────────
      {
        // Antes era el landing del módulo; vive aparte para que entrar a Mesa
        // de Control no espere a las cotizaciones en revisión (EC-694). Todo
        // el panel son cotizaciones (`/ventas/mesa-control/`), así que exige
        // el código de Cotizaciones, igual que su regla en `routePermissions`.
        key: "operations-dashboard",
        label: "Dashboard",
        path: "/operations/dashboard",
        icon: DashboardIcon,
        description: "Cotizaciones por autorizar, actividad reciente y montos por estatus.",
        section: "analytics",
      },
    ],
  }),
  {
    key: "config",
    label: "Configuración",
    description: "Parámetros y catálogos del sistema.",
    permission: "R-CONFIGURACION",
    moduleLabel: "Configuración",
    modulePath: "/config",
    moduleDescription: "Parámetros generales y catálogos maestros.",
    moduleIcon: SettingsIcon,
    showInHome: false,
    items: [],
  },
];

export const appRouteGroups: AppRouteGroup[] = appRouteGroupDefinitions.map(withDerivedPermissions);
