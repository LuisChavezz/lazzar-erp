import type {
  StockDigitalEntrada,
  StockDigitalEntradaTipo,
  StockDigitalFila,
} from "../interfaces/digital-stock.interface";

/**
 * Vista "matriz" del stock digital: el formato de la lista de existencias que
 * usan los vendedores. Un bloque por producto, un renglón por color y las tallas
 * en columnas. Solo REORDENA lo que manda el backend: cada celda es la cifra de
 * un SKU tal cual llega; lo único que el front calcula es la suma por color.
 */

/** Conceptos de cada color, en el orden en que se pintan. */
export type DigitalStockMatrixConcept =
  | "existencia"
  | "comprometido"
  | "disponible"
  | "produccion"
  | "compras"
  | "total";

/** Campo del backend de cada concepto. */
export const MATRIX_CONCEPT_FIELD = {
  existencia: "existencia_real",
  comprometido: "comprometido",
  disponible: "disponible_hoy",
  produccion: "en_produccion",
  compras: "en_compra",
  total: "disponible_digital",
} as const satisfies Record<DigitalStockMatrixConcept, keyof StockDigitalFila>;

export const MATRIX_CONCEPTS: readonly DigitalStockMatrixConcept[] = [
  "existencia",
  "comprometido",
  "disponible",
  "produccion",
  "compras",
  "total",
];

/** Talla como columna: `key` une el id y el nombre (una talla sin id es "única"). */
export interface MatrixSize {
  key: string;
  id: number | null;
  nombre: string;
}

export interface MatrixColor {
  /** `producto_id`-`color_id`: estable entre páginas y refrescos. */
  key: string;
  color: string;
  /**
   * Código del color: el prefijo común de los SKUs de sus tallas
   * (`A00007MAR` de `A00007MARM`, `A00007MARG`…). Con una sola talla, su SKU.
   */
  codigo: string;
  /** El SKU de cada talla (`MatrixSize.key`). */
  porTalla: Map<string, StockDigitalFila>;
  /** Suma por concepto de todas sus tallas. */
  totales: Record<DigitalStockMatrixConcept, number>;
  /**
   * Conceptos con alguna cifra distinta de cero. Existencia y comprometido solo
   * se pintan si hay algo comprometido (si no, la existencia es lo disponible);
   * producción y compras, solo si traen piezas.
   */
  conComprometido: boolean;
  conProduccion: boolean;
  conCompras: boolean;
  /** Todas sus cifras son cero: se pinta en un solo renglón atenuado. */
  sinMovimiento: boolean;
  /** Próxima entrada más cercana entre sus tallas (`compareProximaEntrada`), y el SKU que la trae. */
  proximaEntrada: MatrixProximaEntrada | null;
  /**
   * Una entrada por orden (OP/OC), con su pendiente por talla, en el orden de la
   * próxima entrada. `null` cuando el backend no manda `entradas` (vista sin
   * agrupar, o antes de que lo publique): entonces se pintan producción y
   * compras sumadas, con solo la próxima entrada.
   */
  ordenes: MatrixOrden[] | null;
}

export interface MatrixOrden {
  /** `tipo`-`id`: una orden sale una vez por color aunque traiga varias tallas. */
  key: string;
  tipo: StockDigitalEntrada["tipo"];
  /** Id de la OP o la OC, según `tipo`. */
  id: number;
  folio: string | null;
  fecha: string | null;
  /** Pendiente por talla (`MatrixSize.key`); una talla que la orden no trae no está. */
  porTalla: Map<string, number>;
  total: number;
}

export interface MatrixProximaEntrada {
  /** `YYYY-MM-DD`, o `null` si la orden aún no tiene fecha estimada. */
  fecha: string | null;
  /** OP/OC; `null` si el backend todavía no lo manda. */
  folio: string | null;
  tipo: StockDigitalEntradaTipo | null;
  /** El SKU que la trae: su detalle lista todas las órdenes. */
  fila: StockDigitalFila;
}

