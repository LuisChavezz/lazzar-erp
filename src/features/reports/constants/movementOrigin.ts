/** Nombre para el usuario del documento que originó un movimiento (`origen_tipo`). */
const ORIGEN_LABEL: Record<string, string> = {
  PEDIDO: "Pedido",
  RECEPCION: "Recepción",
  TRANSFERENCIA: "Transferencia",
  AJUSTE: "Ajuste",
  OP: "Orden de producción",
  PICKING: "Surtido",
  DEVOLUCION: "Devolución",
};

/** Etiqueta del origen; el código crudo si el front aún no lo conoce. */
export const movementOriginLabel = (origen: string | null | undefined): string | null =>
  origen ? (ORIGEN_LABEL[origen] ?? origen) : null;

/** `title` de una fila documental del reporte por periodo y de su costo. */
export const DOCUMENTARY_MOVEMENT_TITLE = "Movimiento documental: no cambia la existencia";

/**
 * ¿La fila del reporte por periodo es un movimiento documental de devolución?
 * La SALIDA de una devolución a proveedor y la ENTRADA de su cancelación llegan
 * con `cantidad_signed` y `costo_total` en 0 a propósito: lo devuelto nunca
 * entró a la existencia (nucleo-erp#1866). El backend los pone en 0 por
 * `antes == despues`, no por el origen, y la reversa de Calidad también es
 * `DEVOLUCION` pero sí mueve existencia: por eso se exigen las dos cosas.
 */
export const isDocumentaryReturnMovement = (
  origenTipo: string | null | undefined,
  cantidadSigned: number,
): boolean => origenTipo === "DEVOLUCION" && cantidadSigned === 0;

/** `title` de una transferencia en 0 (sin filtro de almacén). */
export const ZERO_TRANSFER_TITLE = "Transferencia entre almacenes: no cambia el inventario total";

/**
 * Cómo se pinta una fila del reporte por periodo con `cantidad_signed` en 0
 * que sí lleva piezas: `kind`, el color (`tone`) y el `title`; `null` si la
 * fila no es de esas y va con su signo.
 *
 * - `transfer`: transferencia sin filtro de almacén. Conserva el color que ya
 *   tenía (EC-1100 no lo toca).
 * - `documentary`: devolución documental (`isDocumentaryReturnMovement`), en
 *   slate; un color nuevo no usa azul, que la guía reserva al texto accionable.
 *   Su costo total se pinta en el mismo gris y con el mismo `title`.
 */
export interface ZeroQuantityDisplay {
  kind: "transfer" | "documentary";
  tone: string;
  title: string;
}

export const zeroQuantityDisplay = (
  row: { tipo_movimiento: string; origen_tipo?: string | null },
  cantidadSigned: number,
): ZeroQuantityDisplay | null => {
  if (row.tipo_movimiento === "TRANSFERENCIA" && cantidadSigned === 0) {
    return { kind: "transfer", tone: "text-blue-700 dark:text-blue-400", title: ZERO_TRANSFER_TITLE };
  }
  if (isDocumentaryReturnMovement(row.origen_tipo, cantidadSigned)) {
    return { kind: "documentary", tone: "text-slate-500 dark:text-slate-400", title: DOCUMENTARY_MOVEMENT_TITLE };
  }
  return null;
};
