import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { handleDrfWriteError } from "@/src/utils/drfWriteErrors";
import { createCostCenter } from "../services/actions";
import {
  COST_CENTER_FORM_FIELDS,
  type CostCenterFormField,
} from "../schemas/cost-center.schema";
import { COST_CENTERS_KEY_ROOT } from "./useCostCenters";

/**
 * Alta de un centro de costo.
 *
 * Un 400 pinta cada mensaje bajo su campo —sobre todo el de `codigo` duplicado
 * entre los activos— y el toast lleva el del backend que no tiene campo; un
 * 403, su motivo (`handleDrfWriteError`).
 *
 * Se invalida por la RAÍZ de la llave: alcanza al listado y a los selectores de
 * centro de costo de la póliza, que cuelgan del mismo prefijo.
 */
export const useCreateCostCenter = (
  setFieldError?: (field: CostCenterFormField, message: string) => void,
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createCostCenter,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: COST_CENTERS_KEY_ROOT });
      toast.success("Centro de costo registrado correctamente");
    },
    onError: (error) => {
      toast.error(
        handleDrfWriteError(
          error,
          "Error al registrar el centro de costo",
          COST_CENTER_FORM_FIELDS,
          setFieldError,
        ),
      );
    },
  });
};
