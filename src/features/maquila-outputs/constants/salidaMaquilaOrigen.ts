import {
  embroideryOrderDetailPath,
  productionOrderDetailPath,
  reflectiveOrderDetailPath,
} from "@/src/constants/workOrderRoutes";
import type {
  SalidaMaquilaListItem,
  SalidaMaquilaOrigen,
} from "../interfaces/salida-maquila.interface";

/**
 * Lo que cambia entre los tres documentos de los que sale una SM (EC-911): el
 * campo del filtro (`op` / `ob` / `orden_r`), su folio en la SM, su página y su
 * etiqueta. El cuerpo del alta se arma en `buildCreateSalidaMaquilaBody`.
 * Los nombres de campo son los del backend, tal cual.
 */
export const SALIDA_MAQUILA_ORIGENES = {
  OP: {
    campo: "op",
    campoFolio: "op_folio",
    nombre: "orden de producción",
    nombreCorto: "Producción",
    etiqueta: "OP · Producción",
    detailPath: productionOrderDetailPath,
  },
  OB: {
    campo: "ob",
    campoFolio: "ob_folio",
    nombre: "orden de bordado",
    nombreCorto: "Bordado",
    etiqueta: "OB · Bordado",
    detailPath: embroideryOrderDetailPath,
  },
  OR: {
    campo: "orden_r",
    campoFolio: "orden_r_folio",
    nombre: "orden de reflejante",
    nombreCorto: "Reflejante",
    etiqueta: "OR · Reflejante",
    detailPath: reflectiveOrderDetailPath,
  },
} as const satisfies Record<
  SalidaMaquilaOrigen,
  {
    campo: "op" | "ob" | "orden_r";
    campoFolio: "op_folio" | "ob_folio" | "orden_r_folio";
    nombre: string;
    /** Nombre del origen sin sigla ("Bordado"), p. ej. en la recepción de la SM. */
    nombreCorto: string;
    /** Opción del filtro de origen del listado. */
    etiqueta: string;
    detailPath: (id: number) => string;
  }
>;

export const SALIDA_MAQUILA_ORIGEN_VALUES = ["OP", "OB", "OR"] as const satisfies readonly SalidaMaquilaOrigen[];

/** ¿La SM de este origen también puede ir a un bordador? Solo la de una OB. */
export const salidaMaquilaIncludesBordadores = (origen: SalidaMaquilaOrigen | null): boolean =>
  origen !== "OP" && origen !== "OR";

/**
 * Cómo se llama a quien recibe la SM: "Maquilero" en OP y OR; en una OB puede
 * ser también un bordador. `null` = varios orígenes mezclados (el listado) u
 * origen aún desconocido.
 */
export const salidaMaquilaSupplierLabel = (origen: SalidaMaquilaOrigen | null): string =>
  salidaMaquilaIncludesBordadores(origen) ? "Maquilero o bordador" : "Maquilero";

/**
 * Origen de una SM: `origen` cuando viene; si no, el FK que esté puesto. Nunca
 * cae en OP por descarte: una SM de OR trae `op` y `ob` en `null`, y tomarla
 * por OP enlazaba a la OP con el id de la OR.
 */
export const salidaMaquilaOrigen = (salida: SalidaMaquilaListItem): SalidaMaquilaOrigen | null => {
  if (salida.origen) return salida.origen;
  if (salida.orden_r != null) return "OR";
  if (salida.ob != null) return "OB";
  if (salida.op != null) return "OP";
  return null;
};

/** Id y folio del documento de origen, o `null` si la SM no trae ninguno. */
export const salidaMaquilaOrigenRef = (
  salida: SalidaMaquilaListItem,
): { origen: SalidaMaquilaOrigen; id: number; folio: string | null } | null => {
  const origen = salidaMaquilaOrigen(salida);
  if (!origen) return null;
  const cfg = SALIDA_MAQUILA_ORIGENES[origen];
  const id = salida.origen_id ?? salida[cfg.campo];
  if (id == null) return null;
  return { origen, id, folio: salida.origen_folio ?? salida[cfg.campoFolio] ?? null };
};

/** Folio para pantalla: `folio_display` ("SM-00012 · OR-00006"); `folio` si no viene. */
export const salidaMaquilaFolio = (salida: Pick<SalidaMaquilaListItem, "folio" | "folio_display">): string =>
  salida.folio_display || salida.folio;
