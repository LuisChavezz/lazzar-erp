import { useQuery } from "@tanstack/react-query";
import { GoogleStatusResponse } from "../interfaces/google.interface";
import { googleStatus } from "../services/actions";

/** Llave del estado de conexión OAuth de Google. */
export const GOOGLE_STATUS_KEY = ["google", "oauth", "status"] as const;

/* Consulta el estado de conexión OAuth de Google del usuario autenticado */
export const useGoogleStatus = () =>
  useQuery<GoogleStatusResponse>({
    queryKey: GOOGLE_STATUS_KEY,
    queryFn: googleStatus,
    staleTime: 1000 * 60 * 5, // 5 minutos
  });
