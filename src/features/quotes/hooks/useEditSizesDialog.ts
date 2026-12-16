'use client';

/**
 * useEditSizesDialog.ts
 *
 * Hook contenedor para el diálogo de edición de tallas de una partida
 * específica de la cotización.
 *
 * Responsabilidades:
 * - Encapsula `useSizesState` inicializado con el item actual.
 * - Construye el `CatalogRow` necesario para `StepSizes` a partir del item.
 * - Auto-expande el producto único al montar (el diálogo siempre edita un solo producto).
 * - Provee `handleSave` que valida (al menos una talla con cantidad > 0),
 *   construye el payload y actualiza el item con las nuevas tallas y la cantidad total.
 * - A diferencia de bordados y reflejantes, NO existe opción de quitar tallas:
 *   siempre debe quedar al menos una con cantidad > 0.
 * - Expone `sizesStepProps` listos para pasar a `<StepSizes />`.
 *
 * Patrón: Container Hook (idéntico a `useEditEmbroideryDialog` y
 * `useEditReflectiveDialog`). La clave `key` en QuoteForm fuerza el remount
 * al cambiar de partida, garantizando estado limpio sin reset manual.
 */

import { useCallback, useMemo, useState } from 'react';
import type { Size } from '../../sizes/interfaces/size.interface';
import { MUESTRA_ROW_ID } from '../types';
import type { CatalogRow, QuoteItem } from '../types';
import { useSizesState } from './useSizesState';
import { useMuestraCategorySizes } from './useMuestraCategorySizes';
import {
  findIncompatibleSizes,
  getMuestraSizesBlock,
  MUESTRA_SIZES_EMPTY_EDIT_HINT,
  MUESTRA_SIZES_PENDING,
} from '../utils/muestraCategorySizes';
import { reflectiveInventoryCapError } from '../utils/reflectiveInventoryCap';
import { resolveCatalogLineSizes, type CatalogLineSizesProduct } from '../utils/catalogLineSizes';

const NO_RETRY = () => {};

export interface UseEditSizesDialogOptions {
  /** Partida cuyas tallas se van a editar. */
  item: QuoteItem | null;
  /**
   * Índice (0-based) de la partida en la cotización, `null` sin partida. Nombra
   * la partida en el mensaje del tope de reflejante «Del inventario»
   * (`Partida N`, índice + 1, igual que el backend).
   */
  itemIndex: number | null;
  /** Catálogo completo de tallas disponibles. */
  sizes: Size[];
  /**
   * `codigo` del producto de la partida, leído del catálogo ya cargado
   * (`QuoteItem` no lo trae); `""` en una muestra o si no tiene (EC-1056).
   */
  codigo?: string;
  /**
   * `cod_proscai` del producto de la partida, leído del catálogo ya cargado
   * (`QuoteItem` no lo trae); `""` en una muestra o si no tiene (EC-1054).
   */
  codProscai?: string;
  /**
   * Producto resuelto de la partida (`findLineProduct` sobre los productos
   * resueltos, EC-1045); `undefined` en una muestra o si no se cargó. Decide
   * las tallas que se ofrecen (`resolveCatalogLineSizes`).
   */
  product?: CatalogLineSizesProduct;
  /** Callback de apertura/cierre del diálogo. */
  onOpenChange: (open: boolean) => void;
}

/**
 * `useEditSizesDialog`
 * Hook que orquesta el estado del diálogo de edición de tallas.
 */
