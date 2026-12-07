import { getCurrencies } from "@/src/features/currency/services/actions";
import { getColors } from "@/src/features/colors/services/actions";
import { getSizes } from "@/src/features/sizes/services/actions";
import { getProductCategories } from "@/src/features/product-categories/services/actions";
import { getProductTypes } from "@/src/features/product-types/services/actions";
import { getUsers } from "@/src/features/users/services/actions";
import { getRoles } from "@/src/features/roles/services/actions";
import { getWarehouses } from "@/src/features/warehouses/services/actions";
import {
  BuildingIcon,
  MapPinIcon,
  InfoIcon,
  CapitalHumanoIcon,
  ListaPreciosIcon,
  InventariosIcon,
  ProductCategoriesIcon,
  ProductTypesIcon,
  ColorsIcon,
  SizesIcon,
  UnitsIcon,
  TaxIcon,
  SatProdServIcon,
  SatUnitCodesIcon,
  ProductIcon,
  ProductVariantsIcon,
  FolioIcon,
  EmbarquesIcon,
  ClipboardListIcon,
  HistoryIcon,
  TraspasosIcon,
} from "@/src/components/Icons";
import { getSatInfo } from "../../sat/services/actions";
import { getTaxes } from "../../taxes/services/actions";
import { getUnitsOfMeasure } from "../../units-of-measure/services/actions";
import { getSatProdservCodes } from "../../sat-prodserv-codes/services/actions";
import { getSatUnitCodes } from "../../sat-unit-codes/services/actions";
import { getSerieFolios } from "../../series-folios/services/actions";


export interface ConfigCardItem {
  title: string;
  description?: string;
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  view: string;
  group: string;
  adminOnly?: boolean;
  /**
   * Debe ser IDÉNTICA a la llave del hook que lee la vista (incluidos los
   * parámetros, aunque sean `undefined`: `["x", undefined]` no es `["x"]`), o el
   * prefetch llena una entrada que nadie lee.
   */
  prefetchKey?: (string | number | undefined)[];
  /**
   * Se pasa tal cual como `queryFn`, así que TanStack le entrega su contexto
   * como primer argumento. Una acción con parámetros opcionales va SIEMPRE
   * envuelta (`() => getX(param)`): TypeScript no lo detecta, y sin envolver el
   * contexto viaja como parámetro de la petición.
   */
  prefetchFn?: () => Promise<unknown>;
  /**
   * Alternativa a `prefetchKey`/`prefetchFn` para las tablas en modo servidor:
   * resuelve la llave y la consulta de su vista por defecto
   * (`serverTableDefaultQuery`) importando su módulo BAJO DEMANDA, así el menú
   * no carga las definiciones ni los servicios de cada tabla.
   */
  prefetchQuery?: () => Promise<{ queryKey: readonly unknown[]; queryFn: () => Promise<unknown> }>;
}

interface ConfigGroupItem {
  group: string;
  title: string;
  description: string;
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  accentClass: string;
  accentBgClass: string;
  accentShadowClass: string;
  actionLabel: string;
}

