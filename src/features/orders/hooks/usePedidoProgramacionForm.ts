"use client";

import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { useForm, useStore } from "@tanstack/react-form";
import { useQueryClient } from "@tanstack/react-query";
import { useMutationLock } from "@/src/hooks/useMutationLock";
import type { FormFieldError } from "@/src/utils/getFieldError";
import type { QuoteValidationIssue } from "@/src/features/quotes/utils/quoteValidationErrors";
import type { PedidoProgramarContexto } from "../interfaces/pedido-programacion.interface";
import {
  createPedidoProgramacionFormValues,
  createPedidoProgramacionSchema,
  sumProgramacionCantidades,
} from "../schemas/pedido-programacion.schema";
import {
  getDestinoNoAplicable,
  getDestinoNoAplicableMessage,
  getPedidoDestinosAplicables,
} from "../constants/pedidoProgramacion";
import { pedidoProgramarQueryKey } from "./usePedidoProgramarContexto";
import { programarPedidoMutationKey, useProgramarPedido } from "./useProgramarPedido";

const LIST_ERROR_KEY = "programaciones";

/** `programaciones.<i>.<campo>` → índice (grupo 1). */
const ROW_FIELD_PATH_RE = /^programaciones\.(\d+)\./;

/**
 * Estado del formulario "Programar pedido". Molde de `useCreditNoteForm`:
 * errores indexados por ruta, claves estables por renglón y `safeParse` en el
 * submit (el toast sale de la mutación).
 *
 * Recibe el contexto YA CARGADO (`GET .../programar/`): el diálogo solo monta
 * el formulario con datos de esta apertura, así que los valores iniciales se
 * calculan una vez. El techo de piezas es `total_piezas` del backend (todas
 * las tallas, muestras incluidas desde el backend #912), el mismo con el que
 * valida el PATCH.
 */