export function useEditSizesDialog({
  item,
  itemIndex,
  sizes,
  codigo = '',
  codProscai = '',
  product,
  onOpenChange,
}: UseEditSizesDialogOptions) {
  // Una MUESTRA toma las tallas de su categoría (EC-647), no `availableSizes`:
  // la rehidratada no lo trae y la recién agregada guardó la lista de cuando se
  // capturó. Sin categoría, el catálogo global, como siempre.
  const muestraCategoryId = item?.tipo === 'muestra' ? item.categoria_producto ?? null : null;
  const getMuestraSizes = useMuestraCategorySizes(
    muestraCategoryId !== null ? [muestraCategoryId] : [],
    sizes
  );
  const muestraSizes = item?.tipo === 'muestra' ? getMuestraSizes(muestraCategoryId) : null;

  // Catálogo (EC-1045, `resolveCatalogLineSizes`): las tallas de las variantes
  // del producto resuelto; si se cargó SIN variantes para esta partida, solo las
  // tallas que ya lleva, con aviso (nunca el catálogo global). Sin producto
  // cargado, las guardadas en el item o, sin ellas, el catálogo global.
  const catalogLineSizes = useMemo(
    () =>
      item && item.tipo !== 'muestra'
        ? resolveCatalogLineSizes<Size>(item, product, sizes)
        : null,
    [item, product, sizes]
  );
  const sizesNotice = catalogLineSizes?.notice ?? null;
  const effectiveSizes: Size[] = useMemo(
    () => (muestraSizes ? muestraSizes.sizes : catalogLineSizes?.sizes ?? sizes),
    [muestraSizes, catalogLineSizes, sizes]
  );

  // El `key` del componente EditSizesDialog cambia con el índice del item,
  // forzando el remount y la reinicialización limpia de useSizesState.
  const sizesState = useSizesState({ initialItem: item });

  /**
   * Clave con la que se indexa esta partida en `sizeQuantitiesPerProduct`.
   *
   * Para catálogo es su `productoId`. Una partida de MUESTRA no tiene uno
   * (`null`), así que usa la clave sintética `MUESTRA_ROW_ID` — la MISMA que
   * `buildInitialSizeMap` emplea para sembrar sus cantidades, y la misma que el
   * diálogo de alta usa para su fila sintética.
   *
   * Una constante fija basta: `EditSizesDialog` se remonta por partida vía su
   * `key` en QuoteForm, así que nunca hay dos sesiones de edición vivas a la vez
   * y no puede haber colisión.
   */
  const rowId = item ? item.productoId ?? MUESTRA_ROW_ID : null;

  // Tallas guardadas que no son de la categoría de la muestra (datos de antes de
  // EC-647). Se listan marcadas para quitarlas a mano: `getItemSizes` solo
  // recorre `effectiveSizes`, así que guardar con ellas las perdería en silencio.
  // Solo cuando la lista es la de la categoría (`restricted`) y ya cargó: sin
  // categoría (catálogo global) una talla ausente no es "de otra categoría".
  // Con una categoría sin tallas (`empty`, #927) TODAS las capturadas quedan
  // fuera: se listan igual, para que se vea lo que se perderá al quitar la
  // muestra, y la confirmación sigue frenada por el estado.
  const muestraSizesStatus = muestraSizes?.status ?? null;
  const isRestricted = muestraSizes?.restricted ?? false;
  const incompatibleSizes = useMemo(
    () =>
      ((muestraSizesStatus === null && isRestricted) || muestraSizesStatus === 'empty') &&
      rowId !== null
        ? findIncompatibleSizes(sizesState.sizeQuantitiesPerProduct[rowId], effectiveSizes, [
            ...(item?.tallas ?? []).map((talla) => ({ id: talla.tallaId, nombre: talla.nombre })),
            ...sizes,
          ])
        : [],
    [muestraSizesStatus, isRestricted, rowId, sizesState.sizeQuantitiesPerProduct, effectiveSizes, item?.tallas, sizes]
  );
  const { updateSizeQuantity, clearSizeError } = sizesState;
  const retryMuestraSizes = muestraSizes?.retry ?? NO_RETRY;

  // Auto-expande el producto único al montar: el diálogo edita un solo
  // producto y siempre debe mostrarse expandido para facilitar la edición.
  const [openProductId, setOpenProductId] = useState<number | null>(rowId);

  /**
   * Construye el `CatalogRow` requerido por `StepSizes` a partir del item.
   * `id` debe igualar `item.productoId` ya que es la clave usada en
   * `sizeQuantitiesPerProduct` por `useSizesState`.
   */
  const selectedRow = useMemo<CatalogRow | null>(() => {
    if (!item || rowId === null) return null;
    // Sirve a las DOS variantes: `rowId` ya resolvió la clave sintética cuando
    // la partida es de muestra. El resto de la fila se lee del item, así que no
    // hace falta ir al catálogo ni distinguir aquí por tipo.
    return {
      id: rowId,
      productoId: rowId,
      nombre: item.descripcion,
      descripcion: item.descripcion,
      codigo,
      codProscai,
      unidad: item.unidad ?? '',
      precio: item.precio,
      isActive: true,
    };
  }, [item, rowId, codigo, codProscai]);

  /**
   * Valida que exista al menos una talla con cantidad > 0 y, si es válida,
   * construye el payload y notifica al padre.
   * Actualiza `cantidad` con la suma total de piezas entre todas las tallas.
   */
  const handleSave = useCallback(
    (onSave: (updatedItem: QuoteItem) => void) => {
      if (!item || itemIndex === null || !selectedRow) return;

      // Lista de la categoría sin cargar, o tallas fuera de ella: no se guarda
      // (`getMuestraSizesBlock`).
      const block = getMuestraSizesBlock(muestraSizesStatus, incompatibleSizes.length);
      if (block !== null) {
        if (block !== MUESTRA_SIZES_PENDING) sizesState.setSizeError(selectedRow.id, block);
        return;
      }

      const isValid = sizesState.validateSelectedRows([selectedRow]);
      if (!isValid) return;

      const updatedSizes = sizesState.getItemSizes(selectedRow.id, effectiveSizes);
      // Una talla que ya estaba conserva el precio con que se cargó (por
      // `tallaId`); una nueva no trae ninguno y cuesta lo del renglón (EC-1128).
      const loadedPriceBySize = new Map(
        (item.tallas ?? []).map((talla) => [talla.tallaId, talla.loadedPrice])
      );
      const tallas = updatedSizes.map((size) => {
        const loadedPrice = loadedPriceBySize.get(size.id);
        return {
          tallaId: size.id,
          nombre: size.nombre,
          cantidad: size.cantidad,
          ...(loadedPrice != null && { loadedPrice }),
        };
      });
      // Recalcular cantidad total para mantener coherencia con el sumatorio de tallas.
      const totalCantidad = tallas.reduce((sum, t) => sum + t.cantidad, 0);

      // Reflejante «Del inventario»: máximo 50 piezas por partida (CO-06).
      const capError = reflectiveInventoryCapError(item.reflejantes, tallas, itemIndex + 1);
      if (capError) {
        sizesState.setSizeError(selectedRow.id, capError);
        return;
      }

      onSave({ ...item, tallas, cantidad: totalCantidad });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [item, itemIndex, effectiveSizes, sizesState.validateSelectedRows, sizesState.getItemSizes, sizesState.setSizeError, selectedRow, muestraSizesStatus, incompatibleSizes]
  );

  /**
   * Cierra el diálogo. El reset del estado ocurre en el siguiente remount
   * via `key` en QuoteForm.
   */
  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      onOpenChange(nextOpen);
    },
    [onOpenChange]
  );

  /** Alterna la expansión del acordeón de producto en StepSizes. */
  const handleToggleProduct = useCallback((id: number) => {
    setOpenProductId((prev) => (prev === id ? null : id));
  }, []);

  /** Props listos para pasar directamente a `<StepSizes />`. */
  const sizesStepProps = useMemo(
    () => ({
      selectedRows: selectedRow ? [selectedRow] : [],
      sizesPerProduct: selectedRow
        ? { [selectedRow.id]: effectiveSizes }
        : {} as Record<number, import('../../sizes/interfaces/size.interface').Size[]>,
      sizeQuantitiesPerProduct: sizesState.sizeQuantitiesPerProduct,
      updateSizeQuantity,
      openProductId,
      onToggleProduct: handleToggleProduct,
      sizeErrors: sizesState.sizeErrors,
      sizesStatusPerProduct:
        selectedRow && muestraSizesStatus ? { [selectedRow.id]: muestraSizesStatus } : undefined,
      emptySizesHint: item?.tipo === 'muestra' ? MUESTRA_SIZES_EMPTY_EDIT_HINT : undefined,
      incompatibleSizesPerProduct:
        selectedRow && incompatibleSizes.length > 0
          ? { [selectedRow.id]: incompatibleSizes }
          : undefined,
      onRemoveIncompatibleSize: (productId: number, sizeId: number) =>
        updateSizeQuantity(productId, sizeId, ''),
      onRetrySizes: (productId: number) => {
        clearSizeError(productId);
        retryMuestraSizes();
      },
    }),
    [
      muestraSizesStatus,
      incompatibleSizes,
      clearSizeError,
      retryMuestraSizes,
      selectedRow,
      effectiveSizes,
      sizesState.sizeQuantitiesPerProduct,
      updateSizeQuantity,
      openProductId,
      handleToggleProduct,
      sizesState.sizeErrors,
      item?.tipo,
    ]
  );

  return {
    sizesStepProps,
    /** Aviso de tallas restringidas a las de la partida (EC-1045); `null` sin él. */
    sizesNotice,
    handleSave,
    handleOpenChange,
  };
}
