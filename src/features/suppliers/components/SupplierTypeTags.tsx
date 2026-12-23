import { StatusBadge } from "@/src/components/StatusBadge";
import { SUPPLIER_TYPE_CONFIG, supplierTypesOf, type SupplierType } from "../constants/supplierTypes";
import type { Supplier } from "../interfaces/supplier.interface";

/** Una etiqueta por cada tipo del proveedor; nada si no tiene ninguno. */
export function SupplierTypeTags({ supplier }: { supplier: Pick<Supplier, SupplierType> }) {
  return supplierTypesOf(supplier).map((type) => (
    <StatusBadge key={type} status={type} config={SUPPLIER_TYPE_CONFIG} />
  ));
}
