import type { StatusBadgeConfigEntry } from "@/src/components/StatusBadge";
import type { Supplier } from "../interfaces/supplier.interface";

/**
 * Tipos de proveedor (EC-1173): el nombre es el del campo del backend y también
 * el valor de `?clasificacion=`. Un proveedor puede tener varios o ninguno. El
 * orden es el que se ve en el formulario, las etiquetas, el filtro y los
 * reportes.
 */
export const SUPPLIER_TYPES = [
  "es_proveedor_mp",
  "es_proveedor_pt",
  "es_bordador",
  "es_maquilero",
  "es_internacional",
] as const;

export type SupplierType = (typeof SUPPLIER_TYPES)[number];

/** Única fuente de los nombres y colores de cada tipo. */
export const SUPPLIER_TYPE_CONFIG: Record<SupplierType, StatusBadgeConfigEntry & { label: string }> = {
  es_proveedor_mp: {
    label: "Materia prima",
    cls: "bg-orange-50 text-orange-700 dark:bg-orange-500/10 dark:text-orange-300",
    dot: "bg-orange-500",
  },
  es_proveedor_pt: {
    label: "Producto terminado",
    cls: "bg-lime-50 text-lime-700 dark:bg-lime-500/10 dark:text-lime-300",
    dot: "bg-lime-500",
  },
  es_bordador: {
    label: "Bordador",
    cls: "bg-fuchsia-50 text-fuchsia-700 dark:bg-fuchsia-500/10 dark:text-fuchsia-300",
    dot: "bg-fuchsia-500",
  },
  es_maquilero: {
    label: "Maquilero",
    cls: "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300",
    dot: "bg-violet-500",
  },
  es_internacional: {
    label: "Internacional",
    cls: "bg-slate-100 text-slate-700 dark:bg-slate-500/15 dark:text-slate-200",
    dot: "bg-slate-500",
  },
};

/** Qué se le compra a un proveedor internacional. */
export const INTERNATIONAL_GOODS = [
  "internacional_telas",
  "internacional_avios",
  "internacional_prendas",
] as const;

export type InternationalGood = (typeof INTERNATIONAL_GOODS)[number];

export const INTERNATIONAL_GOOD_LABELS: Record<InternationalGood, string> = {
  internacional_telas: "Telas",
  internacional_avios: "Avíos",
  internacional_prendas: "Prendas",
};

type SupplierTypeFlags = Pick<Supplier, SupplierType>;

/** Los tipos del proveedor, en el orden de `SUPPLIER_TYPES`. */
export const supplierTypesOf = (supplier: SupplierTypeFlags): SupplierType[] =>
  SUPPLIER_TYPES.filter((type) => supplier[type]);

/** "Materia prima, Bordador"; `""` sin tipos. Para los reportes. */
export const supplierTypesText = (supplier: SupplierTypeFlags): string =>
  supplierTypesOf(supplier)
    .map((type) => SUPPLIER_TYPE_CONFIG[type].label)
    .join(", ");

/** "Telas, Avíos": lo que se le compra a un proveedor internacional. */
export const internationalGoodsText = (supplier: Pick<Supplier, InternationalGood>): string =>
  INTERNATIONAL_GOODS.filter((good) => supplier[good])
    .map((good) => INTERNATIONAL_GOOD_LABELS[good])
    .join(", ");