export const configGroups: ConfigGroupItem[] = [
  {
    group: "Organización",
    title: "Organización",
    description: "Sucursales, almacenes y ubicaciones operativas.",
    icon: BuildingIcon,
    accentClass: "text-sky-600 dark:text-sky-400",
    accentBgClass: "bg-sky-50 dark:bg-sky-500/10",
    accentShadowClass: "hover:shadow-sky-500/25 dark:hover:shadow-sky-500/25",
    actionLabel: "Ver estructura",
  },
  {
    group: "Usuarios y Accesos",
    title: "Usuarios y Accesos",
    description: "Usuarios y control de accesos del sistema.",
    icon: CapitalHumanoIcon,
    accentClass: "text-rose-600 dark:text-rose-400",
    accentBgClass: "bg-rose-50 dark:bg-rose-500/10",
    accentShadowClass: "hover:shadow-rose-500/25 dark:hover:shadow-rose-500/25",
    actionLabel: "Gestionar usuarios",
  },
  {
    group: "Información Fiscal",
    title: "Información Fiscal",
    description: "Impuestos, monedas e información fiscal.",
    icon: InfoIcon,
    accentClass: "text-amber-600 dark:text-amber-400",
    accentBgClass: "bg-amber-50 dark:bg-amber-500/10",
    accentShadowClass: "hover:shadow-amber-500/25 dark:hover:shadow-amber-500/25",
    actionLabel: "Configurar fiscal",
  },
  {
    group: "Catálogo de Productos",
    title: "Catálogo de Productos",
    description: "Categorías, tipos, colores, tallas y unidades.",
    icon: ProductCategoriesIcon,
    accentClass: "text-blue-600 dark:text-indigo-400",
    accentBgClass: "bg-blue-50 dark:bg-indigo-500/10",
    accentShadowClass: "hover:shadow-indigo-500/25 dark:hover:shadow-indigo-500/25",
    actionLabel: "Ver catálogo",
  },
  {
    group: "SAT y CFDI",
    title: "SAT y CFDI",
    description: "Claves SAT de productos, servicios y unidades.",
    icon: SatProdServIcon,
    accentClass: "text-emerald-600 dark:text-emerald-400",
    accentBgClass: "bg-emerald-50 dark:bg-emerald-500/10",
    accentShadowClass: "hover:shadow-emerald-500/25 dark:hover:shadow-emerald-500/25",
    actionLabel: "Ver claves SAT",
  },
  {
    group: "Productos",
    title: "Productos",
    description: "Productos y variantes comerciales.",
    icon: ProductIcon,
    accentClass: "text-violet-600 dark:text-violet-400",
    accentBgClass: "bg-violet-50 dark:bg-violet-500/10",
    accentShadowClass: "hover:shadow-violet-500/25 dark:hover:shadow-violet-500/25",
    actionLabel: "Gestionar productos",
  },
];

