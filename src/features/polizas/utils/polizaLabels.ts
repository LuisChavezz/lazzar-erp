import type { Poliza } from "../interfaces/poliza.interface";
import { polizaTieneImportes } from "../schemas/poliza.schema";

/** Etiqueta legible de una póliza: su folio si lo tiene, si no el `#id`. */
export const getPolizaLabel = (poliza: Pick<Poliza, "id" | "folio">): string =>
  poliza.folio || `#${poliza.id}`;

/** Quién la creó; vacío si la póliza no tiene usuario. */
export const getResponsableLabel = (
  poliza: Pick<Poliza, "usuario_creacion" | "usuario_creacion_nombre">,
): string =>
  poliza.usuario_creacion_nombre ||
  (poliza.usuario_creacion === null ? "" : `Usuario #${poliza.usuario_creacion}`);

// ── Cuadre ───────────────────────────────────────────────────────────────────

export type PolizaCuadre = "Cuadra" | "No cuadra" | "Sin importes";

/**
 * Estado del cuadre. Lo calcula el BACKEND (`cuadre_correcto`, la misma regla
 * que aplica al contabilizar: cargos iguales a abonos, al centavo); aquí no se
 * suman las líneas. La excepción es una póliza con los dos totales en cero:
 * llega con `cuadre_correcto: true` (0 == 0) y no hay nada que cuadre.
 */
export const getPolizaCuadre = ({
  total_cargos,
  total_abonos,
  cuadre_correcto,
}: Pick<Poliza, "total_cargos" | "total_abonos" | "cuadre_correcto">): PolizaCuadre => {
  if (!polizaTieneImportes(total_cargos, total_abonos)) return "Sin importes";
  return cuadre_correcto ? "Cuadra" : "No cuadra";
};

// ── Origen ───────────────────────────────────────────────────────────────────

/**
 * Los `origen_tipo` que genera el backend, con su nombre y cómo se dice que les
 * falta el valor: un pago y un movimiento bancario no tienen folio, sino
 * referencia (`poliza_origen_service`).
 */
const ORIGEN_TIPOS: Record<string, { label: string; missing: string }> = {
  Factura: { label: "Factura", missing: "sin folio" },
  FacturaProveedor: { label: "Factura de proveedor", missing: "sin folio" },
  NotaCredito: { label: "Nota de crédito", missing: "sin folio" },
  Cobro: { label: "Cobro", missing: "sin folio" },
  Pago: { label: "Pago", missing: "sin referencia" },
  MovimientoBancario: { label: "Movimiento bancario", missing: "sin referencia" },
};

const origenTipo = (tipo: string) =>
  Object.hasOwn(ORIGEN_TIPOS, tipo) ? ORIGEN_TIPOS[tipo] : { label: tipo, missing: "sin folio" };

/** Lo que hace falta para describir el origen de una póliza. */
export type PolizaOrigenSource = Pick<
  Poliza,
  "origen_tipo" | "origen_id" | "origen_folio" | "poliza_reversa_de"
>;

export interface PolizaOrigen {
  /** Nombre del tipo de documento; vacío sin origen. */
  tipo: string;
  /** El folio o la referencia o, si falta, qué es ("Cobro sin folio", "Sin origen"). Nunca el id. */
  label: string;
  /** Con el tipo delante ("Cobro COB-00012"), para el `title`, el detalle y la búsqueda. */
  fullLabel: string;
  /** La factura que se puede abrir; `null` si no lo es. */
  facturaId: number | null;
}

/**
 * Documento que originó la póliza. Sin él nunca se dice "manual": hay pólizas
 * automáticas anteriores al campo, que también llegan sin origen.
 *
 * Solo la factura tiene página propia. Sin `origen_folio` no se enlaza: puede ser
 * de otra empresa o ya no existir.
 */
export const getPolizaOrigen = ({
  origen_tipo,
  origen_id,
  origen_folio,
  poliza_reversa_de,
}: PolizaOrigenSource): PolizaOrigen => {
  if (!origen_tipo) {
    const label = poliza_reversa_de === null ? "Sin origen" : "Contrapóliza";
    return { tipo: "", label, fullLabel: label, facturaId: null };
  }
  const { label: tipo, missing } = origenTipo(origen_tipo);
  const folio = origen_folio?.trim();
  if (!folio) {
    const label = `${tipo} ${missing}`;
    return { tipo, label, fullLabel: label, facturaId: null };
  }
  return {
    tipo,
    label: folio,
    fullLabel: `${tipo} ${folio}`,
    facturaId: origen_tipo === "Factura" ? origen_id : null,
  };
};
