import { useMutation, useQueryClient } from "@tanstack/react-query";
import { deleteLocation } from "../services/actions";
import toast from "react-hot-toast";
import { LOCATIONS_KEY } from "../constants/locationsTable";

/**
 * Baja de una ubicación. La tabla está en modo servidor (EC-1039): en qué
 * página cae cada fila depende de los filtros y el orden, así que no se quita
 * la fila de la caché a mano; se invalida el prefijo `["locations"]` (tabla,
 * catálogos y selectores de los formularios) y el refetch la saca.
 */
export const useDeleteLocation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteLocation,
    onError: (err) => {
      console.error(err);
      toast.error("Error al eliminar la ubicación");
    },
    onSuccess: () => {
      toast.success("Ubicación eliminada correctamente");
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: LOCATIONS_KEY });
    },
  });
};
