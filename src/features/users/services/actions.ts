
import { v1_api } from "@/src/api/v1.api";
import {
  RegisterUser,
  RegisterUserResponseErrors,
  UpdateUser,
  User,
  UserCatalogItem,
  UserSelectorItem,
  UserSelectorParams,
} from "../interfaces/user.interface";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import { toCatalogSelectorQuery } from "@/src/utils/catalogSelectorQuery";

export const getUsers = async (): Promise<User[]> => {
  const response = await v1_api.get("/usuarios/");

  return response.data;
};

export const registerUser = async (values: RegisterUser): Promise<User | RegisterUserResponseErrors> => {
  const response = await v1_api.post("/usuarios/", values);

  return response.data;
};

export const updateUser = async (id: number, values: UpdateUser): Promise<User | RegisterUserResponseErrors> => {
  const response = await v1_api.put(`/usuarios/${id}/`, values);

  return response.data;
};

export const deleteUser = async (id: number): Promise<void> => {
  await v1_api.delete(`/usuarios/${id}/`);
};
/**
 * Catálogo reducido de usuarios para selectores (`GET /usuarios/catalogo/`,
 * nucleo-erp #1040): solo `id` y `nombre_completo` de los usuarios ACTIVOS de
 * la empresa activa, sin paginar. A diferencia de `/usuarios/`, lo puede leer
 * cualquier usuario autenticado (no exige permisos de gestión de usuarios).
 */
export const getUserCatalog = async (signal?: AbortSignal): Promise<UserCatalogItem[]> => {
  const { data } = await v1_api.get<UserCatalogItem[]>("/usuarios/catalogo/", { signal });
  return data;
};

/**
 * Selector de usuarios con búsqueda en servidor (`GET /usuarios/selector/`,
 * EC-1141): siempre paginado (`{count, next, previous, results}`, 50 por
 * omisión), de la empresa activa y abierto a cualquier autenticado, como
 * `catalogo/`. Con `es_vendedor: true` es el selector de vendedores.
 */
export const getUserSelector = async (
  params: UserSelectorParams,
): Promise<PaginatedListResponse<UserSelectorItem>> => {
  const { data } = await v1_api.get<PaginatedListResponse<UserSelectorItem>>("/usuarios/selector/", {
    params: toCatalogSelectorQuery(params),
  });
  return data;
};
