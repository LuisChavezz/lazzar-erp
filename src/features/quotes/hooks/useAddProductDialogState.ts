/**
 * useAddProductDialogState.ts
 * Contenedor (container hook) que orquesta los hooks de dominio para el
 * diálogo de agregar/editar productos. Composición de:
 * - `useProductSelection` (selección)
 * - `useEmbroideryState` (bordados)
 * - `useReflectiveState` (reflejantes)
 * - `useColorsState` (colores)
 * - `useSizesState` (tallas)
 *
 * Este hook expone el estado del paso actual, funciones de navegación
 * (`onStepNext`, `onStepBack`), `onSaveItem` y props específicas para cada step
 * que son consumidas por la vista presentacional.
 */
import { useCallback, useMemo, useRef, useState } from "react";
import type { Color } from "../../colors/interfaces/color.interface";
import type { Size } from "../../sizes/interfaces/size.interface";
import {
  MUESTRA_ROW_ID,
  POSITION_OPTIONS,
  createMuestraDraft,
  type AddProductDialogProps,
  type CatalogRow,
  type MuestraDraft,
  type QuoteItem,
  type Step,
} from "../types";
import { useColorsState } from "./useColorsState";
import { useEmbroideryState } from "./useEmbroideryState";
import { useProductSelection } from "./useProductSelection";
import { useReflectiveState } from "./useReflectiveState";
import { useSizesState } from "./useSizesState";
import { useMuestraCategorySizes } from "./useMuestraCategorySizes";
import { reflectiveInventoryCapError } from "../utils/reflectiveInventoryCap";
import { mergeResolvedProducts } from "../utils/resolvedQuoteProducts";
import { resolveCatalogLineSizes } from "../utils/catalogLineSizes";
import {
  getMuestraSizesBlock,
  getSettledDraftIds,
  MUESTRA_SIZES_EMPTY_ADD_HINT,
  MUESTRA_SIZES_PENDING,
  type MuestraSizesStatus,
} from "../utils/muestraCategorySizes";
import {
  admitsProcess,
  buildLocationRule,
  buildProductCategoryMap,
  EMPTY_MATRIZ,
  getCategoryRules,
  intersectRules,
  processNotAdmittedMessage,
  type RestrictionSubject,
} from "../utils/processCompatibility";

/**
 * Aplana la descripción de una muestra a UNA sola línea.
 *
 * Los saltos de línea del textarea son comodidad de captura, no información:
 * `producto_nombre_externo` se persiste como texto plano. Colapsa cualquier
 * racha de espacios en blanco —saltos, tabulaciones, espacios repetidos— a un
 * solo espacio y recorta los extremos.
 *
 * Se aplica SOLO al ensamblar el item, nunca en el `onChange` del textarea:
 * mientras escribe, el usuario debe seguir viendo sus saltos de línea.
 */
const flattenMuestraNombre = (nombre: string): string =>
  nombre.replace(/\s+/g, " ").trim();

/**
 * getDialogTitle
 * Resuelve el título del diálogo según el step y si es edición.
 */
const getDialogTitle = (step: Step, isEditing: boolean) => {
  if (step === "select") {
    return isEditing ? "Editar producto" : "Agregar productos";
  }

  if (step === "describe") {
    return "Producto de muestra";
  }

  if (step === "embroidery") {
    return "Configuración de bordado";
  }

  if (step === "reflective") {
    return "Configuración de reflejante";
  }

  if (step === "colors") {
    return "Selección de color";
  }

  return "Seleccionar tallas";
};

/**
 * useAddProductDialogState
 * Hook principal que compone los hooks de dominio y retorna una API lista
 * para pasar a la vista (`AddProductDialogView`). Controla recorrido de
 * pasos, validaciones y ensamblado final del/los items a agregar o editar.
 */
