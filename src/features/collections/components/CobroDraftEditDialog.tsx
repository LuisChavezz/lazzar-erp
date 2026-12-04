"use client";

import { useRef, useState } from "react";
import type { RefObject } from "react";
import type { CuentaPorCobrar } from "@/src/features/accounts-receivable/interfaces/accounts-receivable.interface";
import { MainDialog } from "@/src/components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { ReceiptIcon } from "@/src/components/Icons";
import { DIALOG_WIDTH_SECTIONED_FORM } from "@/src/constants/dialogWidths";
import { Loader } from "@/src/components/Loader";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { useCuentasPorCobrar } from "@/src/features/accounts-receivable/hooks/useCuentasPorCobrar";
import { COBRO_DIALOG_TOAST_ID, cobroDetailOptions } from "../hooks/cobroDetailOptions";
import { buildCxcIndex, cobroLabel, toCobroRow, type CobroRow } from "../utils/collection.utils";
import {
  COBRO_DRAFT_NOT_DRAFT_MESSAGE,
  cobroBankAccountLabel,
  cobroToFormValues,
} from "../utils/cobroDraft";
import { cobroDraftSucursalLock } from "../utils/cobroWizard";
import { CreateCobroForm } from "./CreateCobroForm";

interface CobroDraftEditDialogProps {
  /** El borrador a editar, o `null` cerrado. */
  cobro: CobroRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Edición de un cobro en `Borrador`: el mismo formulario del alta, sembrado con
 * el borrador ("Guardar borrador" o "Aplicar cobro", ambos por PATCH con el
 * cobro completo).
 *
 * La copia tomada al ABRIR (`useDialogSession`) solo lo nombra: el título
 * sobrevive así a la animación de cierre. Lo que se edita es una lectura FRESCA
 * del borrador (`DraftLoader`): guardar reemplaza TODAS sus líneas, y con las de
 * una fila vieja se perdería lo que se guardó en otra sesión. Una relectura
 * mientras se edita no pisa lo capturado, y cada apertura monta un formulario
 * nuevo (`key`).
 *
 * Moneda y saldo de cada línea salen del listado completo de CxC (la misma
 * entrada de caché que el detalle): el formulario espera a que cargue, porque
 * sin él las líneas no tendrían contra qué validarse. Las dos consultas se piden
 * solo con el diálogo ABIERTO: `CollectionList` monta este componente siempre.
 */
export function CobroDraftEditDialog({ cobro, open, onOpenChange }: CobroDraftEditDialogProps) {
  const session = useDialogSession(open, cobro);
  const draft = session.snapshot;

  const close = () => onOpenChange(false);
  // Candado del guardado (ver `useCreateCobroForm`): se toma al enviar, ANTES
  // de la validación, así que el diálogo no se cierra (Cancelar, X, Esc) desde
  // el primer frame. Se lee en el handler.
  const submitLockRef = useRef(false);

  return (
    <MainDialog
      title={
        <DialogHeader
          title="Editar borrador de cobro"
          subtitle={draft ? `Cobro ${cobroLabel(draft)} · Aplicación contra cuentas por cobrar` : ""}
          statusColor="amber"
          icon={ReceiptIcon}
        />
      }
      open={open}
      onOpenChange={(next) => {
        if (!next && submitLockRef.current) return;
        onOpenChange(next);
      }}
      maxWidth={DIALOG_WIDTH_SECTIONED_FORM}
    >
      {open && draft && (
        <DraftLoader key={session.id} cobroId={draft.id} onDone={close} submitLockRef={submitLockRef} />
      )}
    </MainDialog>
  );
}

/** Espera el borrador fresco y el listado de CxC, y monta el formulario. */
function DraftLoader({
  cobroId,
  onDone,
  submitLockRef,
}: {
  cobroId: number;
  onDone: () => void;
  submitLockRef: RefObject<boolean>;
}) {
  const { cuentas, hasLoaded, isInitialError: isErrorCxc } = useCuentasPorCobrar();
  const { data, dataUpdatedAt, errorUpdatedAt, isFetchedAfterMount } = useGuardedQuery(
    cobroDetailOptions(cobroId),
    { toastId: COBRO_DIALOG_TOAST_ID, isDefinitiveError: isNotFoundError },
  );
  // La lectura de ESTA apertura terminó mal. En caché puede quedar una anterior,
  // que no sirve para editar.
  const readFailed = isFetchedAfterMount && errorUpdatedAt > dataUpdatedAt;
  // Se queda con la primera: si una relectura falla después, el formulario sigue.
  const [draft, setDraft] = useState<CobroRow | null>(null);
  if (draft === null && data && isFetchedAfterMount && !readFailed) setDraft(toCobroRow(data));

  if (draft === null && readFailed) {
    return (
      <LoadError
        title="No se pudo cargar el borrador"
        message="Para editarlo hacen falta sus datos actuales. Intenta abrirlo de nuevo."
      />
    );
  }
  // Otra sesión lo aplicó o lo canceló: guardar respondería `400`.
  if (draft !== null && draft.estatus !== "Borrador") {
    return (
      <LoadError
        title={COBRO_DRAFT_NOT_DRAFT_MESSAGE}
        message="Cierra esta ventana para ver sus datos actuales."
      />
    );
  }
  if (isErrorCxc) {
    return (
      <LoadError
        title="No se pudieron cargar las cuentas por cobrar"
        message="Sin ellas no se pueden mostrar las líneas del borrador. Intenta abrirlo de nuevo."
      />
    );
  }
  if (draft === null || !hasLoaded) {
    return (
      <Loader
        className="py-12"
        title="Cargando borrador"
        message="Cargando sus datos y las cuentas por cobrar..."
      />
    );
  }

  return <DraftForm cobro={draft} cuentas={cuentas} onDone={onDone} submitLockRef={submitLockRef} />;
}

function LoadError({ title, message }: { title: string; message: string }) {
  return (
    <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-6 text-center">
      <p className="text-sm font-semibold text-red-600 dark:text-red-400">{title}</p>
      <p className="text-xs text-red-500 dark:text-red-300 mt-1">{message}</p>
    </div>
  );
}

/**
 * Siembra el formulario UNA vez por apertura: los valores iniciales no deben
 * cambiar si el listado de CxC se refresca mientras se edita.
 */
function DraftForm({
  cobro,
  cuentas,
  onDone,
  submitLockRef,
}: {
  cobro: CobroRow;
  cuentas: CuentaPorCobrar[];
  onDone: () => void;
  submitLockRef: RefObject<boolean>;
}) {
  const [seed] = useState(() => ({
    id: cobro.id,
    values: cobroToFormValues(cobro, buildCxcIndex(cuentas)),
    clienteNombre: cobro.cliente_nombre,
    cuentaBancariaLabel: cobroBankAccountLabel(cobro),
    sucursal: cobroDraftSucursalLock(cobro),
  }));
  return <CreateCobroForm draft={seed} onSuccess={onDone} onCancel={onDone} submitLockRef={submitLockRef} />;
}