export interface MatrixProduct {
  key: string;
  productoId: number;
  nombre: string;
  categoria: string | null;
  /** Tallas que traen sus colores en esta página, en el orden del catálogo. */
  tallas: MatrixSize[];
  colores: MatrixColor[];
}

/** La próxima entrada de un SKU, o `null` si no tiene ninguna. */
export const proximaEntradaOf = (fila: StockDigitalFila): MatrixProximaEntrada | null => {
  const folio = fila.proxima_entrada_folio ?? null;
  if (!fila.proxima_entrada && !folio) return null;
  return {
    fecha: fila.proxima_entrada,
    folio,
    tipo: fila.proxima_entrada_tipo ?? null,
    fila,
  };
};

/**
 * La misma regla con que el backend elige la próxima entrada de un SKU, ahora
 * entre las tallas de un color: la de fecha más cercana; el mismo día,
 * producción antes que compras; las que no tienen fecha, al final.
 */
export const compareProximaEntrada = (
  a: { fecha: string | null; tipo: string | null },
  b: { fecha: string | null; tipo: string | null },
): number => {
  if (a.fecha !== b.fecha) {
    if (a.fecha === null) return 1;
    if (b.fecha === null) return -1;
    return a.fecha < b.fecha ? -1 : 1;
  }
  const rank = (tipo: string | null) => (tipo === "produccion" ? 0 : tipo === "compra" ? 1 : 2);
  return rank(a.tipo) - rank(b.tipo);
};

/**
 * Órdenes de un color, con la regla de `lista_de_entradas` del backend
 * (nucleo-erp#1891): como la próxima entrada, luego por folio (sin folio al
 * final, comparado por código como Python) y por id.
 */
const compareOrden = (a: MatrixOrden, b: MatrixOrden): number => {
  const byEntrada = compareProximaEntrada(a, b);
  if (byEntrada !== 0) return byEntrada;
  if (a.folio !== b.folio) {
    if (a.folio === null) return 1;
    if (b.folio === null) return -1;
    return a.folio < b.folio ? -1 : 1;
  }
  return a.id - b.id;
};

const sizeKeyOf = (fila: StockDigitalFila): string =>
  fila.talla_id !== null ? `id:${fila.talla_id}` : `nombre:${fila.talla ?? ""}`;

/** Prefijo común de varios SKUs (sin cortar a media talla si todos son iguales). */
export const commonSkuPrefix = (skus: readonly string[]): string => {
  if (skus.length === 0) return "";
  if (skus.length === 1) return skus[0];
  let prefix = skus[0];
  for (const sku of skus.slice(1)) {
    let i = 0;
    while (i < prefix.length && i < sku.length && prefix[i] === sku[i]) i += 1;
    prefix = prefix.slice(0, i);
    if (!prefix) break;
  }
  return prefix;
};

/** Suma con el mismo redondeo que el backend (hasta 4 decimales), para que no aparezcan residuos de coma flotante. */
const addQuantity = (a: number, b: number): number => Math.round((a + b) * 10_000) / 10_000;

/**
 * Agrupa la página del backend (ordenada por SKU) en productos → colores →
 * tallas, respetando el orden de llegada de productos y colores. `compareSize`
 * ordena las columnas de talla (el orden del catálogo, `compareBySizeOrder`).
 */
