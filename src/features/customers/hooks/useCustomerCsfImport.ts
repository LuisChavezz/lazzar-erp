"use client";

import { useState } from "react";
import { validateCustomerCsfFile } from "../constants/customerCsf";
import type { CustomerFormValues } from "../schemas/customer.schema";
import {
  applyCustomerCsf,
  type CsfAppliedField,
  type CsfApplyMode,
  type CsfRegimenOutcome,
} from "../utils/applyCustomerCsf";
import { customerCsfErrorMessage, useImportCustomerCsf } from "./useImportCustomerCsf";

/** Lo que el formulario muestra después de cargar una constancia. */
export type CustomerCsfNotice =
  | {
      kind: "applied";
      fileName: string;
      changedFields: CsfAppliedField[];
      /** Solo en el alta: el RFC de la constancia ya existe. */
      duplicate: { rfc: string; existingCustomerId: number | null } | null;
    }
  | { kind: "rfc-mismatch"; fileName: string; csfRfc: string; customerRfc: string }
  | { kind: "error"; message: string };

interface UseCustomerCsfImportParams {
  mode: CsfApplyMode;
  /** RFC guardado del cliente en edición. */
  customerRfc?: string;
  catalogRegimenIds: ReadonlySet<number>;
  /** Valores del formulario AL LLEGAR la respuesta (no al elegir el archivo). */
  getValues: () => CustomerFormValues;
  /** Escribe en el formulario los campos que cambiaron. */
  applyValues: (values: CustomerFormValues, changedFields: CsfAppliedField[]) => void;
}

/**
 * Carga de la Constancia de Situación Fiscal en el formulario del cliente
 * (EC-1113): valida el tamaño, la manda a `importar-csf/`, aplica las reglas de
 * `applyCustomerCsf` y guarda el aviso y la sugerencia de régimen que la vista
 * pinta. Un rechazo deja el formulario como estaba, para capturar a mano.
 */
export function useCustomerCsfImport({
  mode,
  customerRfc,
  catalogRegimenIds,
  getValues,
  applyValues,
}: UseCustomerCsfImportParams) {
  const { mutateAsync, isPending } = useImportCustomerCsf();
  const [notice, setNotice] = useState<CustomerCsfNotice | null>(null);
  const [regimen, setRegimen] = useState<CsfRegimenOutcome | null>(null);

  const clear = () => {
    setNotice(null);
    setRegimen(null);
  };

  const importFile = async (file: File) => {
    if (isPending) return;
    clear();
    const tooBig = validateCustomerCsfFile(file);
    if (tooBig) {
      setNotice({ kind: "error", message: tooBig });
      return;
    }

    let response;
    try {
      response = await mutateAsync(file);
    } catch (error) {
      setNotice({ kind: "error", message: customerCsfErrorMessage(error) });
      return;
    }

    const result = applyCustomerCsf({
      mode,
      current: getValues(),
      datos: response.datos,
      customerRfc,
      catalogRegimenIds,
    });
    if (result.kind === "rfc-mismatch") {
      setNotice({ kind: "rfc-mismatch", fileName: file.name, csfRfc: result.csfRfc, customerRfc: result.customerRfc });
      return;
    }

    applyValues(result.values, result.changedFields);
    setRegimen(result.regimen);
    const isDuplicate =
      mode === "create" && (response.cliente_existente_id !== null || response.rfc_ya_registrado);
    setNotice({
      kind: "applied",
      fileName: file.name,
      changedFields: result.changedFields,
      duplicate: isDuplicate
        ? { rfc: result.values.rfc, existingCustomerId: response.cliente_existente_id }
        : null,
    });
  };

  return { importFile, isReading: isPending, notice, regimen, clear };
}
