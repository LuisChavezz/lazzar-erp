import { Color } from "../../colors/interfaces/color.interface";
import { Company } from "../../companies/interfaces/company.interface";
import { Product } from "../../products/interfaces/product.interface";
import { Size } from "../../sizes/interfaces/size.interface";

export interface ProductVariant {
  nombre: string;
  id: number;
  producto: Product["id"];
  empresa: Company["id"];
  color: Color["id"];
  /** Nullable: la talla solo se exige a productos PT (ver `productRequiresTalla`). */
  talla: Size["id"] | null;
  sku: string;
  /** Código Proscai del producto padre (solo lectura; puede venir vacío). */
  cod_proscai: string;
  /**
   * SKU de producción (`MP{linea}-{color}-{talla}`) de una muestra dada de alta
   * en catálogo (solo lectura). `null` en variantes que no vienen de una muestra
   * o cuya muestra no tiene alta en catálogo.
   */
  sku_produccion?: string | null;
  /** Nombres resueltos del producto, color y talla (solo lectura). */
  producto_nombre: string;
  color_nombre: string;
  /**
   * Ausente (no `null`) cuando `talla` es `null`: el serializer resuelve
   * `talla.nombre` y DRF omite la clave si la relación está vacía.
   */
  talla_nombre?: string;
  precio_base: string;
  activo: boolean;
}

/**
 * Edición (PATCH): solo los campos que cambiaron. Sin `empresa`: el backend la
 * tiene de solo lectura al editar.
 */
export type ProductVariantPatch = Partial<Omit<ProductVariantCreate, "empresa">>;

export interface ProductVariantCreate {
  producto: Product["id"];
  empresa: Company["id"];
  color: Color["id"];
  /** `null` para productos que no son PT: el formulario no captura talla. */
  talla: Size["id"] | null;
  sku: string;
  precio_base: string;
  activo: boolean;
}
