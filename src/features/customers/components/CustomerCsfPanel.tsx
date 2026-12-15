"use client";

import { useRef, type ChangeEvent } from "react";
import { Button } from "@/src/components/Button";
import { FolioLink } from "@/src/components/FolioLink";
import { FormErrorBanner } from "@/src/components/FormErrorBanner";
import { ExclamationTriangleIcon } from "@/src/components/Icons";
import { CUSTOMER_CSF_ACCEPT } from "../constants/customerCsf";
import { customerDetailPath } from "../constants/customerRoutes";
import type { CustomerCsfNotice } from "../hooks/useCustomerCsfImport";
import { CSF_FIELD_LABELS } from "../utils/applyCustomerCsf";

interface CustomerCsfPanelProps {
  notice: CustomerCsfNotice | null;
  isReading: boolean;
  onFile: (file: File) => void;
}

const WARNING_CLS =
  "flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300";

/**
 * "Cargar constancia" del formulario del cliente (EC-1113) y el resultado de
 * la última carga: qué campos cambiaron, el aviso de RFC duplicado (alta) o el
 * rechazo. Solo presenta: la lógica vive en `useCustomerCsfImport`. Va dentro
 * del `fieldset` del formulario, así que se deshabilita mientras se guarda.
 */
export function CustomerCsfPanel({ notice, isReading, onFile }: CustomerCsfPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Se vacía para que elegir el MISMO archivo otra vez vuelva a disparar `change`.
    event.target.value = "";
    if (file) onFile(file);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-3 rounded-xl border border-dashed border-slate-300 px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-white/15">
        <div>
          <p className="text-sm font-semibold text-slate-800 dark:text-white">
            Constancia de Situación Fiscal
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Carga el PDF digital del SAT para llenar los datos fiscales. Revisa los datos antes de
            guardar.
          </p>
        </div>
        <Button
          variant="secondary"
          className="shrink-0"
          disabled={isReading}
          aria-busy={isReading}
          onClick={() => inputRef.current?.click()}
        >
          {isReading ? "Leyendo constancia..." : "Cargar constancia"}
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept={CUSTOMER_CSF_ACCEPT}
          className="hidden"
          onChange={handleChange}
          aria-hidden="true"
          tabIndex={-1}
        />
      </div>

      {notice?.kind === "error" ? <FormErrorBanner message={notice.message} /> : null}

      {notice?.kind === "rfc-mismatch" ? (
        <FormErrorBanner
          message={`La constancia "${notice.fileName}" es del RFC ${notice.csfRfc} y este cliente tiene el RFC ${notice.customerRfc || "vacío"}. No se aplicó ningún dato.`}
        />
      ) : null}

      {notice?.kind === "applied" ? (
        <>
          <p
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
          >
            {notice.changedFields.length > 0 ? (
              <>
                Datos tomados de &quot;{notice.fileName}&quot;. Campos actualizados:{" "}
                <span className="font-semibold">
                  {notice.changedFields.map((field) => CSF_FIELD_LABELS[field]).join(", ")}
                </span>
                .
              </>
            ) : (
              <>
                La constancia &quot;{notice.fileName}&quot; no cambió ningún campo: el formulario ya
                tenía esos datos.
              </>
            )}
          </p>
          {notice.duplicate ? (
            <p className={WARNING_CLS}>
              <ExclamationTriangleIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {notice.duplicate.existingCustomerId !== null ? (
                <span>
                  Ya existe un cliente con el RFC {notice.duplicate.rfc}.{" "}
                  <FolioLink
                    href={customerDetailPath(notice.duplicate.existingCustomerId)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold"
                    title="Ver detalle"
                  >
                    Ver cliente
                  </FolioLink>
                </span>
              ) : (
                <span>
                  El RFC {notice.duplicate.rfc} ya está registrado en un cliente de tu empresa.
                </span>
              )}
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
