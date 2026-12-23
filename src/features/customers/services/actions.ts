import { v1_api } from "@/src/api/v1.api";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import {
  Customer,
  CustomerCreate,
  CustomerCreateResponse,
  CustomerDetail,
  CustomerListItem,
  CustomerRfcVerification,
  CustomerUpdate,
  VerifyCustomerRfcParams,
} from "../interfaces/customer.interface";
import {
  CustomerAddress,
  CustomerAddressCreate,
  CustomerAddressUpdate,
} from "../interfaces/customer-address.interface";
import type { CustomerKpis } from "../interfaces/customer-kpis.interface";
import type { CustomerCsfImport } from "../interfaces/customer-csf.interface";
import type {
  CustomerSelectorItem,
  CustomerSelectorParams,
} from "../interfaces/customer-selector.interface";
import { toCatalogSelectorQuery } from "@/src/utils/catalogSelectorQuery";
import { SLOW_REQUEST_TIMEOUT_MS } from "@/src/constants/httpTimeouts";

/**
 * Indicadores de clientes (`GET /terceros/clientes/kpis/`), calculados por el
 * backend con un alcance que depende del rol. Sin params: el endpoint no
 * acepta ninguno.
 */
export const getCustomerKpis = async (): Promise<CustomerKpis> => {
  const response = await v1_api.get<CustomerKpis>("/terceros/clientes/kpis/");
  return response.data;
};

/**
 * Una PÁGINA del listado de clientes (`?limit=&offset=` → `{count, next,
 * previous, results}`, tope 500) con la búsqueda (`search`) y el orden
 * (`ordering`) de la tabla en modo servidor (`useCustomersTable`). Sin `limit`
 * el mismo endpoint responde el arreglo completo: eso es el catálogo
 * (`getCustomers`). El backend ya lista solo activos (baja lógica) y no acepta
 * filtros: un parámetro desconocido se ignora.
 */
export const getCustomersPage = async (
  params: Record<string, string | number>,
): Promise<PaginatedListResponse<CustomerListItem>> => {
  const response = await v1_api.get<PaginatedListResponse<CustomerListItem>>("/terceros/clientes/", {
    params,
  });
  return response.data;
};

/**
 * Catálogo COMPLETO de clientes (sin `limit`: arreglo plano), para selectores y
 * filtros de otros módulos (`useCustomers`). La tabla de Ventas usa
 * `getCustomersPage`.
 */
export const getCustomers = async (): Promise<CustomerListItem[]> => {
  const response = await v1_api.get<CustomerListItem[]>("/terceros/clientes/");
  return response.data;
};

/**
 * Selector de clientes con búsqueda en servidor (`GET /terceros/clientes/selector/`,
 * EC-1141): siempre paginado (`{count, next, previous, results}`, 50 por
 * omisión). Lo leen también los de Facturación, que no leen el listado.
 */
export const getCustomerSelector = async (
  params: CustomerSelectorParams,
): Promise<PaginatedListResponse<CustomerSelectorItem>> => {
  const response = await v1_api.get<PaginatedListResponse<CustomerSelectorItem>>(
    "/terceros/clientes/selector/",
    { params: toCatalogSelectorQuery(params) },
  );
  return response.data;
};

export const getCustomer = async (id: number): Promise<CustomerDetail> => {
  const response = await v1_api.get<CustomerDetail>(`/terceros/clientes/${id}/`);
  return response.data;
};

export const createCustomer = async (customer: CustomerCreate): Promise<CustomerCreateResponse> => {
  const response = await v1_api.post<CustomerCreateResponse>("/terceros/clientes/", customer);
  return response.data;
};

/**
 * Edición parcial (EC-1118): solo viajan los campos que el usuario cambió y el
 * backend conserva el resto. Un `{}` también se manda: vuelve a sincronizar el
 * cliente con Facturama.
 */
export const updateCustomer = async (id: number, changes: CustomerUpdate): Promise<Customer> => {
  const response = await v1_api.patch<Customer>(`/terceros/clientes/${id}/`, changes);
  return response.data;
}

/**
 * Lee una Constancia de Situación Fiscal (PDF) para prellenar el formulario:
 * `POST /terceros/clientes/importar-csf/`, multipart con el único campo
 * `archivo`. No guarda nada. `postForm` y no `post`: con la cabecera JSON por
 * defecto Axios serializaría el `FormData` y el archivo se perdería (mismo
 * criterio que `uploadSupplierInvoicePdf`). Es una subida: tope lento.
 */
export const importCustomerCsf = async (file: File): Promise<CustomerCsfImport> => {
  const formData = new FormData();
  formData.append("archivo", file);
  const { data } = await v1_api.postForm<CustomerCsfImport>(
    "/terceros/clientes/importar-csf/",
    formData,
    { timeout: SLOW_REQUEST_TIMEOUT_MS },
  );
  return data;
};

/**
 * Verifica un RFC con la misma regla que el guardado del cliente. `cliente`
 * solo al editar; sin él aplica la regla de la empresa del usuario (alta). Un
 * RFC inválido responde 200 con `valido: false`.
 */
export const verifyCustomerRfc = async ({
  rfc,
  cliente,
}: VerifyCustomerRfcParams): Promise<CustomerRfcVerification> => {
  const response = await v1_api.get<CustomerRfcVerification>("/terceros/clientes/verificar-rfc/", {
    params: cliente === undefined ? { rfc } : { rfc, cliente },
  });
  return response.data;
};

/**
 * Direcciones de envío ACTIVAS de UN cliente
 * (`GET /terceros/direcciones-clientes/?cliente=<pk>`), con la predeterminada
 * primero. Arreglo plano, sin paginar.
 *
 * El backend acota a la empresa del usuario ANTES de aplicar el filtro, así que
 * un cliente de otra empresa (o inexistente) responde `200 []`. Un valor que no
 * es entero responde 400: quien llama debe pasar un pk positivo (ver
 * `useCustomerAddresses`, que no habilita la consulta sin uno).
 */
export const getCustomerAddresses = async (
  clienteId: number,
  signal?: AbortSignal,
): Promise<CustomerAddress[]> => {
  const response = await v1_api.get<CustomerAddress[]>(`/terceros/direcciones-clientes/`, {
    params: { cliente: clienteId },
    signal,
  });
  return response.data;
}

export const createCustomerAddress = async (address: CustomerAddressCreate): Promise<CustomerAddressCreate> => {
  const response = await v1_api.post<CustomerAddressCreate>(`/terceros/direcciones-clientes/`, address);
  return response.data;
}

export const updateCustomerAddress = async (id: number, changes: CustomerAddressUpdate): Promise<CustomerAddress> => {
  const response = await v1_api.patch<CustomerAddress>(`/terceros/direcciones-clientes/${id}/`, changes);
  return response.data;
}