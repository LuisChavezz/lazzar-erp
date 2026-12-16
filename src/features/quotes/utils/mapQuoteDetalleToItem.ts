import { resolveQuoteFormLinePricing } from "./quoteFormLinePricing";
import { getVariantSizes } from "./variantSizes";
import type {
  QuoteById,
  QuoteItem,
  QuoteOnboardingProduct,
} from "../interfaces/quote.interface";

/**
 * Proyecta un detalle guardado (`QuoteById["detalles"]`) a la partida del
 * formulario. Única fuente para la edición y para la validación previa a
 * revisión: dos copias ya divergieron una vez (una seguía tratando las muestras
 * como catálogo).
 *
 * Recibe los productos resueltos por id (`useResolvedQuoteProducts`, EC-1045)
 * para derivar las tallas disponibles por variante.
 */
export const mapQuoteDetalleToItem = (
  detalle: QuoteById["detalles"][number],
  productsById?: ReadonlyMap<number, QuoteOnboardingProduct>
): QuoteItem => {
  const primeraTalla = detalle.tallas[0];
  const llevaBordado = primeraTalla?.lleva_bordado ?? false;
  const llevaReflejante = primeraTalla?.lleva_reflejante ?? false;
  const llevaCorteManga = primeraTalla?.lleva_corte_manga ?? false;

  const cantidadTotal = detalle.tallas.reduce((sum, t) => sum + t.cantidad, 0);
  const precio = Number(detalle.precio_unitario) || 0;
  // Cada talla y el renglón recuerdan el precio con que se cargaron: la
  // edición los devuelve mientras el precio del renglón no cambie (EC-1128).
  const tallas = detalle.tallas.map((t) => {
    const loadedPrice =
      t.precio_unitario === null || t.precio_unitario === "" ? null : Number(t.precio_unitario);
    return {
      tallaId: t.talla,
      nombre: t.talla_nombre,
      cantidad: t.cantidad,
      loadedPrice: loadedPrice !== null && Number.isFinite(loadedPrice) ? loadedPrice : null,
    };
  });
  // Calcular el importe localmente en lugar de depender de subtotal_linea del API,
  // que puede venir como "0.00" y provocar que los totales sean incorrectos
  // en la carga inicial del formulario de edición. Con los precios por talla
  // cargados, como el servidor: Σ cantidad × precio de cada talla.
  const importe = Number(
    resolveQuoteFormLinePricing({
      cantidad: cantidadTotal,
      precio,
      loadedLinePrice: precio,
      tallas,
    }).amount.toFixed(2)
  );

  // `producto: null` es la señal de contrato de una partida de MUESTRA (ver
  // el comentario de `QuoteById["detalles"]`): no apunta al catálogo y su
  // nombre viaja en `producto_nombre_externo`, no en `producto_nombre`.
  const esMuestra = detalle.producto === null;

  const camposComunes = {
    unidad: "PZA",
    cantidad: cantidadTotal,
    precio,
    loadedLinePrice: precio,
    descuento: 0,
    importe,
    colorId: detalle.color ?? undefined,
    colorNombre: detalle.color_nombre ?? undefined,
    colorHex: detalle.color_codigo_hex ?? undefined,
    // Derivar las tallas disponibles desde las variantes del producto en el catálogo.
    // Si no se encuentran variantes para ese producto/color (o es muestra, sin
    // producto real), queda undefined y useEditSizesDialog usará el catálogo
    // global como fallback.
    availableSizes: (() => {
      if (esMuestra || detalle.producto == null) return undefined;
      const product = productsById?.get(detalle.producto);
      if (!product?.variantes?.length) return undefined;
      const sizesList = getVariantSizes(product.variantes, detalle.color ?? null);
      return sizesList.length > 0 ? sizesList : undefined;
    })(),
    tallas,
    bordados: llevaBordado
      ? {
          activo: true,
          observaciones: primeraTalla?.bordado_config?.notas ?? "",
          especificaciones: (primeraTalla?.bordado_config?.ubicaciones ?? []).map((u) => ({
            posicionCodigo: u.codigo,
            posicionNombre: u.descripcion_posicion?.trim() || u.codigo,
            posicionPersonalizada: u.descripcion_posicion ?? "",
            // Convertir null/cero a undefined para que Zod los omita en .optional()
            ancho: Number(u.ancho_cm) > 0 ? u.ancho_cm : undefined,
            alto: Number(u.alto_cm) > 0 ? u.alto_cm : undefined,
            colorHilo: u.color_hilo ?? undefined,
            // `pantones` y las cinco técnicas se LEEN de la respuesta. Estaban
            // fijas en `undefined`/`false`, así que abrir una cotización y
            // guardarla borraba lo capturado —y, desde que `tipos_servicio` se
            // deriva de estas banderas, borraba también el agregado—. El
            // `?? false` cubre las cotizaciones viejas, cuyo `bordado_config`
            // no trae estas claves.
            pantones: u.pantones ?? undefined,
            imagen: u.imagen ?? "",
            nuevoPonchado: u.nuevo_ponchado ?? false,
            serigrafia: u.serigrafia ?? false,
            sublimado: u.sublimado ?? false,
            dtf: u.dtf ?? false,
            revelado: u.revelado ?? false,
          })),
        }
      : { activo: false, observaciones: "", especificaciones: [] },
    reflejantes: llevaReflejante
      ? {
          activo: true,
          observaciones: "",
          especificaciones: (Array.isArray(primeraTalla?.reflejante_config)
            ? primeraTalla.reflejante_config
            : []
          ).map((r) => ({
            // Normalizar posibles null del backend a cadena vacía
            opcion: r.opcion || "",
            posicion: r.posicion || "",
            tipo: r.tipo || "",
          })),
        }
      : { activo: false, observaciones: "", especificaciones: [] },
    lleva_corte_manga: llevaCorteManga,
  };

  if (esMuestra) {
    const nombreExterno = detalle.producto_nombre_externo ?? "";
    const categoriaProducto = detalle.categoria_producto;
    return {
      tipo: "muestra",
      productoId: null,
      producto_nombre_externo: nombreExterno,
      // Se rehidrata para poder REENVIARLA: el guardado borra y recrea el
      // detalle, así que sin esto editar la cotización la dejaría en NULL.
      // Ausente, `null` o no positivo ⇒ "sin categoría" (`null`): el schema solo
      // acepta ids positivos, y un valor inválido aquí no tendría input donde
      // corregirse.
      categoria_producto:
        typeof categoriaProducto === "number" &&
        Number.isInteger(categoriaProducto) &&
        categoriaProducto > 0
          ? categoriaProducto
          : null,
      descripcion: nombreExterno,
      ...camposComunes,
    };
  }

  return {
    tipo: "catalogo",
    productoId: detalle.producto ?? 0,
    descripcion: detalle.producto_nombre ?? "",
    ...camposComunes,
  };
};
