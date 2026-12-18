"use client";

import { useState } from "react";
import { useIsMutating } from "@tanstack/react-query";
import { AxiosError } from "axios";
import { Button } from "@/src/components/Button";
import { DialogHeader } from "@/src/components/DialogHeader";
import { FormInput } from "@/src/components/FormInput";
import { LockIcon, WarningFilledIcon } from "@/src/components/Icons";
import { Loader } from "@/src/components/Loader";
import { MainDialog } from "@/src/components/MainDialog";
import { firstDrfMessage } from "@/src/utils/firstDrfMessage";
import { sanitizeDecimalInput } from "@/src/utils/decimal";
import { formatQuantityValue } from "@/src/utils/formatCurrency";
import { materialNameWithColor } from "@/src/utils/materialVariant";
import {
  consumoPorTallaMutationKey,
  useConsumoPorTalla,
  useUpdateConsumoPorTalla,
} from "../hooks/useConsumoPorTalla";
import type {
  ConsumoPorTalla,
  ConsumoPorTallaMaterial,
  ConsumoPorTallaTalla,
  SpecialOrderLine,
} from "../interfaces/special-order.interface";
import {
  buildConsumoPatch,
  cellError,
  cellText,
  cellValue,
  type ConsumoDraft,
  consumoMaterialKey,
  consumoMaterialTotal,
  countChanges,
  hasBom,
  isChangedCell,
  type ParsedConsumoPorTallaError,
  tallasSinMateriales,
} from "../utils/consumoPorTallaEdit";
import { tallasWithoutMaterialsMessage } from "../utils/sampleMaterialConsumption";

interface ConsumoPorTallaDialogProps {
  pedidoId: number;
  open: boolean;
  /** Línea con SKU. Sigue llegando mientras el diálogo anima su cierre. */
  line: SpecialOrderLine | null;
  /**
   * Se ofrece corregir (`canActOnSpecialOrderLines`). Sin él, la matriz es de
   * solo lectura. Es visibilidad: quién puede guardar lo decide el backend.
   */
  canEdit: boolean;
  onClose: () => void;
  onClosed: () => void;
}

/**
 * "Consumo por talla" de una línea que ya tiene SKU (nucleo-erp#1894): la
 * matriz material × talla de su BOM vigente, como la lista de Excel. Las
 * tallas que ya están en una OP (o sin SKU) se ven bloqueadas; en las demás se
 * corrige la celda y solo viajan las que cambiaron. Cada apertura arranca
 * limpia (la página le cambia la `key`).
 */
export function ConsumoPorTallaDialog({
  pedidoId,
  open,
  line,
  canEdit,
  onClose,
  onClosed,
}: ConsumoPorTallaDialogProps) {
  const isSaving =
    useIsMutating({ mutationKey: consumoPorTallaMutationKey(pedidoId, line?.id ?? null) }) > 0;

  return (
    <MainDialog
      title={
        <DialogHeader
          title="Consumo por talla"
          subtitle={line?.producto_nombre_externo || "Línea de muestra"}
          statusColor="sky"
        />
      }
      open={open && line !== null}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isSaving) onClose();
      }}
      onCloseAutoFocus={onClosed}
      maxWidth="1100px"
      showCloseButton={false}
    >
      {line && (
        <ConsumoPorTallaContent pedidoId={pedidoId} lineId={line.id} canEdit={canEdit} onClose={onClose} />
      )}
    </MainDialog>
  );
}

const loadErrorMessage = (error: unknown): string => {
  const data: unknown = error instanceof AxiosError ? error.response?.data : undefined;
  const record = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  return (
    firstDrfMessage(record.pedido_detalle_id) ??
    firstDrfMessage(record.detail) ??
    "No se pudo cargar el consumo por talla."
  );
};

