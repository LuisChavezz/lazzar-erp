"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { useBom } from "@/src/features/bom/hooks/useBom";
import { MaterialColorField } from "@/src/features/bom/components/MaterialColorField";
import { OpenOpsNotice } from "@/src/features/bom/components/OpenOpsNotice";
import { useDeleteBomDetalle } from "@/src/features/bom/hooks/useDeleteBomDetalle";
import { useMaterialColors } from "@/src/features/bom/hooks/useMaterialColors";
import { usePatchBomMateriaPrima } from "@/src/features/bom/hooks/usePatchBomMateriaPrima";
import { getBom } from "@/src/features/bom/services/actions";
import { bomFieldErrors } from "@/src/features/bom/utils/bomFieldErrors";
import {
  DUPLICATE_COLOR_MESSAGE,
  duplicateColorIndexes,
} from "@/src/features/bom/utils/materialColorRows";
import { hasOpenOps, readOpenOps, type BomOpenOps } from "@/src/features/bom/utils/openOps";
import type { BomDetalle } from "@/src/features/bom/interfaces/bom.interface";
import { useUnitsOfMeasure } from "@/src/features/units-of-measure/hooks/useUnitsOfMeasure";
import type { UnitOfMeasure } from "@/src/features/units-of-measure/interfaces/unit-of-measure.interface";
import { materialNameWithColor } from "@/src/utils/materialVariant";
import { Button } from "@/src/components/Button";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { DeleteIcon } from "@/src/components/Icons";
import { ErrorState } from "../../../components/ErrorState";

/** Borrador editable de un renglón (solo los campos modificables en línea). */
type DraftRow = {
  /** Decimal como string, igual que `BomDetalle.cantidad`. */
  cantidad: string;
  unidad: number;
  obligatorio: boolean;
  /** Color del material (`null` = sin color). */
  componente_variante: number | null;
};

/** Cambios del usuario por renglón, superpuestos sobre los datos vivos. */
type DraftMap = Record<number, Partial<DraftRow>>;

/** El color del renglón con el cambio del usuario; `null` es un valor, no "sin cambio". */
const draftColor = (item: BomDetalle, draft: DraftMap): number | null => {
  const changed = draft[item.bom_detalle_id]?.componente_variante;
  return changed === undefined ? item.componente_variante : changed;
};

const isColorChanged = (item: BomDetalle, draft: DraftMap): boolean =>
  draftColor(item, draft) !== item.componente_variante;

/** ¿La llave de `bomFieldErrors` es de este renglón, o de uno de sus campos? */
const isRowError = (path: string, index: number): boolean =>
  `${path}.`.startsWith(`materia_prima_detalle.${index}.`);

/** Guardado que espera la confirmación, con las OP que lo motivaron. */
type PendingSave = { bomId: number; rows: BomDetalle[]; openOps: BomOpenOps };