export const configCards: ConfigCardItem[] = [
  {
    title: "Almacenes",
    description: "Gestión de almacenes e inventarios",
    icon: InventariosIcon,
    view: "warehouses",
    group: "Organización",
    adminOnly: true,
    prefetchKey: ["warehouses"],
    prefetchFn: getWarehouses,
  },
  {
    title: "Ubicaciones",
    description: "Gestión de ubicaciones físicas",
    icon: MapPinIcon,
    view: "locations",
    group: "Organización",
    adminOnly: true,
    // La vista por defecto de `LocationList` (modo servidor, EC-1039).
    prefetchQuery: () =>
      import("../../locations/constants/locationsTable").then((m) => m.locationsTableDefaultQuery()),
  },
  {
    title: "Movimientos de Inventario",
    description: "Historial de movimientos de inventario",
    icon: HistoryIcon,
    view: "stock-movements",
    group: "Organización",
    adminOnly: true,
    // La vista por defecto de `StockMovementsView` (modo servidor, EC-1039).
    prefetchQuery: () =>
      import("../../stock-movements/constants/stockMovementsTable").then((m) =>
        m.stockMovementsTableDefaultQuery(),
      ),
  },
  {
    title: "Traspasos",
    description: "Traspasos de existencias entre almacenes",
    icon: TraspasosIcon,
    view: "stock-transfers",
    group: "Organización",
    adminOnly: true,
    // La vista por defecto de `StockTransfersView` (modo servidor, EC-1039).
    prefetchQuery: () =>
      import("../../stock-transfers/constants/stockTransfersTable").then((m) =>
        m.stockTransfersTableDefaultQuery(),
      ),
  },
  {
    title: "Proveedores",
    description: "Gestión de proveedores y cuentas por pagar",
    icon: EmbarquesIcon,
    view: "suppliers",
    group: "Organización",
    adminOnly: true,
    // La vista por defecto de `SupplierList` (modo servidor), no el catálogo
    // completo `["suppliers"]`, que la tabla no lee.
    prefetchQuery: () =>
      import("../../suppliers/utils/suppliersTableQueries").then((m) =>
        m.suppliersTableDefaultQuery(),
      ),
  },
  {
    title: "Monedas",
    description: "Catálogo de monedas y tipos de cambio",
    icon: ListaPreciosIcon,
    view: "currencies",
    group: "Información Fiscal",
    adminOnly: true,
    prefetchKey: ["currencies"],
    prefetchFn: getCurrencies,
  },
  {
    title: "Series y Folios",
    description: "Configuración de folios por documento",
    icon: FolioIcon,
    view: "series-folios",
    group: "Información Fiscal",
    adminOnly: true,
    prefetchKey: ["series-folios"],
    prefetchFn: getSerieFolios,
  },
  {
    title: "Usuarios",
    description: "Administración de usuarios y accesos",
    icon: CapitalHumanoIcon,
    view: "users",
    group: "Usuarios y Accesos",
    adminOnly: true,
    prefetchKey: ["users"],
    prefetchFn: getUsers,
  },
  {
    title: "Roles",
    description: "Administración de roles y permisos",
    icon: CapitalHumanoIcon,
    view: "roles",
    group: "Usuarios y Accesos",
    adminOnly: true,
    prefetchKey: ["roles"],
    prefetchFn: getRoles,
  },
  {
    title: "Información fiscal",
    icon: InfoIcon,
    view: "sat",
    group: "Información Fiscal",
    adminOnly: true,
    prefetchKey: ["sat-info"],
    prefetchFn: getSatInfo,
  },
  {
    title: "Categorías de Producto",
    description: "Administración de categorías de productos",
    icon: ProductCategoriesIcon,
    view: "product-categories",
    group: "Catálogo de Productos",
    adminOnly: true,
    prefetchKey: ["product-categories"],
    prefetchFn: getProductCategories,
  },
  {
    title: "Tipos de Producto",
    description: "Administración de tipos de productos",
    icon: ProductTypesIcon,
    view: "product-types",
    group: "Catálogo de Productos",
    adminOnly: true,
    prefetchKey: ["product-types"],
    prefetchFn: getProductTypes,
  },
  {
    title: "Colores",
    description: "Administración de colores",
    icon: ColorsIcon,
    view: "colors",
    group: "Catálogo de Productos",
    adminOnly: true,
    prefetchKey: ["colors"],
    prefetchFn: getColors,
  },
  {
    title: "Tallas",
    description: "Administración de tallas",
    icon: SizesIcon,
    view: "sizes",
    group: "Catálogo de Productos",
    adminOnly: true,
    prefetchKey: ["sizes"],
    prefetchFn: getSizes,
  },
  {
    title: "Unidades de Medida",
    description: "Administración de unidades de medida",
    icon: UnitsIcon,
    view: "units",
    group: "Catálogo de Productos",
    adminOnly: true,
    prefetchKey: ["units-of-measure"],
    prefetchFn: getUnitsOfMeasure,
  },
  {
    title: "Impuestos",
    description: "Administración de impuestos",
    icon: TaxIcon,
    view: "taxes",
    group: "Información Fiscal",
    adminOnly: true,
    prefetchKey: ["taxes"],
    prefetchFn: getTaxes,
  },
  {
    title: "SAT - claves de productos y servicios",
    description: "Administración de claves de productos y servicios",
    icon: SatProdServIcon,
    view: "sat-prod-serv",
    group: "SAT y CFDI",
    adminOnly: true,
    prefetchKey: ["sat-prodserv-codes"],
    prefetchFn: getSatProdservCodes,
  },
  {
    title: "SAT - claves de unidades",
    description: "Administración de claves de unidades",
    icon: SatUnitCodesIcon,
    view: "sat-unit-codes",
    group: "SAT y CFDI",
    adminOnly: true,
    prefetchKey: ["sat-unit-codes"],
    prefetchFn: getSatUnitCodes,
  },
  {
    title: "Productos",
    description: "Administración de productos",
    icon: ProductIcon,
    view: "products",
    group: "Productos",
    adminOnly: true,
    // La vista por defecto de `ProductList` (modo servidor, solo PT).
    prefetchQuery: () =>
      import("../../products/utils/catalogTableQueries").then((m) => m.productsTableDefaultQuery(3)),
  },
  {
    title: "Variantes de Producto",
    description: "Administración de variantes de productos",
    icon: ProductVariantsIcon,
    view: "product-variants",
    group: "Productos",
    adminOnly: true,
    // La vista por defecto de `ProductVariantList` (modo servidor).
    prefetchQuery: () =>
      import("../../products/utils/catalogTableQueries").then((m) =>
        m.productVariantsTableDefaultQuery(),
      ),
  },
  {
    title: "Materiales",
    description: "Administración de listas de materiales",
    icon: ClipboardListIcon,
    view: "bom",
    group: "Productos",
    adminOnly: true,
    // La vista por defecto de `BomList` (modo servidor, solo materia prima).
    prefetchQuery: () =>
      import("../../products/utils/catalogTableQueries").then((m) => m.productsTableDefaultQuery(2)),
  },
];
