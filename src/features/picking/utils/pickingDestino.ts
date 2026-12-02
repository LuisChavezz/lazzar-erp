import {
  PEDIDO_PROGRAMACION_DESTINO_LABELS,
  isPedidoProgramacionDestino,
} from "@/src/features/orders/constants/pedidoProgramacion";
import type {
  PickingOnboardingAlmacen,
  PickingOnboardingPedido,
  PickingOnboardingProgramacion,
} from "../interfaces/picking-onboarding.interface";

/**
 * Etiqueta del destino de una programación. Un código que el frontend no
 * conoce (el backend lo guarda en un `JSONField`) se muestra tal cual.
 */
export const getProgramacionDestinoLabel = (destino: string): string =>
  isPedidoProgramacionDestino(destino) ? PEDIDO_PROGRAMACION_DESTINO_LABELS[destino] : destino;

/**
 * Almacén destino a preseleccionar a partir de las programaciones del pedido:
 * solo cuando TODAS las que traen sugerencia apuntan al MISMO almacén (las
 * `null` no cuentan) y ese almacén es una de las opciones del selector. Con dos
 * sugerencias distintas (p. ej. APARTADOS y BORDADOS) la elección es del
 * usuario, y un sugerido fuera de las opciones no se puede enviar.
 */
export const getAlmacenSugeridoPreseleccionable = (
  programaciones: readonly PickingOnboardingProgramacion[],
  opciones: readonly Pick<PickingOnboardingAlmacen, "id">[],
): number | null => {
  const ids = new Set(
    programaciones.flatMap((programacion) =>
      programacion.almacen_sugerido ? [programacion.almacen_sugerido.id] : [],
    ),
  );
  if (ids.size !== 1) return null;
  const [id] = ids;
  return opciones.some((opcion) => opcion.id === id) ? id : null;
};

/**
 * Almacenes que el `POST` aceptaría para ESTE pedido. Las listas del onboarding
 * (`almacenes_origen` / `almacenes_destino`) ya vienen filtradas por
 * `permite_salida` / `permite_entrada` y solo traen almacenes `ACTIVO`, pero el
 * alta valida dos cosas más que esas listas no garantizan, y ofrecer opciones
 * que fallan seguro solo cambia un error evitable por un 400:
 *
 *  - el almacén debe ser de la SUCURSAL DEL PEDIDO (las listas vienen acotadas
 *    a las sucursales del USUARIO, que pueden ser varias), y
 *  - origen y destino deben ser DISTINTOS (`excluirId`: el otro almacén ya
 *    elegido; `0` = ninguno).
 *
 * El almacén SIN sucursal (`sucursal: null`, posible porque el campo es
 * nullable en el catálogo) pasa el filtro a propósito: el backend lo acepta
 * para cualquier pedido —solo compara cuando hay sucursal
 * (`if almacen.sucursal_id and ... != pedido.sucursal_id`)—, así que
 * descartarlo escondería una opción válida. Llega sobre todo a usuarios
 * superusuario o admin de empresa, para los que el backend no acota el
 * catálogo por sucursal.
 *
 * Sin pedido elegido no se puede aplicar el filtro de sucursal, así que se
 * devuelven todos menos `excluirId`.
 */
const getAlmacenOptions = <T extends PickingOnboardingAlmacen>(
  almacenes: readonly T[],
  pedido: Pick<PickingOnboardingPedido, "sucursal"> | null,
  excluirId: number,
): T[] => {
  const sinExcluido = almacenes.filter((a) => a.id !== excluirId);
  if (!pedido) return sinExcluido;
  return sinExcluido.filter((a) => a.sucursal === null || a.sucursal === pedido.sucursal);
};

/** Destinos que el alta aceptaría para el pedido (ver `getAlmacenOptions`). */
export const getDestinoOptions = <T extends PickingOnboardingAlmacen>(
  almacenesDestino: readonly T[],
  pedido: Pick<PickingOnboardingPedido, "sucursal"> | null,
  origenId = 0,
): T[] => getAlmacenOptions(almacenesDestino, pedido, origenId);

/** Orígenes que el alta aceptaría para el pedido (ver `getAlmacenOptions`). */
export const getOrigenOptions = <T extends PickingOnboardingAlmacen>(
  almacenesOrigen: readonly T[],
  pedido: Pick<PickingOnboardingPedido, "sucursal"> | null,
  destinoId = 0,
): T[] => getAlmacenOptions(almacenesOrigen, pedido, destinoId);
