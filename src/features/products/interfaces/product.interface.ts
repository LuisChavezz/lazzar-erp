import { ProductCategory } from "../../product-categories/interfaces/product-category.interface";
import type { CategoriaLineaRaw } from "../../product-categories/constants/categoriaLinea";
import { ProductType } from "../../product-types/interfaces/product-type.interface";
import { SatProdservCode } from "../../sat-prodserv-codes/interfaces/sat-prodserv-code.interface";
import { SatUnitCode } from "../../sat-unit-codes/interfaces/sat-unit-code.interface";
import { Tax } from "../../taxes/interfaces/tax.interface";
import { UnitOfMeasure } from "../../units-of-measure/interfaces/unit-of-measure.interface";


export interface Product {
  id: number;
  empresa: number;
  categoria_producto: ProductCategory["id"];
  /**
   * Nombre de la categoría (EC-905), también si está inactiva (el catálogo de
   * categorías solo trae activas). `null` sin categoría.
   */
  categoria_producto_nombre: string | null;
  /**
   * Línea de la categoría (EC-905), también si está inactiva: una de
   * `CategoriaProducto.Linea`, `""` si la categoría no tiene línea (materia
   * prima) o `null` sin categoría.
   */
  categoria_producto_linea: CategoriaLineaRaw | null;
  unidad_medida: UnitOfMeasure["id"] | null;
  /**
   * Unidad de inventario resuelta por el backend (`/catalogo/producto/`).
   * `null` si el material aún no tiene: entonces se elige al capturar el BOM
   * y el backend se la guarda. Opcionales por respuestas viejas en caché.
   */
  unidad_id?: number | null;
  unidad_nombre?: string | null;
  /** Corta, p. ej. "m" o "pz". */
  unidad_abreviatura?: string | null;
  impuesto: Tax["id"] | null;
  sat_prodserv: SatProdservCode["id_sat_prodserv"] | null;
  sat_unidad: SatUnitCode["id_sat_unidad"] | null;
  nombre: string;
  descripcion: string | null;
  /**
   * PK de `TipoProducto` (FK en el modelo), NO su `codigo`. Nullable: hay
   * productos importados sin tipo.
   */
  tipo: ProductType["id"] | null;
  precio_base: string;
  cod_proscai: string;
  /** Lo asigna el alta rápida; un producto dado de alta por otra vía puede no tenerlo. */
  codigo: string | null;
  activo: boolean;
  created_at: string;
  updated_at: string | null;
}

/**
 * Campos editables de `PATCH /catalogo/producto/{id}/`; solo viajan los que
 * cambiaron (`ProductPatch`). Los catálogos fiscales viajan
 * `null` cuando el producto no los tiene (ver `createProductEditSchema`).
 *
 * Fuera a propósito:
 *  - `empresa`: el serializer la marca `read_only` y la descartaría en silencio.
 *  - `tipo`: es de solo lectura en la edición. Es opcional en el modelo
 *    (`null=True`; nucleo-erp #865 lo hizo obligatorio y #882 lo revirtió), así
 *    que un PUT que lo omite conserva el valor guardado. Mandarlo, aunque fuera
 *    sin cambios, podría pisar un tipo que alguien cambió después de abrir el
 *    formulario, y daría 400 si ese tipo se dio de baja (`limit_choices_to`
 *    solo admite activos). Si el backend volviera a exigirlo, este PUT
 *    respondería 400.
 *  - `codigo`: lo asigna el alta rápida; omitirlo también lo conserva.
 */
export interface ProductUpdate {
  categoria_producto: ProductCategory["id"];
  unidad_medida: UnitOfMeasure["id"] | null;
  impuesto: Tax["id"] | null;
  sat_prodserv: SatProdservCode["id_sat_prodserv"] | null;
  sat_unidad: SatUnitCode["id_sat_unidad"] | null;
  nombre: string;
  descripcion: string;
  precio_base: number;
  activo: boolean;
}

/** Edición (PATCH): solo los campos que cambiaron. */
export type ProductPatch = Partial<ProductUpdate>;
