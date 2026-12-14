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