export function usePedidoProgramacionForm({
  contexto,
  onSuccess,
}: {
  contexto: PedidoProgramarContexto;
  onSuccess?: () => void;
}) {
  const pedidoId = contexto.pedido_id;
  const totalPiezas = contexto.total_piezas;
  const destinosAplicables = getPedidoDestinosAplicables(contexto.destinos_aplicables);

  const queryClient = useQueryClient();
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [initialValues] = useState(() => createPedidoProgramacionFormValues(contexto.programacion_conf));
  const rowKeyCounter = useRef(initialValues.programaciones.length);
  const [rowKeys, setRowKeys] = useState<number[]>(() =>
    initialValues.programaciones.map((_, index) => index),
  );

  const getError = (path: string): FormFieldError | undefined =>
    errors[path] ? { message: errors[path] } : undefined;

  /**
   * Limpia el error de un campo y, con él, el de la LISTA: la suma excedida
   * depende de todas las cantidades, así que cualquier edición la vuelve a
   * poner en duda.
   */
  const clearError = (path: string) => {
    setErrors((prev) => {
      const keys = ROW_FIELD_PATH_RE.test(path) ? [path, LIST_ERROR_KEY] : [path];
      if (!keys.some((key) => key in prev)) return prev;
      const next = { ...prev };
      keys.forEach((key) => delete next[key]);
      return next;
    });
  };

  /** Quitar un renglón recorre los índices: los errores por renglón dejan de apuntar bien. */
  const resetRowErrors = () => {
    setErrors((prev) => {
      const next: Record<string, string> = {};
      for (const [key, value] of Object.entries(prev)) {
        if (!key.startsWith(LIST_ERROR_KEY)) next[key] = value;
      }
      return next;
    });
  };

  /**
   * Relee el contexto para recalcular `destinos_aplicables` cuando el backend
   * rechaza la LISTA: el pedido pudo cambiar de servicios con el diálogo
   * abierto y la regla en vivo marcará el renglón afectado. No se interpreta el
   * texto del 400: cualquier error de lista relee.
   *
   * Por qué NO resetea el formulario: los valores iniciales viven en un
   * `useState` (misma referencia para siempre), así que `useForm` no ve cambiar
   * `defaultValues`; el contexto nuevo solo cambia `contexto`, del que se derivan
   * `destinosAplicables`, `totalPiezas` y la tabla de tallas. Si la relectura
   * falla, `useOpeningRead` conserva el contexto actual y el formulario sigue.
   *
   * Se invalida la consulta en vez de leer por fuera de ella: así la relectura se
   * cancela al cerrar o al guardar, y no llega tarde a la siguiente apertura con
   * la programación anterior (EC-1161).
   */
  const refreshContexto = () =>
    queryClient.invalidateQueries({ queryKey: pedidoProgramarQueryKey(pedidoId), exact: true });

  const applyServerIssues = (issues: QuoteValidationIssue[]) => {
    setErrors((prev) => {
      const next = { ...prev };
      issues.forEach((issue) => {
        if (!next[issue.path]) next[issue.path] = issue.message;
      });
      return next;
    });
    if (issues.some((issue) => issue.path === LIST_ERROR_KEY)) {
      void refreshContexto();
    }
  };

  const { mutate: programar } = useProgramarPedido(pedidoId, {
    onValidationError: applyServerIssues,
  });
  const saveLock = useMutationLock(programarPedidoMutationKey(pedidoId));

  const form = useForm({
    defaultValues: initialValues,
    onSubmit: ({ value }) => {
      const parsed = createPedidoProgramacionSchema(totalPiezas, destinosAplicables).safeParse(
        value,
      );
      if (!parsed.success) {
        const nextErrors: Record<string, string> = {};
        parsed.error.issues.forEach((issue) => {
          const key = issue.path.join(".");
          if (!nextErrors[key]) nextErrors[key] = issue.message;
        });
        setErrors(nextErrors);
        return;
      }
      // Candado síncrono: `isPending` llega un render tarde para un doble clic.
      if (!saveLock.isIdle()) return;
      setErrors({});
      // Lista COMPLETA (reemplazo total) con destino, cantidad y comentarios
      // (`null` si está vacío). La fecha y el usuario los sella el servidor. El
      // cierre va en el callback de ESTA llamada, que no corre si el formulario
      // ya se desmontó: así no cierra una apertura posterior.
      programar(
        {
          programaciones: parsed.data.programaciones.map(
            ({ destino, cantidad, comentarios }) => ({ destino, cantidad, comentarios }),
          ),
        },
        { onSuccess: () => onSuccess?.() },
      );
    },
  });

  const programaciones = useStore(form.store, (state) => state.values.programaciones);
  const sumaProgramada = sumProgramacionCantidades(programaciones);
  /**
   * Cada renglón es una parcialidad: cuenta renglones, no destinos distintos
   * (un destino puede repetirse), e incluye los vacíos o con error, que el
   * guardado ya bloquea hasta que sean válidos.
   */
  const totalParcialidades = programaciones.length;
  const excedeTotal = sumaProgramada > totalPiezas;

  /**
   * Marca EN VIVO, no solo al enviar: una entrada guardada con un destino que
   * el pedido ya no admite debe verse marcada desde que se abre el diálogo, y
   * bloquea el guardado. Misma regla que la guarda del schema.
   */
  const hayDestinosNoAplicables = programaciones.some(
    (row) => getDestinoNoAplicable(row.destino, destinosAplicables) !== null,
  );

  /** Error del destino de un renglón: el del estado (submit/servidor) o el de aplicabilidad. */
  const getDestinoError = (index: number): FormFieldError | undefined => {
    const stored = getError(`programaciones.${index}.destino`);
    if (stored) return stored;
    const noAplicable = getDestinoNoAplicable(
      programaciones[index]?.destino ?? "",
      destinosAplicables,
    );
    return noAplicable ? { message: getDestinoNoAplicableMessage(noAplicable) } : undefined;
  };

  const addRow = () => {
    form.pushFieldValue("programaciones", { destino: "", cantidad: "", comentarios: "" });
    setRowKeys((prev) => [...prev, rowKeyCounter.current++]);
    clearError(LIST_ERROR_KEY);
  };

  const removeRow = (index: number) => {
    form.removeFieldValue("programaciones", index);
    setRowKeys((prev) => prev.filter((_, i) => i !== index));
    resetRowErrors();
  };

  /**
   * Agrega parcialidades NUEVAS al final (p. ej. lo que falta de la
   * sugerencia), sin tocar las que ya están: esas pueden tener ya una orden de
   * trabajo. La decisión sigue siendo del usuario, que las edita antes de guardar.
   */
  const appendRows = (rows: { destino: string; cantidad: number }[]) => {
    for (const row of rows) {
      form.pushFieldValue("programaciones", {
        destino: row.destino,
        cantidad: String(row.cantidad),
        comentarios: "",
      });
    }
    setRowKeys((prev) => [...prev, ...rows.map(() => rowKeyCounter.current++)]);
    clearError(LIST_ERROR_KEY);
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    void form.handleSubmit();
  };

  return {
    form,
    rowKeys,
    totalPiezas,
    sumaProgramada,
    totalParcialidades,
    excedeTotal,
    destinosAplicables,
    hayDestinosNoAplicables,
    isPending: saveLock.isRunning,
    getError,
    getDestinoError,
    clearError,
    addRow,
    removeRow,
    appendRows,
    programaciones,
    handleFormSubmit,
  };
}
