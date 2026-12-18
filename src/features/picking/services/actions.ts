import { v1_api } from "@/src/api/v1.api";
import type { CreateSubmission } from "@/src/hooks/usePendingCreate";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import type {
  Picking,
  PickingListItem,
  PickingsFiltros,
  PickingsResumen,
  TransferPickingPayload,
} from "../interfaces/picking.interface";
import { pickingsApiParams } from "../utils/pickingsApiParams";
import { toCatalogSelectorQuery, type CatalogSelectorParams } from "@/src/utils/catalogSelectorQuery";
import type {
  PickingOnboardingCatalogData,
  PickingPedidoSelectorRow,
  PickingOnboardingDetailData,
} from "../interfaces/picking-onboarding.interface";

/**
 * Página de la lista ligera de surtidos (`GET /wms/pickings/?vista=lista`,
 * `?limit=&offset=`). Los filtros llegan validados desde `useServerTable`;
 * `periodo`/`entrega` se traducen a rangos de fecha (`pickingsApiParams`).
 */
export const getPickingsPage = async (
  params: Record<string, string | number>,
): Promise<PaginatedListResponse<PickingListItem>> => {
  const { data } = await v1_api.get<PaginatedListResponse<PickingListItem>>("/wms/pickings/", {
    params: { ...pickingsApiParams(params), vista: "lista" },
  });
  return data;
};

/** KPIs del conjunto filtrado (`GET /wms/pickings/resumen/`), con los mismos criterios que la lista. */
export const getPickingsResumen = async (
  params: Record<string, string | number>,
): Promise<PickingsResumen> => {
  const criterios = { ...params };
  delete criterios.ordering;
  const { data } = await v1_api.get<PickingsResumen>("/wms/pickings/resumen/", {
    params: pickingsApiParams(criterios),
  });
  return data;
};

/** Clientes y operadores con surtidos, para los filtros de encabezado. */
export const getPickingsFiltros = async (): Promise<PickingsFiltros> => {
  const { data } = await v1_api.get<PickingsFiltros>("/wms/pickings/filtros/");
  return data;
};

/**
 * Detalle de UN picking (`GET /wms/pickings/{id}/`).
 *
 * `retrieve` devuelve el MISMO `PickingSerializer` que el listado (verificado en
 * `wms/api/views.py`: `PickingViewSet` usa un `serializer_class` único, sin
 * `get_serializer_class`), así que el retorno es `Picking` crudo — la bandera
 * derivada `esta_vencida` (que define `PickingRow`) NO viene del backend y se
 * calcula en cliente con `mapPickingToRow`.
 *
 * La vista de listado NO usa este action: arma el diálogo con la fila ya
 * enriquecida en caché. Existe para consumidores que solo tienen el id —p. ej.
 * la hoja "Documentos" del detalle de pedido, vía
 * `usePickingDetail`. Fuera de alcance (otro almacén/tenant) responde `404`.
 */
export const getPickingDetail = async (id: number): Promise<Picking> => {
  const response = await v1_api.get<Picking>(`/wms/pickings/${id}/`);
  return response.data;
};

/**
 * Catálogos del Paso 1 de Nuevo surtido
 * (`GET /wms/pickings/onboarding/?vista=catalogos`, EC-1097): operadores y
 * almacenes, con sus banderas de recorte (EC-987), SIN la lista de pedidos (se
 * elige en `onboarding/pedidos/`). Pide `C-WMS-PICKING` (403 sin él).
 */
export const getPickingOnboardingCatalog = async (): Promise<PickingOnboardingCatalogData> => {
  const response = await v1_api.get<PickingOnboardingCatalogData>("/wms/pickings/onboarding/", {
    params: { vista: "catalogos" },
  });
  return response.data;
};

/**
 * Pedidos por surtir con búsqueda en el servidor
 * (`GET /wms/pickings/onboarding/pedidos/`, EC-1096): los mismos que ofrecía
 * el onboarding, sin su tope de 50. `q` (folio, cliente o id exacto del pedido,
 * con o sin "#", nucleo-erp#1864), `limit`/`offset` e `ids` (lo ya elegido, sin
 * `q` ni la elegibilidad). Pide `C-WMS-PICKING`.
 */
export const getPickingPedidoSelector = async (
  params: CatalogSelectorParams,
): Promise<PaginatedListResponse<PickingPedidoSelectorRow>> => {
  const response = await v1_api.get<PaginatedListResponse<PickingPedidoSelectorRow>>(
    "/wms/pickings/onboarding/pedidos/",
    { params: toCatalogSelectorQuery(params) },
  );
  return response.data;
};

