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
import { useOpeningRead } from "@/src/hooks/useOpeningRead";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { useCuentasPorCobrar } from "@/src/features/accounts-receivable/hooks/useCuentasPorCobrar";
import { COBRO_DIALOG_TOAST_ID, cobroDetailOptions } from "../hooks/cobroDetailOptions";
import { useCobroWritePending } from "../hooks/useCobroWritePending";
import { buildCxcIndex, cobroLabel, toCobroRow, type CobroRow } from "../utils/collection.utils";
import {
  COBRO_DRAFT_NOT_DRAFT_MESSAGE,
  COBRO_WRITE_PENDING_MESSAGE,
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
 * Aunque el diálogo no se cierra mientras guarda, sí se puede salir de la ruta
 * (Atrás): al volver, `DraftGate` espera a que termine esa escritura (EC-1167).
 * Un cambio posterior a esa lectura lo detecta el guardado, que no se envía
 * (`requireUnchangedCobro`, EC-1177).
 *
 * Moneda y saldo de cada línea salen del listado completo de CxC (la misma
 * entrada de caché que el detalle), que se vuelve a pedir en cada apertura: el
 * formulario espera esa lectura, porque a la copia en caché le puede faltar la
 * CxC de una línea. Las dos consultas se piden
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
        <DraftGate key={session.id} cobroId={draft.id} onDone={close} submitLockRef={submitLockRef} />
      )}
    </MainDialog>
  );
}

interface DraftLoaderProps {
  cobroId: number;
  onDone: () => void;
  submitLockRef: RefObject<boolean>;
}

/**
 * Si al abrir sigue en curso otra escritura de ese cobro (guardar, aplicar,
 * eliminar o cancelar, de antes de salir de la ruta), espera a que termine, bien
 * o mal, antes de leer: una lectura previa traería las líneas de antes, y guardar
 * las reemplaza todas. Se decide al ABRIR: el guardado de esta apertura no
 * desmonta el formulario. Mientras espera se puede cerrar, porque el candado del
 * cierre es de esta apertura y no está tomado.
 *
 * Va aparte de `DraftLoader`, y no como `enabled: false` en su consulta: el
 * detalle de abajo lee la misma llave, y esa lectura contaría como de esta apertura.
 */
function DraftGate(props: DraftLoaderProps) {
  const isWriting = useCobroWritePending(props.cobroId);
  const [isWaiting, setIsWaiting] = useState(isWriting);
  if (isWaiting && !isWriting) setIsWaiting(false);

  if (!isWaiting) return <DraftLoader {...props} />;
  return (
    <div role="status">
      <Loader
        className="py-12 text-center"
        title={COBRO_WRITE_PENDING_MESSAGE}
        message="El borrador se abrirá cuando termine. Puedes cerrar esta ventana mientras tanto."
      />
    </div>
  );
}

/** Espera el borrador y el listado de CxC de esta apertura, y monta el formulario. */
function DraftLoader({ cobroId, onDone, submitLockRef }: DraftLoaderProps) {
  const cxcQuery = useCuentasPorCobrar({}, { refetchOnMount: "always" });
  // Ni la copia en caché ni una lectura fallida: solo lo leído en esta apertura.
  // Ya leído, un refetch que falle después no lo quita.
  const { data: cuentas, hasFailed: isErrorCxc } = useOpeningRead({
    ...cxcQuery,
    data: cxcQuery.hasLoaded ? cxcQuery.cuentas : undefined,
  });
  const { data, dataUpdatedAt, errorUpdatedAt, isFetching, isFetchedAfterMount } = useGuardedQuery(
    cobroDetailOptions(cobroId),
    { toastId: COBRO_DIALOG_TOAST_ID, isDefinitiveError: isNotFoundError },
  );
  // La lectura de ESTA apertura terminó mal. En caché puede quedar una anterior,
  // que no sirve para editar.
  const readFailed = isFetchedAfterMount && errorUpdatedAt > dataUpdatedAt;
  // Se fija al montar el formulario, con la lectura MÁS RECIENTE: mientras llegan
  // las CxC el cobro se puede releer, y si se está releyendo también se espera.
  // Desde ahí nada lo cambia ni lo quita: ni otra lectura, ni un fallo, ni su
  // propio guardado.
  const [seed, setSeed] = useState<{ cobro: CobroRow; cuentas: CuentaPorCobrar[] } | null>(null);
  const isDraft = data?.estatus === "Borrador";
  if (seed === null && data && isDraft && isFetchedAfterMount && !readFailed && !isFetching && cuentas) {
    setSeed({ cobro: toCobroRow(data), cuentas });
  }
  if (seed !== null) {
    return <DraftForm cobro={seed.cobro} cuentas={seed.cuentas} onDone={onDone} submitLockRef={submitLockRef} />;
  }

  // Otra sesión lo aplicó o lo canceló: guardar respondería `400`. No espera a las
  // CxC ni a otra lectura: un cobro no regresa a Borrador.
  if (data && !isDraft) {
    return (
      <LoadError
        title={COBRO_DRAFT_NOT_DRAFT_MESSAGE}
        message="Cierra esta ventana para ver sus datos actuales."
      />
    );
  }
  if (readFailed) {
    return (
      <LoadError
        title="No se pudo cargar el borrador"
        message="Para editarlo hacen falta sus datos actuales. Intenta abrirlo de nuevo."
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
  return (
    <Loader
      className="py-12"
      title="Cargando borrador"
      message="Cargando sus datos y las cuentas por cobrar..."
    />
  );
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
    updatedAt: cobro.updated_at,
    values: cobroToFormValues(cobro, buildCxcIndex(cuentas)),
    clienteNombre: cobro.cliente_nombre,
    cuentaBancariaLabel: cobroBankAccountLabel(cobro),
    sucursal: cobroDraftSucursalLock(cobro),
  }));
  return <CreateCobroForm draft={seed} onSuccess={onDone} onCancel={onDone} submitLockRef={submitLockRef} />;
}