export function useAddProductDialogState({
  open,
  onOpenChange,
  onAddItem,
  onAddItems,
  onUpdateItem,
  initialItem,
  startStep,
  variant = "catalogo",
  sizes,
  resolvedProducts,
  onProductsPicked,
  companyId,
  matrizCompatibilidad = EMPTY_MATRIZ,
  firstPartidaNumber,
  monedaCodigo,
}: AddProductDialogProps) {
  const isEditing = Boolean(onUpdateItem && initialItem);
  const isMuestra = variant === "muestra";
  // El primer paso depende de la variante: catálogo empieza eligiendo producto,
  // muestra empieza describiéndolo.
  const initialStep: Step = startStep ?? (isMuestra ? "describe" : "select");
  const [step, setStep] = useState<Step>(initialStep);

  // ─── Estado del paso "describe" (solo variante muestra) ────────────────────
  //
  // Una apertura puede capturar N muestras, igual que catálogo permite elegir N
  // productos. Cada borrador lleva su propio `id` NEGATIVO, que es la clave con
  // la que se indexa en los mapas del diálogo (`sizesPerProduct`,
  // `sizeQuantitiesPerProduct`, `sizeErrors`). Negativo para no poder colisionar
  // con un `producto.id` real; y se CORTA al ensamblar el item.
  const [muestraDrafts, setMuestraDrafts] = useState<MuestraDraft[]>(() => [
    createMuestraDraft(MUESTRA_ROW_ID),
  ]);
  const nextMuestraIdRef = useRef(MUESTRA_ROW_ID - 1);
  const [describeSubmitAttempted, setDescribeSubmitAttempted] = useState(false);
  // Sube en cada intento fallido de salir del paso "describe": `StepDescribe`
  // lo usa para llevar a la vista la primera muestra inválida. Un contador y no
  // `describeSubmitAttempted`, que no cambia en un segundo clic consecutivo.
  const [describeErrorSignal, setDescribeErrorSignal] = useState(0);

  /**
   * Acordeones ABIERTOS del paso de tallas, SOLO en la variante muestra.
   *
   * `useProductSelection.openProductId` guarda un único id, así que su acordeón
   * es de una fila a la vez. Eso le sirve a catálogo —donde el usuario ya vio la
   * lista y elige qué abrir—, pero en muestra la validación exige tallas en las
   * N entradas capturadas: con una sola abierta era fácil pulsar Agregar y
   * recibir "Sin tallas" en paneles que nunca se abrieron.
   *
   * Vive aquí, en estado propio de la variante, en vez de convertir
   * `openProductId` en un Set: ese id también lo consume el paso de COLORES y el
   * acordeón de catálogo, y generalizarlo les cambiaría el comportamiento.
   */
  const [openMuestraRowIds, setOpenMuestraRowIds] = useState<Set<number>>(
    () => new Set([MUESTRA_ROW_ID])
  );

  const toggleMuestraRow = useCallback((id: number) => {
    setOpenMuestraRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const isDescribeValid =
    muestraDrafts.length > 0 &&
    muestraDrafts.every(
      (d) => d.descripcion.trim() && d.precio > 0 && d.categoria_producto > 0
    );

  const addMuestraDraft = useCallback(() => {
    setMuestraDrafts((prev) => [
      ...prev,
      createMuestraDraft(nextMuestraIdRef.current--),
    ]);
  }, []);

  const removeMuestraDraft = useCallback((id: number) => {
    setMuestraDrafts((prev) =>
      prev.length <= 1 ? prev : prev.filter((d) => d.id !== id)
    );
  }, []);

  /**
   * Muestras cuya categoría cambió y cuyas tallas aún no se ajustan a la nueva
   * (EC-647). El ajuste espera a que llegue la lista de la nueva categoría; ver
   * más abajo, junto a `getMuestraSizes`.
   */
  const [categoryChangedDraftIds, setCategoryChangedDraftIds] = useState<ReadonlySet<number>>(
    () => new Set()
  );

  const updateMuestraDraft = useCallback(
    (id: number, patch: Partial<Omit<MuestraDraft, "id">>) => {
      setMuestraDrafts((prev) =>
        prev.map((d) => (d.id === id ? { ...d, ...patch } : d))
      );
      if (patch.categoria_producto !== undefined) {
        setCategoryChangedDraftIds((prev) => new Set(prev).add(id));
      }
      setDescribeSubmitAttempted(false);
    },
    []
  );

  /**
   * Fila SINTÉTICA de la muestra.
   *
   * Los mapas del diálogo se indexan por `productoId`, y `selectedRows` sale de
   * `useProductSelection`, que solo conoce productos del catálogo. En vez de
   * tocar ese hook —lo que arriesgaría el flujo de catálogo— la variante muestra
   * inyecta aquí su propia fila con `MUESTRA_ROW_ID`. Vive solo en el diálogo.
   */
  const muestraRows = useMemo<CatalogRow[]>(
    () =>
      muestraDrafts.map((draft) => ({
        id: draft.id,
        productoId: draft.id,
        // Aplanado con el MISMO criterio que el ensamblado: el encabezado del
        // acordeón de tallas debe leerse igual que el nombre que se va a
        // guardar, no con los saltos de línea del textarea.
        nombre: flattenMuestraNombre(draft.descripcion) || "Producto de muestra",
        descripcion: flattenMuestraNombre(draft.descripcion),
        codigo: "",
        codProscai: "",
        unidad: "PZA",
        precio: draft.precio,
        isActive: true,
      })),
    [muestraDrafts]
  );

  // Estado editable por el usuario — se inicializa desde initialItem y se resetea al cerrar el diálogo
  const [hasSleevecut, setHasSleevecut] = useState(Boolean(initialItem?.lleva_corte_manga));

  // Productos resueltos del formulario, por id: el de la partida en edición.
  const resolvedProductsById = mergeResolvedProducts(resolvedProducts, []);
  const productSelection = useProductSelection({
    initialItem,
    resolvedProductsById,
    searchEnabled: open && !isMuestra,
  });
  // Lo que el diálogo conoce de cada producto: los resueltos del formulario más
  // los elegidos en el buscador, completos (EC-1045). Ya no hay catálogo.
  const { selectedProducts } = productSelection;
  const products = useMemo(
    () => [...mergeResolvedProducts(resolvedProducts, selectedProducts).values()],
    [resolvedProducts, selectedProducts]
  );

  // ─── Matriz prenda/proceso (CO-04 / CO-05) ────────────────────────────────
  //
  // Bordado, reflejante y corte de manga se configuran UNA vez para todo el
  // lote, así que se ofrece lo que admiten TODAS las categorías seleccionadas
  // (la intersección). Catálogo toma la categoría de su producto; cada muestra,
  // la suya (`0` = aún sin elegir, no restringe).
  const productCategoryById = buildProductCategoryMap(products);
  const selectionCategoryIds = isMuestra
    ? muestraDrafts.map((draft) => (draft.categoria_producto > 0 ? draft.categoria_producto : null))
    : productSelection.selectedRows.map((row) => productCategoryById.get(row.productoId) ?? null);
  const selectionRules = intersectRules(
    selectionCategoryIds.map((categoryId) => getCategoryRules(matrizCompatibilidad, categoryId))
  );
  // Singular o plural según las CATEGORÍAS distintas que restringen (sin
  // categoría no restringe), no según cuántos productos hay: dos pantalones
  // son una sola categoría.
  const restrictingCategoryCount = new Set(
    selectionCategoryIds.filter((categoryId) => categoryId !== null)
  ).size;
  const restrictionSubject: RestrictionSubject =
    restrictingCategoryCount <= 1 ? "seleccion-una" : "seleccion-varias";
  const sleevecutAllowed = admitsProcess(selectionRules.corte_manga);
  // Una casilla oculta no se arrastra: si la selección deja de admitir corte
  // de manga, se desmarca, y al volver a admitirlo reaparece sin marcar. Se
  // ajusta durante el render (patrón de React para derivar estado de props),
  // sin un efecto.
  if (!sleevecutAllowed && hasSleevecut) {
    setHasSleevecut(false);
  }
  const effectiveSleevecut = hasSleevecut && sleevecutAllowed;
  const sleevecutNotAllowedMessage = processNotAdmittedMessage("corte_manga", restrictionSubject);
  const embroideryPositionRule = buildLocationRule(
    "bordado",
    selectionRules.bordado,
    restrictionSubject
  );
  const reflectivePositionRule = buildLocationRule(
    "reflejante",
    selectionRules.reflejante,
    restrictionSubject
  );

  const sizesState = useSizesState({ initialItem });

  // ─── Tallas de cada muestra según su categoría (EC-647) ───────────────────
  //
  // El backend rechaza en una muestra las tallas que no son de su categoría. Se
  // ofrecen solo las de la categoría (o el catálogo global si la muestra aún no
  // la elige); mientras su lista carga, o si la categoría no tiene ninguna
  // (#927), ninguna.
  const muestraCategoryIds = isMuestra
    ? muestraDrafts.map((draft) => (draft.categoria_producto > 0 ? draft.categoria_producto : null))
    : [];
  const getMuestraSizes = useMuestraCategorySizes(muestraCategoryIds, sizes);
  const muestraSizesByDraft = useMemo(
    () =>
      new Map(
        isMuestra
          ? muestraDrafts.map((draft) => [draft.id, getMuestraSizes(draft.categoria_producto)])
          : []
      ),
    [isMuestra, muestraDrafts, getMuestraSizes]
  );

  // Al cambiar la categoría se quitan las tallas capturadas que ya no aplican y
  // se conservan las demás, en cuanto llega la lista de la nueva categoría. Se
  // ajusta durante el render (mismo patrón que el corte de manga, abajo) para
  // que el paso de tallas nunca pinte la combinación vieja.
  if (categoryChangedDraftIds.size > 0) {
    const settledIds = getSettledDraftIds(categoryChangedDraftIds, muestraSizesByDraft);
    if (settledIds.length > 0) {
      for (const id of settledIds) {
        const muestraSizes = muestraSizesByDraft.get(id);
        if (muestraSizes) sizesState.pruneProductSizes(id, muestraSizes.sizes);
      }
      setCategoryChangedDraftIds((prev) => {
        const next = new Set(prev);
        settledIds.forEach((id) => next.delete(id));
        return next;
      });
    }
  }

  const embroideryState = useEmbroideryState(initialItem, embroideryPositionRule);
  const reflectiveState = useReflectiveState(initialItem, reflectivePositionRule);
  const colorsState = useColorsState(initialItem);

  /**
   * Filas efectivas del diálogo. En catálogo son las seleccionadas por el
   * usuario; en muestra, la única fila sintética. Todo lo que abajo consumía
   * `productSelection.selectedRows` pasa por aquí, para que ambas variantes
   * compartan `sizesPerProduct`, tallas y cantidades sin ramificar en cada uso.
   */
  const effectiveSelectedRows = useMemo<CatalogRow[]>(
    () => (isMuestra ? muestraRows : productSelection.selectedRows),
    [isMuestra, muestraRows, productSelection.selectedRows]
  );

  // Mapa de productId → colores únicos, derivado de las variantes del producto
  const productColorsById = useMemo<Record<number, Color[]>>(() => {
    const map: Record<number, Color[]> = {};
    for (const product of products) {
      if (!product.id) continue;
      const seen = new Set<number>();
      const colors: Color[] = [];
      for (const variant of product.variantes ?? []) {
        if (!seen.has(variant.color.id)) {
          seen.add(variant.color.id);
          colors.push(variant.color);
        }
      }
      map[product.id] = colors;
    }
    return map;
  }, [products]);

  // Mapa de productId → colorId → tallas disponibles para esa combinación de variante
  const productSizesByProductAndColor = useMemo<Record<number, Record<number, Size[]>>>(() => {
    const map: Record<number, Record<number, Size[]>> = {};
    for (const product of products) {
      if (!product.id) continue;
      const byColor: Record<number, Size[]> = {};
      for (const variant of product.variantes ?? []) {
        const colorId = variant.color.id;
        if (!byColor[colorId]) byColor[colorId] = [];
        const alreadyAdded = byColor[colorId].some((s) => s.id === variant.talla.id);
        if (!alreadyAdded) byColor[colorId].push(variant.talla);
      }
      map[product.id] = byColor;
    }
    return map;
  }, [products]);

  // Tallas disponibles por producto según el color seleccionado actualmente
  const sizesPerProduct = useMemo<Record<number, Size[]>>(() => {
    const map: Record<number, Size[]> = {};
    for (const row of effectiveSelectedRows) {
      // Una muestra no tiene variantes: sus tallas son las de su categoría.
      const muestraSizes = isMuestra ? muestraSizesByDraft.get(row.id) : undefined;
      if (muestraSizes) {
        map[row.id] = muestraSizes.sizes;
        continue;
      }
      const selectedColorId = colorsState.selectedColorPerProduct[row.id];
      const byColor = productSizesByProductAndColor[row.id];
      if (!byColor) {
        // Producto no cargado → catálogo global de tallas, como siempre.
        map[row.id] = sizes;
        continue;
      }
      if (Object.keys(byColor).length === 0) {
        // Producto cargado SIN variantes activas (EC-1045): solo las tallas que
        // ya lleva la partida en edición, nunca el catálogo global.
        const lineItem = initialItem?.productoId === row.id ? initialItem : null;
        map[row.id] = resolveCatalogLineSizes(
          { colorId: lineItem?.colorId, tallas: lineItem?.tallas },
          { variantes: [] },
          sizes
        ).sizes;
        continue;
      }
      if (selectedColorId != null) {
        map[row.id] = byColor[selectedColorId] ?? [];
      } else {
        // Sin color seleccionado → todas las tallas únicas de todas las variantes
        const seen = new Set<number>();
        const all: Size[] = [];
        for (const sizesArr of Object.values(byColor)) {
          for (const s of sizesArr) {
            if (!seen.has(s.id)) {
              seen.add(s.id);
              all.push(s);
            }
          }
        }
        map[row.id] = all.length > 0 ? all : sizes;
      }
    }
    return map;
  }, [effectiveSelectedRows, colorsState.selectedColorPerProduct, productSizesByProductAndColor, sizes, isMuestra, muestraSizesByDraft, initialItem]);

  // Filas de muestra sin tallas que capturar (su lista aún no está lista, o su
  // categoría no tiene ninguna), para `StepSizes` y para frenar el guardado.
  // Aquí no se buscan tallas fuera de categoría: en el alta solo aparecen al
  // cambiar de categoría, y la poda de arriba las quita en cuanto llega una
  // lista con tallas. Con una categoría sin tallas (`empty`) no se poda
  // (`getSettledDraftIds`): lo capturado se conserva oculto, la fila queda
  // frenada, y se poda contra la lista de la categoría que se elija después.
  // Las guardadas se marcan en "Editar tallas".
  const muestraSizesStatus = useMemo(() => {
    const statusByDraft: Record<number, MuestraSizesStatus> = {};
    for (const [draftId, muestraSizes] of muestraSizesByDraft) {
      if (muestraSizes.status) statusByDraft[draftId] = muestraSizes.status;
    }
    return statusByDraft;
  }, [muestraSizesByDraft]);

  const orderedSteps = useMemo<Step[]>(() => {
    // Muestra arranca describiendo y NO pasa por colores (no tiene). Los pasos
    // de servicios se agregan igual que en catálogo, con la misma condición.
    const steps: Step[] = [isMuestra ? "describe" : "select"];
    if (embroideryState.hasEmbroidery) {
      steps.push("embroidery");
    }
    if (reflectiveState.hasReflective) {
      steps.push("reflective");
    }
    if (!isMuestra) {
      steps.push("colors");
    }
    steps.push("sizes");
    return steps;
  }, [embroideryState.hasEmbroidery, isMuestra, reflectiveState.hasReflective]);

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    if (!nextOpen) {
      setStep(initialStep);
      // Resetea al valor del item en edición, o false en modo creación
      setHasSleevecut(Boolean(initialItem?.lleva_corte_manga));
      setMuestraDrafts([createMuestraDraft(MUESTRA_ROW_ID)]);
      setDescribeErrorSignal(0);
      setCategoryChangedDraftIds(new Set());
      nextMuestraIdRef.current = MUESTRA_ROW_ID - 1;
      setOpenMuestraRowIds(new Set([MUESTRA_ROW_ID]));
      setDescribeSubmitAttempted(false);
      productSelection.reset(initialItem);
      sizesState.reset(initialItem);
      embroideryState.reset(initialItem);
      reflectiveState.reset(initialItem);
      colorsState.reset(initialItem);
    }

    onOpenChange(nextOpen);
  }, [
    embroideryState,
    initialItem,
    onOpenChange,
    productSelection,
    reflectiveState,
    colorsState,
    sizesState,
    initialStep,
  ]);

  const handleStepNext = useCallback(() => {
    if (step === "select" && productSelection.selectedRowIds.size === 0) {
      return;
    }

    // Equivalente del guard de "select" para la variante muestra: sin
    // descripción ni precio no se avanza.
    if (step === "describe" && !isDescribeValid) {
      setDescribeSubmitAttempted(true);
      setDescribeErrorSignal((current) => current + 1);
      return;
    }

    if (step === "embroidery" && !embroideryState.validateEmbroidery()) {
      return;
    }

    if (step === "reflective" && reflectiveState.validation.hasError) {
      reflectiveState.setSubmitAttempted(true);
      return;
    }

    if (!isMuestra && step === "colors" && !colorsState.validateColors(productSelection.selectedRows, productColorsById)) {
      return;
    }

    const currentIndex = orderedSteps.indexOf(step);
    const nextStep = orderedSteps[currentIndex + 1];
    if (!nextStep) {
      return;
    }

    if (nextStep === "colors" || nextStep === "sizes") {
      // En muestra no hay filas seleccionadas en `useProductSelection`: se abren
      // los acordeones de TODAS las filas sintéticas, porque todas piden tallas.
      // Se recalcula en cada entrada al paso para recoger las muestras que el
      // usuario haya agregado o quitado después de pasar por aquí.
      if (isMuestra) {
        setOpenMuestraRowIds(new Set(muestraDrafts.map((draft) => draft.id)));
      } else {
        productSelection.openFirstSelectedProduct();
      }
    }

    setStep(nextStep);
  }, [
    embroideryState,
    isDescribeValid,
    isMuestra,
    muestraDrafts,
    orderedSteps,
    productSelection,
    productColorsById,
    reflectiveState,
    colorsState,
    step,
  ]);

  const handleStepBack = useCallback(() => {
    const currentIndex = orderedSteps.indexOf(step);
    const previousStep = orderedSteps[currentIndex - 1];
    if (previousStep) {
      setStep(previousStep);
    }
  }, [orderedSteps, step]);

  // Al cambiar el color de un producto, reinicia sus tallas para evitar cantidades incoherentes
  const handleSelectColor = useCallback(
    (productId: number, colorId: number) => {
      colorsState.selectColor(productId, colorId);
      sizesState.clearProductSizes(productId);
    },
    [colorsState, sizesState],
  );

  const handleSaveItem = useCallback(() => {
    // Muestra cuya lista de tallas no está lista: no se agrega
    // (`getMuestraSizesBlock`).
    let isAnyMuestraBlocked = false;
    for (const [draftId, status] of Object.entries(muestraSizesStatus)) {
      const block = getMuestraSizesBlock(status, 0);
      if (block === null) continue;
      isAnyMuestraBlocked = true;
      if (block !== MUESTRA_SIZES_PENDING) sizesState.setSizeError(Number(draftId), block);
    }
    if (isAnyMuestraBlocked) {
      return;
    }

    const hasValidSizes = sizesState.validateSelectedRows(effectiveSelectedRows, sizesPerProduct);
    if (!hasValidSizes) {
      return;
    }

    const isEmbroideryValid = embroideryState.hasEmbroidery
      ? embroideryState.validateEmbroidery()
      : true;
    if (!isEmbroideryValid) {
      return;
    }

    if (reflectiveState.hasReflective && reflectiveState.validation.hasError) {
      reflectiveState.setSubmitAttempted(true);
      setStep("reflective");
      return;
    }

    const bordados =
      embroideryState.hasEmbroidery && isEmbroideryValid
        ? embroideryState.buildPayload()
        : undefined;

    const reflejantes = reflectiveState.buildPayload();

    // Reflejante «Del inventario»: máximo 50 piezas por partida (CO-06). Se
    // marca en el acordeón de cada fila que se pasa y no se agrega nada. Se
    // revisan las mismas filas que se guardan abajo: al editar (catálogo) solo
    // la primera; la fila k (0-based) será la partida `firstPartidaNumber + k`.
    const rowsToSave =
      !isMuestra && isEditing && onUpdateItem && initialItem
        ? productSelection.selectedRows.slice(0, 1)
        : effectiveSelectedRows;
    let anyOverCap = false;
    rowsToSave.forEach((row, index) => {
      const capError = reflectiveInventoryCapError(
        reflejantes,
        sizesState.getItemSizes(row.id, sizesPerProduct[row.id] ?? sizes),
        firstPartidaNumber + index
      );
      if (capError) {
        anyOverCap = true;
        sizesState.setSizeError(row.id, capError);
      }
    });
    if (anyOverCap) {
      return;
    }

    if (isMuestra) {
      const itemsToAdd: QuoteItem[] = muestraDrafts.map((draft) => {
        const itemSizes = sizesState.getItemSizes(
          draft.id,
          sizesPerProduct[draft.id] ?? sizes
        );
        // `producto_nombre_externo` es la fuente de verdad del nombre; la
        // `descripcion` que pinta la tabla se deriva del mismo texto. Ambos van
        // aplanados: lo que se guarda es una sola línea.
        const nombre = flattenMuestraNombre(draft.descripcion);
        return {
          tipo: "muestra" as const,
          // El id sintético (`draft.id`, negativo) se CORTA aquí: se usó solo
          // para indexar los mapas del diálogo y no viaja al item ni al payload.
          productoId: null,
          producto_nombre_externo: nombre,
          // Siempre > 0 aquí: `isDescribeValid` no deja salir del paso sin ella.
          categoria_producto: draft.categoria_producto,
          descripcion: nombre,
          unidad: "PZA",
          cantidad: itemSizes.reduce((sum, size) => sum + size.cantidad, 0),
          precio: draft.precio,
          descuento: 0,
          importe: 0,
          availableSizes: sizesPerProduct[draft.id] ?? sizes,
          lleva_corte_manga: effectiveSleevecut,
          tallas: itemSizes.map((size) => ({
            tallaId: size.id,
            nombre: size.nombre,
            cantidad: size.cantidad,
          })),
          bordados,
          reflejantes,
        };
      });

      if (onAddItems) {
        onAddItems(itemsToAdd);
      } else if (onAddItem) {
        for (const item of itemsToAdd) {
          onAddItem(item);
        }
      }

      handleOpenChange(false);
      return;
    }

    if (isEditing && onUpdateItem && initialItem) {
      const row = productSelection.selectedRows[0];
      if (!row) {
        return;
      }

      const itemSizes = sizesState.getItemSizes(row.id, sizesPerProduct[row.id] ?? sizes);
      const resolvedColorIdEdit =
        colorsState.selectedColorPerProduct[row.id] ?? initialItem.colorId ?? undefined;
      const resolvedColorEdit = resolvedColorIdEdit
        ? (productColorsById[row.id] ?? []).find((c) => c.id === resolvedColorIdEdit)
        : undefined;
      const item: QuoteItem = {
        tipo: "catalogo",
        productoId: initialItem.productoId ?? row.productoId,
        descripcion: initialItem.descripcion ?? row.nombre,
        unidad: initialItem.unidad ?? row.unidad,
        cantidad: itemSizes.reduce((sum, size) => sum + size.cantidad, 0),
        precio: initialItem.precio ?? row.precio,
        descuento: initialItem.descuento ?? 0,
        importe: 0,
        colorId: resolvedColorIdEdit,
        colorNombre: resolvedColorEdit?.nombre ?? initialItem.colorNombre,
        colorHex: resolvedColorEdit?.codigo_hex ?? initialItem.colorHex,
        availableSizes: sizesPerProduct[row.id] ?? sizes,
        lleva_corte_manga: effectiveSleevecut,
        tallas: itemSizes.map((size) => ({
          tallaId: size.id,
          nombre: size.nombre,
          cantidad: size.cantidad,
        })),
        bordados,
        reflejantes,
      };

      onProductsPicked?.(productSelection.selectedProducts);
      onUpdateItem(item);
      handleOpenChange(false);
      return;
    }

    const itemsToAdd: QuoteItem[] = productSelection.selectedRows.map((row) => {
      const itemSizes = sizesState.getItemSizes(row.id, sizesPerProduct[row.id] ?? sizes);
      const resolvedColorId = colorsState.selectedColorPerProduct[row.id] ?? undefined;
      const resolvedColor = resolvedColorId
        ? (productColorsById[row.id] ?? []).find((c) => c.id === resolvedColorId)
        : undefined;
      return {
        tipo: "catalogo" as const,
        productoId: row.productoId,
        descripcion: row.nombre,
        unidad: row.unidad,
        cantidad: itemSizes.reduce((sum, size) => sum + size.cantidad, 0),
        precio: row.precio,
        descuento: 0,
        importe: 0,
        colorId: resolvedColorId,
        colorNombre: resolvedColor?.nombre,
        colorHex: resolvedColor?.codigo_hex,
        availableSizes: sizesPerProduct[row.id] ?? sizes,
        lleva_corte_manga: effectiveSleevecut,
        tallas: itemSizes.map((size) => ({
          tallaId: size.id,
          nombre: size.nombre,
          cantidad: size.cantidad,
        })),
        bordados,
        reflejantes,
      };
    });

    // Los productos de las partidas nuevas entran a los productos resueltos del
    // formulario ANTES que las partidas: su categoría, color y códigos se leen
    // de ahí (EC-1045).
    onProductsPicked?.(productSelection.selectedProducts);
    if (onAddItems) {
      onAddItems(itemsToAdd);
    } else if (onAddItem) {
      for (const item of itemsToAdd) {
        onAddItem(item);
      }
    }

    handleOpenChange(false);
  }, [
    colorsState,
    embroideryState,
    handleOpenChange,
    effectiveSleevecut,
    initialItem,
    isEditing,
    effectiveSelectedRows,
    firstPartidaNumber,
    isMuestra,
    muestraDrafts,
    muestraSizesStatus,
    onAddItem,
    onAddItems,
    onUpdateItem,
    onProductsPicked,
    productColorsById,
    productSelection.selectedRows,
    productSelection.selectedProducts,
    reflectiveState,
    sizes,
    sizesPerProduct,
    sizesState,
  ]);

  // Muestra NO apaga el botón: un "Continuar" deshabilitado no dice qué falta
  // ni en cuál de las N muestras. Se deja pulsable y `handleStepNext` es quien
  // frena, revelando los errores. Catálogo conserva su regla de siempre.
  const canProceed = isMuestra || productSelection.selectedRowIds.size > 0;
  const isFirstStep = step === orderedSteps[0];
  const isLastStep = step === "sizes";
  const reflectiveHasBlockingError =
    step === "reflective" &&
    reflectiveState.submitAttempted &&
    reflectiveState.validation.hasError;

  const reflectiveErrorTargetId = reflectiveHasBlockingError
    ? reflectiveState.validation.firstErrorConfigId
    : null;

  return {
    open,
    isEditing,
    isMuestra,
    title: getDialogTitle(step, isEditing),
    step,
    orderedSteps,
    canProceed,
    isFirstStep,
    isLastStep,
    reflectiveHasBlockingError,
    onOpenChange: handleOpenChange,
    onStepNext: handleStepNext,
    onStepBack: handleStepBack,
    onSaveItem: handleSaveItem,
    describeStepProps: {
      drafts: muestraDrafts,
      onAddDraft: addMuestraDraft,
      onRemoveDraft: removeMuestraDraft,
      onUpdateDraft: updateMuestraDraft,
      showErrors: describeSubmitAttempted,
      scrollToErrorSignal: describeErrorSignal,
      companyId,
      hasEmbroidery: embroideryState.hasEmbroidery,
      onToggleEmbroidery: (next: boolean) => embroideryState.setHasEmbroidery(next),
      hasReflective: reflectiveState.hasReflective,
      onToggleReflective: (next: boolean) => reflectiveState.setHasReflective(next),
      hasSleevecut,
      onToggleSleevecut: setHasSleevecut,
      sleevecutAllowed,
      sleevecutNotAllowedMessage,
      monedaCodigo,
    },
    selectStepProps: {
      search: productSelection.search,
      onSearchChange: (value: string) => productSelection.setSearch(value),
      pinnedRows: productSelection.pinnedRows,
      resultRows: productSelection.resultRows,
      searchTerm: productSelection.searchTerm,
      isSearching: productSelection.isSearching,
      hasLoadedSearch: productSelection.hasLoadedSearch,
      isSearchError: productSelection.isSearchError,
      searchRejection: productSelection.searchRejection,
      isSearchTruncated: productSelection.isSearchTruncated,
      onRetrySearch: productSelection.retrySearch,
      selectedRowIds: productSelection.selectedRowIds,
      onToggleRow: productSelection.toggleRow,
      hasEmbroidery: embroideryState.hasEmbroidery,
      onToggleEmbroidery: (next: boolean) => embroideryState.setHasEmbroidery(next),
      hasReflective: reflectiveState.hasReflective,
      onToggleReflective: (next: boolean) => reflectiveState.setHasReflective(next),
      hasSleevecut,
      onToggleSleevecut: setHasSleevecut,
      sleevecutAllowed,
      sleevecutNotAllowedMessage,
      onClearSelection: productSelection.clearSelection,
      monedaCodigo,
    },
    embroideryStepProps: {
      embroideryObservaciones: embroideryState.embroideryObservaciones,
      onObservacionesChange: (value: string) =>
        embroideryState.setEmbroideryObservaciones(value),
      embroiderySpecs: embroideryState.embroiderySpecs,
      onAddSpec: embroideryState.addEmbroiderySpec,
      onRemoveSpec: embroideryState.removeEmbroiderySpec,
      onUpdateSpec: embroideryState.updateEmbroiderySpec,
      onToggleSpecBoolean: embroideryState.toggleEmbroiderySpecBoolean,
      embroideryError: embroideryState.embroideryError,
      specErrors: embroideryState.specErrors,
      positionOptions: POSITION_OPTIONS,
      positionMap: embroideryState.positionMap,
      positionRule: embroideryPositionRule,
    },
    reflectiveStepProps: {
      configs: reflectiveState.configs,
      onAddConfig: reflectiveState.addConfig,
      onRemoveConfig: reflectiveState.removeConfig,
      onUpdateConfig: reflectiveState.updateConfig,
      errorsByConfig: reflectiveState.validation.errorsByConfig,
      showValidationErrors: reflectiveState.submitAttempted,
      generalError: reflectiveHasBlockingError
        ? "Corrige las configuraciones de reflejante para continuar."
        : null,
      scrollToConfigId: reflectiveErrorTargetId,
      observaciones: reflectiveState.observaciones,
      onObservacionesChange: (value: string) => reflectiveState.setObservaciones(value),
      positionRule: reflectivePositionRule,
    },
    sizesStepProps: {
      selectedRows: effectiveSelectedRows,
      sizesPerProduct,
      sizeQuantitiesPerProduct: sizesState.sizeQuantitiesPerProduct,
      updateSizeQuantity: sizesState.updateSizeQuantity,
      openProductId: productSelection.openProductId,
      // Solo la variante muestra usa el acordeón multi-abierto; catálogo pasa
      // `undefined` y conserva el de una sola fila.
      openProductIds: isMuestra ? openMuestraRowIds : undefined,
      onToggleProduct: isMuestra ? toggleMuestraRow : productSelection.toggleProduct,
      sizeErrors: sizesState.sizeErrors,
      monedaCodigo,
      sizesStatusPerProduct: isMuestra ? muestraSizesStatus : undefined,
      emptySizesHint: isMuestra ? MUESTRA_SIZES_EMPTY_ADD_HINT : undefined,
      onRetrySizes: isMuestra
        ? (productId: number) => {
            sizesState.clearSizeError(productId);
            muestraSizesByDraft.get(productId)?.retry();
          }
        : undefined,
    },
    colorsStepProps: {
      selectedRows: productSelection.selectedRows,
      productColorsById,
      selectedColorPerProduct: colorsState.selectedColorPerProduct,
      onSelectColor: handleSelectColor,
      openProductId: productSelection.openProductId,
      onToggleProduct: productSelection.toggleProduct,
      colorErrors: colorsState.colorErrors,
    },
  };
}