/** Píldora booleana con el mismo estilo que el badge "Estado" de las variantes */
const BoolBadge = ({
  value,
  trueLabel,
  falseLabel,
}: {
  value: boolean;
  trueLabel: string;
  falseLabel: string;
}) => {
  const styles = value
    ? "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400"
    : "bg-slate-100 text-slate-600 dark:bg-slate-500/20 dark:text-slate-400";
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${styles}`}
    >
      {value ? trueLabel : falseLabel}
    </span>
  );
};

interface DetalleTableProps {
  detalles: BomDetalle[];
  onDelete: (id: number) => void;
  isPending: boolean;
  /** Cuando es `true`, las celdas editables se reemplazan por inputs en línea. */
  isEditing: boolean;
  units: UnitOfMeasure[];
  draft: DraftMap;
  setDraft: React.Dispatch<React.SetStateAction<DraftMap>>;
  /** Errores por renglón, con las llaves de `bomFieldErrors`. */
  errors: Record<string, string>;
  /** El usuario cambió algo de este renglón: sus errores ya no aplican. */
  onRowChanged: (index: number) => void;
}

/**
 * Tabla con los renglones de materia prima de la lista de materiales.
 *
 * En modo edición (`isEditing`) reemplaza las celdas de cantidad, unidad y
 * obligatorio por inputs en línea ligados al borrador (`draft`). Se usan
 * inputs nativos compactos (y no `FormSelect`/`FormToggle`) porque esas
 * primitivas son de ancho completo y están pensadas para formularios, no para
 * celdas densas de tabla. El color va en un renglón propio debajo, con el mismo
 * campo de los asistentes (`MaterialColorField`): sus avisos no caben en una celda.
 */
const DetalleTable = ({
  detalles,
  onDelete,
  isPending,
  isEditing,
  units,
  draft,
  setDraft,
  errors,
  onRowChanged,
}: DetalleTableProps) => {
  // En solo lectura no hace falta el catálogo de colores: sin ids no se pide.
  const { colorsOf, colorLabel, refetch: refetchColors } = useMaterialColors(
    isEditing ? detalles.map((item) => item.componente) : [],
  );
  const colorRows = detalles.map((item) => ({
    componente: item.componente,
    componente_variante: draftColor(item, draft),
  }));

  if (detalles.length === 0) {
    return (
      <p className="text-sm text-slate-400 dark:text-slate-500 italic px-1 py-8 text-center">
        Esta variante no tiene materiales registrados.
      </p>
    );
  }

  return (
    <div
      className={`${isEditing ? "max-h-112" : "max-h-80"} overflow-y-auto rounded-xl border border-slate-100 dark:border-white/10`}
    >
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-slate-50 dark:bg-zinc-800/90 backdrop-blur">
          <tr className="text-left text-xs text-slate-500 dark:text-slate-400">
            <th className="px-3 py-2 font-medium">Componente</th>
            <th className="px-3 py-2 font-medium text-right">Cantidad</th>
            <th className="px-3 py-2 font-medium">Unidad</th>
            <th className="px-3 py-2 font-medium text-center">Obligatorio</th>
            <th className="px-3 py-2 font-medium text-center">Activo</th>
            {!isEditing && (
              <th className="px-3 py-2 font-medium text-center">Acciones</th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-white/5">
          {detalles.map((item, index) => {
            const row = draft[item.bom_detalle_id];
            const cantidad = row?.cantidad ?? item.cantidad;
            const unidad = row?.unidad ?? item.unidad;
            const obligatorio = row?.obligatorio ?? item.obligatorio;

            // Aplica un cambio parcial al borrador del renglón conservando los
            // valores actuales (defensivo por si el borrador aún no se sembró).
            const patchDraft = (patch: Partial<DraftRow>) => {
              setDraft((prev) => ({
                ...prev,
                [item.bom_detalle_id]: {
                  ...prev[item.bom_detalle_id],
                  ...patch,
                },
              }));
              onRowChanged(index);
            };

            const materialName = item.componente_nombre ?? "—";
            const color = isColorChanged(item, draft)
              ? colorLabel(item.componente, draftColor(item, draft))
              : item.componente_variante_color;
            const rowPath = `materia_prima_detalle.${index}`;
            const colorError = errors[`${rowPath}.componente_variante`];
            const rowErrors = Object.entries(errors).filter(
              ([path]) => isRowError(path, index) && path !== `${rowPath}.componente_variante`,
            );

            return (
              <Fragment key={item.bom_detalle_id}>
                <tr
                  className={`hover:bg-slate-50 dark:hover:bg-white/5 transition-colors ${
                    // Su color va en la fila de abajo: sin línea entre las dos.
                    isEditing ? "border-b-0!" : ""
                  }`}
                >
                  <td className="px-3 py-2 text-slate-700 dark:text-slate-200">
                    {materialNameWithColor(materialName, color)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                    {isEditing ? (
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={cantidad}
                        onChange={(e) => patchDraft({ cantidad: e.target.value })}
                        className="w-20 text-right tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-black/20 px-2 py-1 text-sm text-slate-700 dark:text-slate-200 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                      />
                    ) : (
                      item.cantidad
                    )}
                  </td>
                  <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                    {isEditing ? (
                      <select
                        value={unidad}
                        onChange={(e) =>
                          patchDraft({ unidad: Number(e.target.value) })
                        }
                        className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-black/20 px-2 py-1 text-sm text-slate-700 dark:text-slate-200 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                      >
                        {units.map((u) => (
                          <option
                            key={u.id}
                            value={u.id}
                            className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white"
                          >
                            {u.clave} — {u.nombre}
                          </option>
                        ))}
                      </select>
                    ) : (
                      item.unidad_clave ?? "—"
                    )}
                  </td>
                  <td className="px-3 py-2 text-center">
                    {isEditing ? (
                      <input
                        type="checkbox"
                        checked={obligatorio}
                        onChange={(e) =>
                          patchDraft({ obligatorio: e.target.checked })
                        }
                        className="h-4 w-4 cursor-pointer accent-sky-600"
                      />
                    ) : (
                      <BoolBadge
                        value={item.obligatorio}
                        trueLabel="Sí"
                        falseLabel="No"
                      />
                    )}
                  </td>
                  <td className="px-3 py-2 text-center">
                    <BoolBadge
                      value={item.activo}
                      trueLabel="Activo"
                      falseLabel="Inactivo"
                    />
                  </td>
                  {!isEditing && (
                    <td className="px-3 py-2 text-center">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => onDelete(item.bom_detalle_id)}
                        disabled={isPending}
                      >
                        <DeleteIcon className="w-4 h-4" />
                      </Button>
                    </td>
                  )}
                </tr>
                {isEditing && (
                  <tr>
                    <td colSpan={5} className="px-3 pb-3 space-y-1.5">
                      {rowErrors.map(([path, message]) => (
                        <p key={path} className="text-xs text-red-600 font-medium">
                          {message}
                        </p>
                      ))}
                      <MaterialColorField
                        name={`${rowPath}.componente_variante`}
                        materialName={materialName}
                        rows={colorRows}
                        index={index}
                        colors={colorsOf(item.componente)}
                        currentColor={
                          item.componente_variante === null
                            ? undefined
                            : {
                                id: item.componente_variante,
                                label:
                                  item.componente_variante_color ??
                                  item.componente_variante_sku ??
                                  "Color actual",
                              }
                        }
                        warnColorMix={detalles.some(
                          (other) =>
                            other.componente === item.componente && isColorChanged(other, draft),
                        )}
                        error={colorError ? { message: colorError } : undefined}
                        onChange={(componente_variante) => patchDraft({ componente_variante })}
                        onRetryColors={() => void refetchColors()}
                      />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

interface BomListProps {
  /** Identificador de la variante de producto cuya lista de materiales se consulta. */
  productoVarianteId: number;
  /**
   * Modo de presentación. `view` (por defecto) es solo lectura; `edit` habilita
   * la edición en línea de los renglones y muestra los controles Guardar/Cancelar.
   * El modo lo decide quien abre el diálogo, no este componente.
   */
  mode?: "view" | "edit";
  /**
   * ¿Sigue abierto el diálogo contenedor? Su contenido queda montado durante la
   * animación de salida: solo esto dice que el usuario ya lo cerró.
   */
  open?: boolean;
  /** Cierra el diálogo contenedor (tras guardar o cancelar en modo edición). */
  onClose?: () => void;
}

/**
 * Vista de la lista de materiales (BOM) de una variante de producto. Pensada
 * para usarse como contenido de `MainDialog`.
 *
 * En modo `view` es de solo lectura (con botón de eliminar por renglón). En
 * modo `edit` permite modificar cantidad, unidad, obligatorio y color de cada
 * renglón y persiste los cambios con un `PATCH` que reemplaza todo el detalle.
 *
 * Si cambió algún color y la BOM tiene OP abiertas, pide confirmar: el detalle de
 * esas OP lee la BOM vigente, y mostraría el color nuevo junto a lo consumido con
 * el anterior.
 */
export default function BomList({
  productoVarianteId,
  mode = "view",
  open = true,
  onClose,
}: BomListProps) {
  const isEditing = mode === "edit";
  const queryKey = ["bom", productoVarianteId];
  const { bom, isLoading, isInitialError, error } = useBom(productoVarianteId);
  const { mutate: deleteMutate, isPending } = useDeleteBomDetalle(queryKey);
  const { units, isLoading: isLoadingUnits } = useUnitsOfMeasure();
  const { mutate: patchMutate, isPending: isSaving } =
    usePatchBomMateriaPrima();

  // Cambios del usuario superpuestos sobre los datos vivos. No se siembra: cada
  // celda lee `draft[id]?.campo ?? item.campo`, así que basta un overlay parcial
  // (y se evita sincronizar props→estado con un efecto).
  const [draft, setDraft] = useState<DraftMap>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isCheckingOps, setIsCheckingOps] = useState(false);
  const [pendingSave, setPendingSave] = useState<PendingSave | null>(null);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);

  // Cerrar el diálogo (o desmontarlo) cancela el guardado que aún revisa las OP.
  // Uno por intento, no una bandera compartida: reabrir no revive el anterior.
  const checkRef = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!open) return;
    return () => checkRef.current?.abort();
  }, [open]);

  // El endpoint devuelve un arreglo de BOM; se aplanan sus renglones de detalle.
  const detalles = bom.flatMap((b) => b.materia_prima_detalle);

  // En modo edición también se espera al catálogo de unidades: el <select> de
  // unidad se queda sin opciones (y muestra la unidad en blanco) si renderiza
  // antes de que carguen las unidades.
  if (isLoading || (isEditing && isLoadingUnits)) {
    return (
      <div className="flex items-center justify-center py-16">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-sky-600" />
        <span className="ml-3 text-sm text-slate-500">
          Cargando lista de materiales...
        </span>
      </div>
    );
  }

  if (isInitialError) {
    return (
      <ErrorState
        title="Error al cargar la lista de materiales"
        message={(error as Error)?.message}
      />
    );
  }

  const save = (bomId: number, materia_prima_detalle: BomDetalle[]) =>
    patchMutate(
      { bom_id: bomId, materia_prima_detalle },
      {
        onSuccess: () => onClose?.(),
        // El toast lo emite la mutación; aquí, el error en su renglón.
        onError: (saveError) => setErrors(bomFieldErrors(saveError)),
      },
    );

  // Guarda el estado completo deseado del detalle (el PATCH reemplaza todo el
  // arreglo): cada renglón viaja entero (`...item`), también su
  // `componente_variante`, cambiado o no; sin él, el material perdería su color. Se opera sobre la BOM primaria de la variante (1 BOM por variante).
  const handleSave = async () => {
    const targetBom = bom[0];
    if (!targetBom) return;

    const materia_prima_detalle: BomDetalle[] =
      targetBom.materia_prima_detalle.map((item) => ({
        ...item,
        cantidad: draft[item.bom_detalle_id]?.cantidad ?? item.cantidad,
        unidad: draft[item.bom_detalle_id]?.unidad ?? item.unidad,
        obligatorio:
          draft[item.bom_detalle_id]?.obligatorio ?? item.obligatorio,
        componente_variante: draftColor(item, draft),
      }));

    // El PATCH reemplaza todo el arreglo: una sola cantidad vacía o no positiva
    // (p. ej. al limpiar el input) abortaría el guardado completo. Se valida en
    // cliente antes de enviar (mismo criterio que el alta: cantidad > 0).
    const cantidadInvalida = materia_prima_detalle.some(
      (d) => !(Number(d.cantidad) > 0)
    );
    if (cantidadInvalida) {
      toast.error("Cada material debe tener una cantidad mayor a 0");
      return;
    }

    setErrors({});
    if (!targetBom.materia_prima_detalle.some((item) => isColorChanged(item, draft))) {
      save(targetBom.bom_id, materia_prima_detalle);
      return;
    }

    const duplicates = duplicateColorIndexes(materia_prima_detalle);
    if (duplicates.length > 0) {
      setErrors(
        Object.fromEntries(
          duplicates.map((index) => [
            `materia_prima_detalle.${index}.componente_variante`,
            DUPLICATE_COLOR_MESSAGE,
          ]),
        ),
      );
      return;
    }

    // Se leen AHORA, sin pasar por la caché: la consulta de la BOM puede tener
    // minutos, y releerla movería los renglones que se están editando.
    const check = new AbortController();
    checkRef.current = check;
    setIsCheckingOps(true);
    const openOps = await getBom(productoVarianteId).then(
      (boms) => readOpenOps(boms, targetBom.bom_id),
      () => null,
    );
    if (check.signal.aborted) return;
    setIsCheckingOps(false);
    if (openOps && !hasOpenOps(openOps)) {
      save(targetBom.bom_id, materia_prima_detalle);
      return;
    }
    setPendingSave({ bomId: targetBom.bom_id, rows: materia_prima_detalle, openOps });
    setIsConfirmOpen(true);
  };

  return (
    <div className="space-y-4">
      {isEditing && (
        <div className="flex justify-end gap-2">
          <Button
            variant="primary"
            rounded="full"
            onClick={() => void handleSave()}
            disabled={isSaving || isCheckingOps || bom.length === 0}
          >
            {isSaving || isCheckingOps ? "Guardando..." : "Guardar"}
          </Button>
        </div>
      )}
      {/* Lo que se confirma es lo que había al pulsar Guardar: sin cambios a medias. */}
      <fieldset disabled={isCheckingOps} className="contents">
        <DetalleTable
          detalles={detalles}
          onDelete={deleteMutate}
          isPending={isPending}
          isEditing={isEditing}
          units={units}
          draft={draft}
          setDraft={setDraft}
          errors={errors}
          onRowChanged={(index) =>
            setErrors((current) =>
              Object.fromEntries(
                Object.entries(current).filter(([path]) => !isRowError(path, index)),
              ),
            )
          }
        />
      </fieldset>
      <ConfirmDialog
        open={isConfirmOpen}
        onOpenChange={setIsConfirmOpen}
        title="Cambiar el color del material"
        description={pendingSave && <OpenOpsNotice openOps={pendingSave.openOps} />}
        confirmText="Guardar de todos modos"
        confirmColor="amber"
        onConfirm={() => {
          if (pendingSave) save(pendingSave.bomId, pendingSave.rows);
        }}
      />
    </div>
  );
}
