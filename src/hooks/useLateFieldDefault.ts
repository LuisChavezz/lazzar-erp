"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { decideLateFieldDefault } from "@/src/utils/lateFieldDefault";

/**
 * Preselección EDITABLE de un campo de un formulario (EC-1069), para valores
 * que llegan DESPUÉS de montar (un catálogo que carga): `useForm` no vuelve a
 * sembrar sus valores por defecto una vez que el usuario tocó algo. Es el mismo
 * patrón que la sucursal del Step 1 de la orden de compra.
 *
 * - `defaultValue`: `null` mientras no hay uno, y SIEMPRE al editar un registro
 *   existente (ahí manda lo cargado).
 * - `read`/`write`: el valor actual del campo y cómo fijarlo (p. ej.
 *   `form.setFieldValue(..., { dontUpdateMeta: true })`, para que no cuente
 *   como tocado por el usuario). `write` puede hacer más (limpiar el error del
 *   campo, sincronizar un campo derivado).
 * - Se aplica una vez por valor y solo con el campo vacío
 *   (`decideLateFieldDefault`).
 *
 * Un `form.reset` deja el campo vacío con el valor ya decidido: quien vacía el
 * formulario para capturar otro debe resetear a valores que ya lo incluyan.
 */
export function useLateFieldDefault<T>({
  defaultValue,
  empty,
  read,
  write,
}: {
  defaultValue: T | null;
  empty: T;
  read: () => T;
  write: (value: T) => void;
}) {
  const appliedForRef = useRef<T | null>(null);
  const decideAndApply = useEffectEvent((value: T | null) => {
    const { apply, appliedFor } = decideLateFieldDefault({
      defaultValue: value,
      appliedFor: appliedForRef.current,
      current: read(),
      empty,
    });
    appliedForRef.current = appliedFor;
    if (apply && value !== null) write(value);
  });
  useEffect(() => {
    decideAndApply(defaultValue);
  }, [defaultValue]);
}
