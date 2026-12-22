/**
 * Un lote mixto creó varias OC (EC-1163). No dice "en borrador": el reenvío de
 * un alta las trae en su estado actual y alguna pudo cancelarse o avanzar.
 */
export const severalOrdersCreatedTitle = (count: number) => `Se registraron ${count} órdenes de compra.`;