/** Pedido y almacenes del Paso 2 (ids positivos; `null` = sin elegir). */
export interface PickingOnboardingDetailParams {
  pedido: number;
  almacenOrigen: number | null;
  almacenDestino: number | null;
  /** Servicio elegido: el backend acota `picking_detalle` a sus tallas (nucleo-erp#1593). */
  programacionDestino?: string | null;
}

/**
 * Lo del pedido elegido, sin los catálogos del Paso 1
 * (`?pedido=&almacen_origen=&almacen_destino=&vista=detalle`, EC-987): el
 * pendiente por talla y las existencias del almacén ORIGEN. Ese pendiente
 * cambia con el tiempo, así que el hook que consume esta acción no lo cachea
 * por mucho (ver `usePickingOnboardingDetail`).
 *
 * `almacenOrigen` acota contra QUÉ almacén calcula el backend las existencias
 * por talla (`existencia_*`/`maximo_picking_permitido`): hay que mandar el
 * mismo que viajará en el `POST` para que el techo anunciado y el validado
 * coincidan. Sin él, el backend responde su SUGERENCIA de origen en
 * `almacen_origen`: así la pide el Paso 1 para preseleccionarla.
 * `almacenDestino` se manda para que el backend devuelva su nombre en
 * `almacen_destino` (sin él respondería su propia sugerencia de destino).
 */
export const getPickingOnboardingDetail = async ({
  pedido,
  almacenOrigen,
  almacenDestino,
  programacionDestino,
}: PickingOnboardingDetailParams): Promise<PickingOnboardingDetailData> => {
  const params: Record<string, number | string> = { pedido, vista: "detalle" };
  if (almacenOrigen) params.almacen_origen = almacenOrigen;
  if (almacenDestino) params.almacen_destino = almacenDestino;
  if (programacionDestino) params.programacion_destino = programacionDestino;
  const response = await v1_api.get<PickingOnboardingDetailData>("/wms/pickings/onboarding/", {
    params,
  });
  return response.data;
};

/**
 * Crea un picking parcial (`POST /wms/pickings/`, idéntico a
 * `POST .../onboarding/`). El payload (`CreatePickingPayload`) lleva
 * `picking_detalle`: la cantidad a surtir por talla en esta entrega.
 *
 * Viaja con `Idempotency-Key` y el cuerpo YA SERIALIZADO (ver
 * `usePendingCreate`): un reenvío lleva exactamente los mismos bytes y responde
 * el surtido ya creado en su estado actual, sin otro folio ni otra TR
 * (nucleo-erp#1814). La misma clave con otro cuerpo responde `400`.
 */
export const createPicking = async ({ key, body }: CreateSubmission): Promise<Picking> => {
  const response = await v1_api.post<Picking>("/wms/pickings/", body, {
    headers: { "Idempotency-Key": key },
  });
  return response.data;
};

/**
 * Traslada un picking a otro almacén (`POST /wms/pickings/{id}/trasladar/`).
 *
 * Devuelve el `PickingSerializer` completo —la misma forma que el detalle—,
 * con el `almacen` nuevo, `almacen_destino` en `null` si el nuevo almacén era
 * el destino, la nota del traslado añadida a `observaciones` y en `null` las
 * ubicaciones de línea que eran de otro almacén. El `estado` no cambia.
 */
export const transferPicking = async (
  id: number,
  data: TransferPickingPayload,
): Promise<Picking> => {
  const response = await v1_api.post<Picking>(`/wms/pickings/${id}/trasladar/`, data);
  return response.data;
};

/** Respuesta de cancelar: el surtido y la TR de retorno (`null` si no movió nada). */
export type PickingCancelado = Picking & {
  transferencia_retorno: { id: number; folio: string } | null;
};

/**
 * Cancela un surtido (`POST /wms/pickings/{id}/cancelar/`, #1348): sus líneas
 * quedan `CANCELADA` y las piezas vuelven a estar por surtir. En la misma
 * transacción crea una TR de retorno que regresa las prendas desde donde están
 * hoy al almacén de origen (`transferencia_retorno`); si no hay TR viva o ya
 * están en el origen no mueve nada y `transferencia_retorno` es `null` (#1841).
 * Si las prendas no están completas donde están, responde `400 {"picking": …}`
 * y no cancela nada. También responde `400 {"picking": …}` con un packing vivo,
 * órdenes de trabajo vivas o un surtido ya cancelado.
 * Responde el `PickingSerializer` (la forma del detalle) con `estado: "Cancelado"`
 * más `transferencia_retorno` (`PickingCanceladoSerializer`).
 */
export const cancelPicking = async ({
  id,
  motivo,
}: {
  id: number;
  motivo: string;
}): Promise<PickingCancelado> => {
  const response = await v1_api.post<PickingCancelado>(`/wms/pickings/${id}/cancelar/`, { motivo });
  return response.data;
};