function ConsumoPorTallaContent({
  pedidoId,
  lineId,
  canEdit,
  onClose,
}: {
  pedidoId: number;
  lineId: number;
  canEdit: boolean;
  onClose: () => void;
}) {
  const { data, isLoading, isInitialError, error, refetch } = useConsumoPorTalla(pedidoId, lineId);
  const [draft, setDraft] = useState<ConsumoDraft>({});
  const [serverError, setServerError] = useState<ParsedConsumoPorTallaError | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const { mutate, isPending } = useUpdateConsumoPorTalla(pedidoId, lineId, setServerError);

  if (isLoading) return <Loader title="Consumo por talla" message="Leyendo la lista de materiales de cada talla..." />;
  if (isInitialError || !data) {
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-center">
        <p role="alert" className="text-sm font-medium text-rose-700 dark:text-rose-300">
          {loadErrorMessage(error)}
        </p>
        <Button variant="secondary" onClick={() => void refetch()}>
          Reintentar
        </Button>
      </div>
    );
  }

  const editableTallas = canEdit ? data.tallas.filter((talla) => talla.editable) : [];
  const readOnly = editableTallas.length === 0;
  const changes = countChanges(data, draft);
  const formError = localError ?? serverError?.formError ?? null;

  const setCell = (material: ConsumoPorTallaMaterial, tallaId: number, value: string) => {
    const key = consumoMaterialKey(material);
    setDraft((prev) => ({ ...prev, [key]: { ...prev[key], [tallaId]: value } }));
    setLocalError(null);
  };

  /** Un tecleo vacío o igual al valor guardado deja de ser cambio. */
  const settleCell = (material: ConsumoPorTallaMaterial, talla: ConsumoPorTallaTalla) => {
    const key = consumoMaterialKey(material);
    const typed = draft[key]?.[String(talla.id)];
    if (typed === undefined) return;
    if (typed.trim() === "" || !isChangedCell(draft, material, talla)) {
      setDraft((prev) => {
        const row = { ...prev[key] };
        delete row[String(talla.id)];
        return { ...prev, [key]: row };
      });
    }
  };

  const save = () => {
    const sinMateriales = tallasWithoutMaterialsMessage(tallasSinMateriales(data, draft));
    if (sinMateriales) {
      setLocalError(sinMateriales);
      return;
    }
    const invalid = data.materia_prima_detalle.some((material) =>
      data.tallas.some((talla) => isChangedCell(draft, material, talla) && cellError(draft, material, talla.id)),
    );
    if (invalid) {
      setLocalError("Revisa las cantidades marcadas en rojo.");
      return;
    }
    const payload = buildConsumoPatch(data, draft);
    if (!payload) return;
    setLocalError(null);
    setServerError(null);
    mutate(payload, {
      onSuccess: () => {
        setDraft({});
        onClose();
      },
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <ConsumoIntro data={data} readOnly={readOnly} canEdit={canEdit} />

      {formError && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-800/60 dark:bg-rose-900/20 px-4 py-3"
        >
          <WarningFilledIcon className="w-5 h-5 shrink-0 text-rose-500 mt-0.5" aria-hidden="true" />
          <p className="text-sm font-medium text-rose-800 dark:text-rose-200">{formError}</p>
        </div>
      )}

      {data.materia_prima_detalle.length === 0 ? (
        <p className="rounded-xl border border-slate-200 dark:border-white/10 px-4 py-6 text-center text-sm text-slate-500 dark:text-slate-400">
          Esta línea no tiene materiales en su lista de materiales.
        </p>
      ) : (
        <ConsumoMatrix
          data={data}
          draft={draft}
          canEdit={canEdit}
          disabled={isPending}
          rowErrors={serverError?.rowErrors ?? {}}
          onChangeCell={setCell}
          onBlurCell={settleCell}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-white/10 pt-4">
        <p className="text-xs text-slate-600 dark:text-slate-300" aria-live="polite">
          {changes === 0
            ? readOnly
              ? ""
              : "Sin cambios."
            : changes === 1
              ? "1 cambio sin guardar."
              : `${changes} cambios sin guardar.`}
        </p>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={onClose} disabled={isPending}>
            {readOnly ? "Cerrar" : "Cancelar"}
          </Button>
          {!readOnly && (
            <Button variant="primary" onClick={save} disabled={changes === 0 || isPending}>
              {isPending ? "Guardando..." : "Guardar cambios"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Qué se puede hacer y por qué hay tallas bloqueadas. */
function ConsumoIntro({ data, readOnly, canEdit }: { data: ConsumoPorTalla; readOnly: boolean; canEdit: boolean }) {
  // Tallas bloqueadas por OP, agrupadas por folio: "2XCH, XCH (2026-OP-00042)".
  const byOp = new Map<string, string[]>();
  for (const talla of data.tallas) {
    if (talla.editable || talla.op_folios.length === 0) continue;
    const key = talla.op_folios.join(", ");
    byOp.set(key, [...(byOp.get(key) ?? []), talla.talla_nombre]);
  }
  const sinSku = data.tallas.filter((talla) => !talla.sku_produccion).map((talla) => talla.talla_nombre);

  return (
    <div className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
      <p>
        {readOnly
          ? canEdit
            ? "Solo lectura: ninguna talla se puede corregir."
            : "Solo lectura."
          : "Consumo por pieza del BOM de cada talla. Corrige las celdas que cambian: solo se guardan esas y la pre-orden se recalcula. 0 quita el material de la talla."}
      </p>
      {[...byOp].map(([folios, tallas]) => (
        <p key={folios} className="flex items-start gap-1.5">
          <LockIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            {tallas.join(", ")} {tallas.length === 1 ? "ya está" : "ya están"} en {folios}: su consumo ya no
            se puede cambiar.
          </span>
        </p>
      ))}
      {sinSku.length > 0 && <p>Sin SKU todavía: {sinSku.join(", ")}. Se capturan al generar sus SKU.</p>}
    </div>
  );
}

function ConsumoMatrix({
  data,
  draft,
  canEdit,
  disabled,
  rowErrors,
  onChangeCell,
  onBlurCell,
}: {
  data: ConsumoPorTalla;
  draft: ConsumoDraft;
  canEdit: boolean;
  disabled: boolean;
  rowErrors: Record<string, string[]>;
  onChangeCell: (material: ConsumoPorTallaMaterial, tallaId: number, value: string) => void;
  onBlurCell: (material: ConsumoPorTallaMaterial, talla: ConsumoPorTallaTalla) => void;
}) {
  const columns = data.tallas.length + 2;
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-white/10">
      <table className="w-full border-collapse text-sm">
        <thead className="bg-slate-50 dark:bg-white/[0.03] text-[11px] text-slate-600 dark:text-slate-300">
          <tr>
            <th
              scope="col"
              className="sticky left-0 z-10 bg-slate-50 dark:bg-zinc-900 px-3 py-2 text-left font-semibold uppercase tracking-wider border-r border-slate-200 dark:border-white/10 min-w-44"
            >
              Material
            </th>
            {data.tallas.map((talla) => (
              <th key={talla.id} scope="col" className="px-1.5 py-2 text-center font-normal align-bottom min-w-[4.5rem]">
                <span className="block text-xs font-bold text-slate-900 dark:text-white">{talla.talla_nombre}</span>
                <span className="block tabular-nums">{formatQuantityValue(talla.cantidad)} pz</span>
                {!talla.editable && (
                  <span
                    className="mt-0.5 inline-flex items-center gap-0.5 text-[10px] text-slate-500 dark:text-slate-400"
                    title={
                      talla.op_folios.length > 0
                        ? `Ya está en ${talla.op_folios.join(", ")}`
                        : talla.sku_produccion
                          ? "Su SKU no tiene BOM activo"
                          : "Sin SKU todavía"
                    }
                  >
                    <LockIcon className="h-3 w-3" aria-hidden="true" />
                    {talla.op_folios.length > 0 ? "En OP" : talla.sku_produccion ? "Sin BOM" : "Sin SKU"}
                  </span>
                )}
              </th>
            ))}
            <th
              scope="col"
              className="sticky right-0 z-10 bg-slate-50 dark:bg-zinc-900 px-3 py-2 text-right font-semibold uppercase tracking-wider border-l border-slate-200 dark:border-white/10"
            >
              Total
            </th>
          </tr>
        </thead>
        {data.materia_prima_detalle.map((material) => {
          const key = consumoMaterialKey(material);
          const name = materialNameWithColor(
            material.componente_nombre ?? `Material #${material.componente}`,
            material.componente_variante_color,
          );
          const unit = material.unidad_clave ?? "";
          const total = consumoMaterialTotal(data, draft, material);
          const errors = rowErrors[key] ?? [];
          return (
            <tbody key={key} className="border-t border-slate-200 dark:border-white/10">
              <tr>
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-white dark:bg-zinc-900 px-3 py-2 text-left font-normal align-top border-r border-slate-200 dark:border-white/10"
                >
                  <span className="block text-sm font-semibold text-slate-800 dark:text-white break-words">{name}</span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    {unit || "—"} ·{" "}
                    {material.desperdicio === null
                      ? "desp. varía por talla"
                      : `desp. ${formatQuantityValue(material.desperdicio)}%`}
                  </span>
                </th>
                {data.tallas.map((talla) => {
                  if (!hasBom(material, talla.id)) {
                    return (
                      <td key={talla.id} className="px-1.5 py-2 text-center text-slate-500" title="Esta talla no tiene BOM">
                        <span aria-hidden="true">—</span>
                        <span className="sr-only">sin BOM</span>
                      </td>
                    );
                  }
                  const value = cellValue(draft, material, talla.id);
                  const changed = isChangedCell(draft, material, talla);
                  const error = cellError(draft, material, talla.id);
                  if (!canEdit || !talla.editable) {
                    return (
                      <td
                        key={talla.id}
                        className={`px-1.5 py-2 text-right tabular-nums ${value === 0 ? "text-slate-500 dark:text-slate-400" : "text-slate-700 dark:text-slate-200"}`}
                        title={value === 0 ? "No lleva este material" : undefined}
                      >
                        {value === null ? "—" : formatQuantityValue(value)}
                      </td>
                    );
                  }
                  return (
                    <td
                      key={talla.id}
                      className={`px-1 py-1.5 ${changed ? "bg-amber-50 dark:bg-amber-500/10" : ""}`}
                      title={value === 0 ? "No lleva este material" : undefined}
                    >
                      <FormInput
                        variant="compact"
                        type="text"
                        inputMode="decimal"
                        aria-label={`Consumo por pieza de ${name} en talla ${talla.talla_nombre}`}
                        aria-invalid={error ? true : undefined}
                        className={`px-2 text-right tabular-nums aria-[invalid=true]:border-rose-400 dark:aria-[invalid=true]:border-rose-500 ${changed ? "font-bold" : ""}`}
                        value={cellText(draft, material, talla.id)}
                        disabled={disabled}
                        onChange={(event) => onChangeCell(material, talla.id, sanitizeDecimalInput(event.target.value, 2))}
                        onBlur={() => onBlurCell(material, talla)}
                      />
                    </td>
                  );
                })}
                <td className="sticky right-0 z-10 bg-white dark:bg-zinc-900 px-3 py-2 text-right tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap border-l border-slate-200 dark:border-white/10">
                  {total === null ? "—" : `${formatQuantityValue(total)}${unit ? ` ${unit}` : ""}`}
                </td>
              </tr>
              {errors.length > 0 && (
                <tr>
                  <td colSpan={columns} className="px-3 pb-2">
                    <ul className="space-y-0.5 text-xs font-medium text-red-600 dark:text-red-400">
                      {errors.map((message) => (
                        <li key={message}>{message}</li>
                      ))}
                    </ul>
                  </td>
                </tr>
              )}
            </tbody>
          );
        })}
      </table>
      <p className="border-t border-slate-200 dark:border-white/10 px-3 py-2 text-[11px] text-slate-500 dark:text-slate-400">
        Consumo por pieza, en la unidad de inventario del material. El total es piezas × consumo, sin desperdicio.
      </p>
    </div>
  );
}
