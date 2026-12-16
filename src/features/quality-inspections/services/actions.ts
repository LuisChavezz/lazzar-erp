import { v1_api } from "@/src/api/v1.api";
import type { CreateSubmission } from "@/src/hooks/usePendingCreate";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import type {
  CreateQualityInspectionResponse,
  QualityInspection,
  QualityInspectionOnboardingData,
  QualityInspectionsFiltros,
  QualityInspectionsResumen,
  RevertQualityInspectionResponse,
} from "../interfaces/quality-inspection.interface";

// Recepciones en `EN_CALIDAD` de la empresa (máx. 50) + catálogo de inspectores.
export const getQualityInspectionOnboarding =
  async (): Promise<QualityInspectionOnboardingData> => {
    const { data } = await v1_api.get<QualityInspectionOnboardingData>(
      "/compras/calidad-inspecciones/onboarding/",
    );
    return data;
  };

/**
 * Inspecciona TODA la recepción (`CreateQualityInspectionPayload`): abona a
 * existencias lo aprobado y la cierra (`CERRADA`). Responde 200, no 201.
 *
 * Viaja con `Idempotency-Key` y el cuerpo YA SERIALIZADO (ver
 * `usePendingCreate`), como la recepción: un reenvío lleva los mismos bytes y
 * responde la inspección ya registrada (`200`, su estado actual) en lugar del
 * `400` "La recepción no está en espera de calidad" (nucleo-erp#1850).
 */
export const createQualityInspection = async ({
  key,
  body,
}: CreateSubmission): Promise<CreateQualityInspectionResponse> => {
  const { data } = await v1_api.post<CreateQualityInspectionResponse>(
    "/compras/calidad-inspecciones/onboarding/",
    body,
    { headers: { "Idempotency-Key": key } },
  );
  return data;
};

// Revierte una inspección liberada por error (EC-947, solo admin de empresa o
// superusuario): saca del almacén lo que entró, la inspección queda `anulada` y
// la recepción vuelve a En calidad. Motivo obligatorio.
export const revertQualityInspection = async ({
  id,
  motivo,
}: {
  id: number;
  motivo: string;
}): Promise<RevertQualityInspectionResponse> => {
  const { data } = await v1_api.post<RevertQualityInspectionResponse>(
    `/compras/calidad-inspecciones/${id}/revertir/`,
    { motivo },
  );
  return data;
};

// Inspecciones con algo rechazado o en cuarentena aún sin devolver al proveedor
// (`?devolucion_pendiente=true`, nucleo-erp#1413): el selector de "Nueva
// devolución". Sin `limit`: trae todas.
export const getReturnableQualityInspections = async (): Promise<QualityInspection[]> => {
  const { data } = await v1_api.get<QualityInspection[] | { results: QualityInspection[] }>(
    "/compras/calidad-inspecciones/",
    { params: { devolucion_pendiente: true } },
  );
  return Array.isArray(data) ? data : data.results;
};

/**
 * Una PÁGINA del historial (`?limit=&offset=`), con sus renglones y los filtros,
 * la búsqueda y el orden ya traducidos (EC-1018).
 */
export const getQualityInspectionsPage = async (
  params: Record<string, string | number>,
): Promise<PaginatedListResponse<QualityInspection>> => {
  const { data } = await v1_api.get<PaginatedListResponse<QualityInspection>>(
    "/compras/calidad-inspecciones/",
    { params },
  );
  return data;
};

/** Opciones presentes: cada lista aplica `params` (filtros y búsqueda) menos su propio filtro. */
export const getQualityInspectionsFiltros = async (
  params: Record<string, string>,
): Promise<QualityInspectionsFiltros> => {
  const { data } = await v1_api.get<QualityInspectionsFiltros>(
    "/compras/calidad-inspecciones/filtros/",
    { params },
  );
  return data;
};

/** Total de inspecciones de la empresa, con las anuladas. Acepta filtros; aquí va sin ninguno. */
export const getQualityInspectionsResumen = async (): Promise<QualityInspectionsResumen> => {
  const { data } = await v1_api.get<QualityInspectionsResumen>(
    "/compras/calidad-inspecciones/resumen/",
  );
  return data;
};