export function buildDigitalStockMatrix(
  rows: readonly StockDigitalFila[],
  compareSize: (a: MatrixSize, b: MatrixSize) => number,
): MatrixProduct[] {
  const products = new Map<number, { product: MatrixProduct; sizes: Map<string, MatrixSize> }>();
  const colors = new Map<string, MatrixColor>();
  // Órdenes por color; `null` en cuanto una de sus filas no trae `entradas`.
  const ordenesPorColor = new Map<string, Map<string, MatrixOrden> | null>();

  for (const fila of rows) {
    let entry = products.get(fila.producto_id);
    if (!entry) {
      entry = {
        product: {
          key: String(fila.producto_id),
          productoId: fila.producto_id,
          nombre: fila.producto_nombre,
          categoria: fila.categoria_nombre,
          tallas: [],
          colores: [],
        },
        sizes: new Map(),
      };
      products.set(fila.producto_id, entry);
    }

    const sizeKey = sizeKeyOf(fila);
    if (!entry.sizes.has(sizeKey)) {
      entry.sizes.set(sizeKey, { key: sizeKey, id: fila.talla_id, nombre: fila.talla?.trim() || "Única" });
    }

    const colorKey = `${fila.producto_id}-${fila.color_id}`;
    let color = colors.get(colorKey);
    if (!color) {
      color = {
        key: colorKey,
        color: fila.color,
        codigo: "",
        porTalla: new Map(),
        totales: { existencia: 0, comprometido: 0, disponible: 0, produccion: 0, compras: 0, total: 0 },
        conComprometido: false,
        conProduccion: false,
        conCompras: false,
        sinMovimiento: true,
        proximaEntrada: null,
        ordenes: null,
      };
      ordenesPorColor.set(colorKey, new Map());
      colors.set(colorKey, color);
      entry.product.colores.push(color);
    }

    color.porTalla.set(sizeKey, fila);
    const ordenes = ordenesPorColor.get(colorKey) ?? null;
    if (ordenes && !fila.entradas) ordenesPorColor.set(colorKey, null);
    if (ordenes && fila.entradas) {
      for (const entrada of fila.entradas) {
        const key = `${entrada.tipo}-${entrada.id}`;
        let orden = ordenes.get(key);
        if (!orden) {
          orden = {
            key,
            tipo: entrada.tipo,
            id: entrada.id,
            folio: entrada.folio,
            fecha: entrada.fecha_entrega_estimada,
            porTalla: new Map(),
            total: 0,
          };
          ordenes.set(key, orden);
        }
        orden.porTalla.set(sizeKey, addQuantity(orden.porTalla.get(sizeKey) ?? 0, entrada.pendiente));
        orden.total = addQuantity(orden.total, entrada.pendiente);
      }
    }
    for (const concept of MATRIX_CONCEPTS) {
      color.totales[concept] = addQuantity(color.totales[concept], fila[MATRIX_CONCEPT_FIELD[concept]]);
    }
    if (fila.comprometido !== 0) color.conComprometido = true;
    if (fila.en_produccion !== 0) color.conProduccion = true;
    if (fila.en_compra !== 0) color.conCompras = true;
    if (
      fila.existencia_real !== 0 ||
      fila.comprometido !== 0 ||
      fila.en_produccion !== 0 ||
      fila.en_compra !== 0
    ) {
      color.sinMovimiento = false;
    }
    const entrada = proximaEntradaOf(fila);
    if (entrada && (!color.proximaEntrada || compareProximaEntrada(entrada, color.proximaEntrada) < 0)) {
      color.proximaEntrada = entrada;
    }
  }

  for (const color of colors.values()) {
    color.codigo = commonSkuPrefix([...color.porTalla.values()].map((fila) => fila.sku));
    const ordenes = ordenesPorColor.get(color.key);
    color.ordenes = ordenes ? [...ordenes.values()].sort(compareOrden) : null;
  }

  return [...products.values()].map(({ product, sizes }) => ({
    ...product,
    tallas: [...sizes.values()].sort(compareSize),
  }));
}

/**
 * Renglón donde va la fecha y el folio de la próxima entrada: el de su tipo de
 * orden. Si el backend aún no dice el tipo, se deduce cuando el color solo
 * tiene una clase de entradas; con las dos, va en el total.
 */
export const entradaConceptOf = (color: MatrixColor): DigitalStockMatrixConcept => {
  const tipo = color.proximaEntrada?.tipo;
  if (tipo === "produccion" && color.conProduccion) return "produccion";
  if (tipo === "compra" && color.conCompras) return "compras";
  if (color.conProduccion && !color.conCompras) return "produccion";
  if (color.conCompras && !color.conProduccion) return "compras";
  return color.conProduccion || color.conCompras ? "total" : "disponible";
};
