"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useForm, useStore } from "@tanstack/react-form";
import { useSession } from "next-auth/react";
import { FormSelect } from "@/src/components/FormSelect";
import { ItemPickerButton } from "@/src/components/ItemPickerButton";
import { FormTextarea } from "@/src/components/FormTextarea";
import { FormSubmitButton } from "@/src/components/FormButtons";
import { Loader } from "@/src/components/Loader";
import { InfoIcon, RouteIcon, ViewIcon } from "@/src/components/Icons";
import type { FormFieldError } from "@/src/utils/getFieldError";
import {
  PICKING_TIPOS,
  PickingHeaderSchema,
  type PickingHeaderValues,
} from "../schemas/picking.schema";
import {
  pickingOnboardingErrorMessage,
  pickingPedidoSelector,
  usePickingOnboardingCatalog,
  usePickingOnboardingDetail,
} from "../hooks/usePickingOnboarding";
import type {
  PickingOnboardingPedido,
  PickingPedidoSelectorRow,
} from "../interfaces/picking-onboarding.interface";
import { onboardingPedidoLabel } from "@/src/features/orders/components/OnboardingPedidoPickerContent";
import {
  onboardingPedidoSelectionError,
  resolveOnboardingPedidoSelection,
} from "@/src/features/orders/utils/onboardingPedidoSelection";
import { PICKING_PEDIDO_INELEGIBLE, PickingPedidoPickerDialog } from "./PickingPedidoPickerDialog";
import { isNewPedidoSelection, isWaitingForPedidoDetalle } from "../utils/pickingPedidoSelection";
import {
  getAlmacenSugeridoPreseleccionable,
  getDestinoOptions,
  getOrigenOptions,
} from "../utils/pickingDestino";
import { PickingOrderDetailDialog } from "./PickingOrderDetailDialog";
import { PickingProgramacionPicker } from "./PickingProgramacionPicker";
import {
  avancePorDestino,
  conAlmacenPorDestino,
  destinoSugerido,
} from "../utils/pickingProgramacionAvance";

const TIPO_LABELS: Record<(typeof PICKING_TIPOS)[number], string> = {
  ORDER_PICKING: "Por pedido",
  BATCH_PICKING: "Por lote",
  WAVE_PICKING: "Por oleada",
  ZONE_PICKING: "Por zona",
};

type HeaderField = keyof PickingHeaderValues;

interface PickingWizardStep1Props {
  initialValues: PickingHeaderValues;
  // Solo el encabezado: el Paso 2 resuelve su propio `pedido` (con el mismo
  // shape) desde `usePickingOnboardingDetail`, que de todas formas
  // necesita pedir para el pendiente por talla — pasar el pedido ya resuelto
  // aquí sería dato muerto, nunca consumido por el manager.
  onNext: (values: PickingHeaderValues) => void;
  /**
   * Id del aviso que impide avanzar (un surtido anterior quedó sin respuesta,
   * EC-1082): el botón se deshabilita y lo nombra.
   */
  blockedBy?: string;
}

export function PickingWizardStep1({
  initialValues,
  onNext,
  blockedBy,
}: PickingWizardStep1Props) {
  // Catálogos del Paso 1 (`?vista=catalogos`): operadores y almacenes. Los
  // pedidos se eligen en un diálogo que busca en el servidor
  // (`onboarding/pedidos/`, EC-1095), sin el tope de 50 del onboarding.
  const { data, isLoading, isInitialError, error } = usePickingOnboardingCatalog();
  /** ¿Hay algún pedido por surtir? Decide el aviso de configuración faltante. */
  const totalPedidos = pickingPedidoSelector.useTotal();
  const almacenesDestino = useMemo(() => data?.almacenes_destino ?? [], [data]);
  const almacenesOrigen = useMemo(() => data?.almacenes_origen ?? [], [data]);
  // Memoizado: sin esto, `data?.operadores ?? []` crea un arreglo nuevo en cada
  // render, lo que invalidaría la dependencia del `useEffect` de preselección de
  // abajo en cada render (aunque el `useRef` lo protege de re-ejecutarse, el
  // warning de `exhaustive-deps` es legítimo — esto lo resuelve de raíz).
  const operadores = useMemo(() => data?.operadores ?? [], [data]);

  const { data: session, status: sessionStatus } = useSession();

  const [errors, setErrors] = useState<Partial<Record<HeaderField, string>>>(
    {},
  );
  const [isOrderDetailOpen, setIsOrderDetailOpen] = useState(false);
  const [isPedidoPickerOpen, setIsPedidoPickerOpen] = useState(false);
  /** La fila que el usuario confirmó en el diálogo, mientras `ids` responde. */
  const [confirmedPedido, setConfirmedPedido] = useState<PickingPedidoSelectorRow | null>(null);
  // Nota colapsada por defecto; abierta si ya trae texto (al "Regresar").
  const [notaAbierta, setNotaAbierta] = useState(
    initialValues.observaciones.trim() !== "",
  );
  /**
   * El usuario eligió el origen a mano: ya no se sigue la sugerencia del
   * backend. El que se conserva al "Regresar" del Paso 2 cuenta como manual: el
   * usuario lo confirmó al avanzar. Cambiar de pedido vuelve a la sugerencia
   * (la del pedido nuevo).
   */
  const [origenManual, setOrigenManual] = useState(initialValues.almacen_origen > 0);

  const getError = (field: HeaderField): FormFieldError | undefined => {
    const message = errors[field];
    return message ? { message } : undefined;
  };
  const clearError = (field: HeaderField) => {
    setErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const form = useForm({
    defaultValues: initialValues,
    onSubmitMeta: { pedidoError: null as string | null, pedidoReady: false },
    onSubmit: ({ value, meta }) => {
      const parsed = PickingHeaderSchema.safeParse(value);
      if (!parsed.success) {
        const next: Partial<Record<HeaderField, string>> = {};
        parsed.error.issues.forEach((issue) => {
          const key = issue.path[0] as HeaderField;
          if (key && !next[key]) next[key] = issue.message;
        });
        setErrors(next);
        return;
      }
      // El pedido tiene que seguir siendo elegible HOY (respuesta de `ids`) y
      // tener cargado su detalle (programaciones con almacén sugerido).
      if (meta.pedidoError) {
        setErrors((prev) => ({ ...prev, pedido: meta.pedidoError ?? "" }));
        return;
      }
      if (!meta.pedidoReady) {
        setErrors((prev) => ({ ...prev, pedido: "El pedido es requerido" }));
        return;
      }
      setErrors({});
      if (blockedBy) return;
      onNext(parsed.data);
    },
  });

  // Suscripción reactiva al pedido/operador elegidos (los hooks van SIEMPRE
  // antes de cualquier retorno temprano — Rules of Hooks).
  const selectedPedidoId = useStore(form.store, (state) => state.values.pedido);
  const selectedOperadorId = useStore(
    form.store,
    (state) => state.values.operador,
  );
  const selectedDestinoId = useStore(
    form.store,
    (state) => state.values.almacen_destino,
  );
  const selectedOrigenId = useStore(
    form.store,
    (state) => state.values.almacen_origen,
  );
  const selectedProgramacion = useStore(
    form.store,
    (state) => state.values.programacion_destino,
  );
  /**
   * El pedido elegido, resuelto por `ids` (fresco, con `elegible` de hoy): sigue
   * visible al "Regresar" del Paso 2 aunque la búsqueda no lo traiga, y si dejó
   * de poderse surtir se dice por qué.
   */
  const pedidoById = pickingPedidoSelector.useById(selectedPedidoId);
  const pedidoSelection = resolveOnboardingPedidoSelection({
    pedidoId: selectedPedidoId,
    itemsById: pedidoById.itemsById,
    isResolved: pedidoById.isResolved,
    confirmed: confirmedPedido,
  });
  /**
   * Detalle del pedido elegido (`?pedido=&vista=detalle`): sus programaciones
   * con el `almacen_sugerido` de cada destino y su avance, que la fila del
   * selector no trae. Es la misma llamada que la sugerencia de origen mientras
   * no haya destino elegido.
   */
  const pedidoDetalle = usePickingOnboardingDetail(
    { pedido: selectedPedidoId, almacenOrigen: null, almacenDestino: null },
    { enabled: pedidoSelection.status === "ok" },
  );
  const detallePedido = pedidoDetalle.data?.pedido ?? null;
  const selectedPedido: PickingOnboardingPedido | null =
    pedidoSelection.status === "ok" && detallePedido?.id === selectedPedidoId ? detallePedido : null;
  const esperandoDetalle = isWaitingForPedidoDetalle({
    selectionOk: pedidoSelection.status === "ok",
    hasDetalle: selectedPedido !== null,
    rejected: pedidoDetalle.rejection !== null,
    isInitialError: pedidoDetalle.isInitialError,
  });

  /**
   * Destinos que el backend de verdad aceptaría para ESTE pedido (ver
   * `getDestinoOptions`). Al elegir pedido la lista se acota y el efecto de
   * abajo descarta una selección que ya no aplique.
   */
  const destinoOptions = useMemo(
    () => getDestinoOptions(almacenesDestino, selectedPedido, selectedOrigenId),
    [almacenesDestino, selectedPedido, selectedOrigenId],
  );
  /** Orígenes que el alta aceptaría para este pedido y destino (`getOrigenOptions`). */
  const origenOptions = useMemo(
    () => getOrigenOptions(almacenesOrigen, selectedPedido, selectedDestinoId),
    [almacenesOrigen, selectedPedido, selectedDestinoId],
  );

  /**
   * Sugerencia de ORIGEN del backend para el pedido y destino elegidos: el
   * onboarding del pedido SIN `almacen_origen` (`?vista=detalle`) responde en
   * `almacen_origen` el que propone (el `ACTIVO` con salidas de menor id de la
   * sucursal del pedido, nunca APARTADOS ni el destino). Se pide solo mientras
   * el usuario no haya elegido el origen a mano.
   */
  const origenSugerencia = usePickingOnboardingDetail(
    { pedido: selectedPedidoId, almacenOrigen: null, almacenDestino: selectedDestinoId },
    { enabled: !origenManual && selectedPedido !== null && selectedDestinoId > 0 },
  );
  const origenSugeridoId = origenSugerencia.data?.almacen_origen?.id ?? null;
  // Mientras llega la sugerencia el origen puede ser el del pedido anterior.
  const esperandoSugerencia = !origenManual && origenSugerencia.isFetching;
  // `surtido`/`pendiente` vienen ya en el listado (nucleo-erp#1279/#1280).
  const avance = selectedPedido
    ? conAlmacenPorDestino(avancePorDestino(selectedPedido.programaciones), destinoOptions)
    : [];
  // Almacenes a los que van las programaciones del pedido: van primero en el selector.
  const almacenesProgramados = new Set(
    avance.flatMap((a) => (a.almacen_sugerido ? [a.almacen_sugerido.id] : [])),
  );
  const opcionesProgramadas = destinoOptions.filter((a) => almacenesProgramados.has(a.id));
  const otrasOpciones = destinoOptions.filter((a) => !almacenesProgramados.has(a.id));

  /**
   * Quién puso el `almacen_destino` actual:
   *
   *  - `"auto"`: la sugerencia de la programación o la regla de opción única;
   *  - `"manual"`: el usuario, con un pedido ya elegido. El que se conserva al
   *    "Regresar" del Paso 2 cuenta como manual: el usuario lo confirmó al
   *    avanzar;
   *  - `"previo"`: el usuario, antes de elegir pedido.
   *
   * Solo se lee en manejadores y efectos (nunca al renderizar), por eso es un ref.
   */
  const destinoOrigen = useRef<"auto" | "manual" | "previo">(
    initialValues.pedido > 0 && initialValues.almacen_destino > 0
      ? "manual"
      : "previo",
  );

  /**
   * Al ELEGIR o CAMBIAR de pedido, recalcula el destino salvo que el usuario lo
   * haya elegido a mano para un pedido (eso nunca se pisa):
   *
   *  - si la programación sugiere un solo almacén y está entre las opciones del
   *    pedido, se preselecciona (ver `getAlmacenSugeridoPreseleccionable`);
   *  - si no, un destino puesto en automático para el pedido ANTERIOR no se
   *    hereda: se recalcula desde cero (la única opción, o vacío);
   *  - un destino elegido antes de cualquier pedido se deja, y el efecto de
   *    abajo lo limpia si no es opción de este pedido.
   *
   * Vive en el `onChange` del pedido y no en un efecto a propósito: así solo
   * actúa en ese momento.
   */
  /**
   * Elige la programación a la que abona el surtido y, si su destino tiene
   * almacén entre las opciones del pedido (el del backend o el del mapa de
   * `conAlmacenPorDestino`), lo pone como almacén destino: elegir la
   * programación ES decir a dónde va.
   */
  const elegirProgramacion = (destino: string, pedido: PickingOnboardingPedido) => {
    form.setFieldValue("programacion_destino", destino);
    clearError("programacion_destino");
    if (!destino) return;
    const opciones = getDestinoOptions(
      almacenesDestino,
      pedido,
      form.getFieldValue("almacen_origen"),
    );
    const sugerido = conAlmacenPorDestino(
      avancePorDestino(pedido.programaciones),
      opciones,
    ).find((a) => a.destino === destino)?.almacen_sugerido;
    if (sugerido && opciones.some((o) => o.id === sugerido.id)) {
      form.setFieldValue("almacen_destino", sugerido.id);
      destinoOrigen.current = "auto";
      clearError("almacen_destino");
    }
  };

  const recalcularDestino = (pedido: PickingOnboardingPedido) => {
    // Sugerencia: la primera programación con algo pendiente.
    const sugerida = destinoSugerido(avancePorDestino(pedido.programaciones));
    if (sugerida) {
      elegirProgramacion(sugerida, pedido);
      return;
    }
    form.setFieldValue("programacion_destino", "");
    if (destinoOrigen.current === "manual") return;
    const opciones = getDestinoOptions(
      almacenesDestino,
      pedido,
      form.getFieldValue("almacen_origen"),
    );
    const sugeridoId = getAlmacenSugeridoPreseleccionable(
      pedido.programaciones,
      opciones,
    );
    let siguiente: number | null = null;
    if (sugeridoId !== null) {
      siguiente = sugeridoId;
    } else if (destinoOrigen.current === "auto") {
      siguiente = opciones.length === 1 ? opciones[0].id : 0;
    }
    if (siguiente === null) return;
    form.setFieldValue("almacen_destino", siguiente);
    destinoOrigen.current = "auto";
    clearError("almacen_destino");
  };

  /**
   * Pedido recién confirmado en el diálogo cuyo destino falta recalcular: se
   * hace cuando llega su detalle, que trae el almacén sugerido de cada
   * programación. Al "Regresar" del Paso 2 no hay nada pendiente: se conserva
   * lo que el usuario ya había confirmado.
   */
  const pendingDestinoRecalc = useRef<number | null>(null);
  useEffect(() => {
    if (!selectedPedido || pendingDestinoRecalc.current !== selectedPedido.id) return;
    pendingDestinoRecalc.current = null;
    recalcularDestino(selectedPedido);
    // `recalcularDestino` lee el formulario al llamarse: solo importa que llegó el pedido.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPedido]);

  const handlePedidoSelect = (row: PickingPedidoSelectorRow) => {
    // El mismo pedido: el diálogo se cierra y no se reinicia nada.
    if (!isNewPedidoSelection(row.id, selectedPedidoId)) return;
    setConfirmedPedido(row);
    form.setFieldValue("pedido", row.id);
    clearError("pedido");
    setOrigenManual(false);
    pendingDestinoRecalc.current = row.id;
  };

  /**
   * El pedido elegido ya no sirve: `ids` lo devolvió con `elegible: false` o no
   * lo devolvió (típicamente al regresar del Paso 2 después de que el backend lo
   * rechazó: el Paso 2 invalida el selector y aquí llega la respuesta fresca), o
   * el detalle lo rechazó. Se dice por qué y no se deja avanzar con él.
   */
  const pedidoSelectionError =
    onboardingPedidoSelectionError(pedidoSelection.status, PICKING_PEDIDO_INELEGIBLE) ??
    (pedidoDetalle.rejection?.param === "pedido" ? pedidoDetalle.rejection.message : null);
  const pedidoError: FormFieldError | undefined =
    getError("pedido") ?? (pedidoSelectionError ? { message: pedidoSelectionError } : undefined);

  /**
   * Mantiene `almacen_destino` coherente con las opciones vigentes:
   *
   *  - si solo hay una opción, se preselecciona (no hay elección que hacer), y
   *  - si la opción elegida desaparece —típicamente al cambiar de pedido a otro
   *    de distinta sucursal—, se limpia en lugar de dejar en el estado un id
   *    que el select ya no muestra y que el backend rechazaría.
   *
   * A diferencia de la preselección del operador, esto NO es un default de una
   * sola vez: es una invariante que debe re-evaluarse cada vez que cambian las
   * opciones.
   *
   * El early-return con la lista CRUDA vacía distingue "la opción elegida dejó
   * de aplicar" de "todavía no hay catálogo contra el que comparar". Sin él, al
   * regresar del Paso 2 con la caché del onboarding ya recolectada (el gcTime
   * corre desde que el Paso 1 se desmonta) el efecto vería `destinoOptions`
   * vacío y borraría una selección perfectamente válida — y este hook corre
   * ANTES del early-return de `isLoading`, así que el Loader no lo evita.
   */
  useEffect(() => {
    if (almacenesDestino.length === 0) return;
    const current = form.getFieldValue("almacen_destino");
    if (current > 0 && !destinoOptions.some((a) => a.id === current)) {
      form.setFieldValue("almacen_destino", 0);
      destinoOrigen.current = "auto";
      return;
    }
    if (current === 0 && destinoOptions.length === 1) {
      form.setFieldValue("almacen_destino", destinoOptions[0].id);
      destinoOrigen.current = "auto";
    }
  }, [almacenesDestino, destinoOptions, form]);

  /**
   * Mantiene `almacen_origen` coherente, con la misma idea que el destino:
   *
   *  - un origen que dejó de ser opción (otro destino elegido a mano) se limpia;
   *  - mientras el usuario no lo elija a mano, sigue la sugerencia del backend
   *    si es una de las opciones, y si no hay sugerencia y solo queda una
   *    opción, esa.
   */
  useEffect(() => {
    if (almacenesOrigen.length === 0) return;
    const current = form.getFieldValue("almacen_origen");
    if (current > 0 && !origenOptions.some((a) => a.id === current)) {
      form.setFieldValue("almacen_origen", 0);
      return;
    }
    if (origenManual) return;
    const sugerido =
      origenSugeridoId !== null && origenOptions.some((a) => a.id === origenSugeridoId)
        ? origenSugeridoId
        : null;
    const siguiente =
      sugerido ?? (current === 0 && origenOptions.length === 1 ? origenOptions[0].id : null);
    if (siguiente !== null && siguiente !== current) {
      form.setFieldValue("almacen_origen", siguiente);
    }
  }, [almacenesOrigen, origenOptions, origenSugeridoId, origenManual, form]);

  // Preselección del operador: si el usuario autenticado aparece en la lista de
  // `operadores` del onboarding, se le preselecciona por conveniencia — sigue
  // siendo un select normal y editable. Se aplica UNA SOLA VEZ (por apertura del
  // asistente): ni pisa una elección ya hecha por el usuario, ni una preservada
  // al "Regresar" desde el Paso 2 (el encabezado vive en `PickingStepManager` y
  // llega aquí vía `initialValues`, así que si `operador` ya trae un valor >0 se
  // respeta tal cual). Si el usuario de sesión NO aparece en la lista, se deja
  // sin seleccionar — nunca es un error, solo un required-field normal.
  const appliedOperadorDefault = useRef(false);
  useEffect(() => {
    if (appliedOperadorDefault.current) return;
    if (operadores.length === 0) return;
    if (sessionStatus === "loading") return;
    appliedOperadorDefault.current = true;

    if (form.getFieldValue("operador")) return;

    const raw = session?.user?.id;
    const parsed = raw ? Number(raw) : NaN;
    if (!Number.isFinite(parsed) || parsed <= 0) return;

    const match = operadores.find((o) => o.id === parsed);
    if (match) form.setFieldValue("operador", match.id);
  }, [operadores, session?.user?.id, sessionStatus, form]);

  const sinPedidoElegido = pedidoSelection.status === "none";

  if (isLoading || (sinPedidoElegido && totalPedidos.isLoading)) {
    return (
      <Loader
        className="py-12"
        title="Cargando datos"
        message="Cargando pedidos y operadores..."
      />
    );
  }

  const catalogError = isInitialError
    ? error
    : sinPedidoElegido && totalPedidos.isInitialError
      ? totalPedidos.error
      : null;
  if (catalogError !== null) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-6 text-center"
      >
        <p className="text-sm font-semibold text-red-600 dark:text-red-400">
          No se pudieron cargar los catálogos
        </p>
        <p className="text-xs text-red-500 dark:text-red-300 mt-1">
          {pickingOnboardingErrorMessage(catalogError) ??
            "Revisa tu conexión e intenta abrir el diálogo de nuevo."}
        </p>
      </div>
    );
  }

  const missingItems: string[] = [];
  if (sinPedidoElegido && totalPedidos.total === 0) {
    missingItems.push(
      "Al menos un pedido programado por Mesa de Control (autorizado o en proceso)",
    );
  }
  if (operadores.length === 0)
    missingItems.push("Al menos un operador disponible");
  // Se evalúa contra la lista CRUDA, no contra `destinoOptions`: sin almacenes
  // de entrada falta configuración del catálogo (esta pantalla), mientras que
  // "hay almacenes pero ninguno sirve para este pedido" es un caso del selector
  // —depende del pedido elegido— y se resuelve ahí, no bloqueando el asistente.
  if (almacenesOrigen.length === 0) {
    missingItems.push(
      "Al menos un almacén activo que permita salidas (origen del surtido)",
    );
  }
  if (almacenesDestino.length === 0) {
    missingItems.push(
      "Al menos un almacén que permita entradas (destino del surtido)",
    );
  }

  if (missingItems.length > 0) {
    return (
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-white/5 shadow-sm p-8">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-500/10 flex items-center justify-center text-amber-600 dark:text-amber-400">
            <InfoIcon className="w-6 h-6" />
          </div>
          <div className="space-y-3">
            <div>
              <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100">
                Faltan configuraciones para registrar un surtido
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Antes de iniciar un surtido, verifica lo siguiente:
              </p>
            </div>
            <ul className="list-disc pl-5 text-sm text-amber-700 dark:text-amber-300 space-y-1">
              {missingItems.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    );
  }

  // Mientras `ids` relee el pedido elegido (al volver del Paso 2 tras un
  // rechazo del pedido, que lo invalida) lo pintado es de la caché y puede ser
  // aún el pedido rechazado: no se deja avanzar hasta tener la respuesta fresca.
  const canAdvance =
    !pedidoById.isFetching &&
    pedidoSelectionError === null &&
    selectedPedido !== null &&
    selectedOperadorId > 0 &&
    selectedOrigenId > 0 &&
    !esperandoSugerencia &&
    selectedDestinoId > 0 &&
    selectedProgramacion !== "";
  const avanceElegido = avance.find((a) => a.destino === selectedProgramacion);

  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void form.handleSubmit({
            pedidoError: pedidoSelectionError,
            pedidoReady: pedidoSelection.status === "ok" && selectedPedido !== null,
          });
        }}
        className="w-full space-y-6"
      >
        <section className="bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-white/5 shadow-sm dark:shadow-none overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-white/5 flex items-center gap-3 bg-slate-50/50 dark:bg-white/2">
            <div className="w-9 h-9 rounded-lg bg-sky-50 dark:bg-sky-500/10 flex items-center justify-center text-sky-600 dark:text-sky-400 shadow-sm">
              <RouteIcon className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-white text-sm">
                Detalles del surtido
              </h3>
              <p className="text-[11px] text-slate-500">
                Pedido a surtir, operador asignado y almacenes
              </p>
            </div>
          </div>

          <div className="p-6 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <ItemPickerButton
                  label="Pedido"
                  placeholder="Seleccionar pedido..."
                  selectedLabel={
                    pedidoSelection.row
                      ? onboardingPedidoLabel(pedidoSelection.row)
                      : pedidoSelection.status === "loading"
                        ? "Cargando pedido..."
                        : null
                  }
                  onClick={() => setIsPedidoPickerOpen(true)}
                  error={pedidoError}
                />
                {pedidoSelection.status === "loading" && pedidoById.isInitialError && (
                  <p role="alert" className="mt-1 ml-1 text-xs text-red-600 dark:text-red-400">
                    No se pudo confirmar el pedido elegido.{" "}
                    <button
                      type="button"
                      onClick={() => void pedidoById.refetch()}
                      className="font-semibold underline cursor-pointer"
                    >
                      Reintentar
                    </button>
                  </p>
                )}
                {esperandoDetalle && (
                  <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500" aria-live="polite">
                    Cargando lo programado del pedido…
                  </p>
                )}
                {pedidoSelection.status === "ok" && pedidoDetalle.isInitialError && pedidoDetalle.rejection === null && (
                  <p role="alert" className="mt-1 ml-1 text-xs text-red-600 dark:text-red-400">
                    No se pudo cargar lo programado del pedido.{" "}
                    <button
                      type="button"
                      onClick={() => void pedidoDetalle.refetch()}
                      className="font-semibold underline cursor-pointer"
                    >
                      Reintentar
                    </button>
                  </p>
                )}
                {selectedPedido && (
                  <button
                    type="button"
                    onClick={() => setIsOrderDetailOpen(true)}
                    className="mt-1.5 ml-1 inline-flex items-center gap-1 text-xs font-semibold text-sky-600 hover:text-sky-700 dark:text-sky-400 dark:hover:text-sky-300 cursor-pointer transition-colors"
                  >
                    <ViewIcon className="w-3.5 h-3.5" />
                    Ver detalle del pedido
                  </button>
                )}
              </div>

              <div>
              <form.Field name="operador">
                {(field) => (
                  <FormSelect
                    label="Operador"
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      field.handleChange(Number.isNaN(next) ? 0 : next);
                      clearError("operador");
                    }}
                    onBlur={field.handleBlur}
                    error={getError("operador")}
                  >
                    <option value="0" disabled>
                      Seleccionar operador...
                    </option>
                    {operadores.map((o) => (
                      <option
                        key={o.id}
                        value={o.id}
                        className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white"
                      >
                        {o.nombre}
                      </option>
                    ))}
                  </FormSelect>
                )}
              </form.Field>
              {data?.operadores_truncado && (
                <TruncatedNotice>
                  Se muestran los primeros {operadores.length} operadores.
                </TruncatedNotice>
              )}
              </div>
            </div>

            {selectedPedido && (
              <div className="space-y-2">
                <PickingProgramacionPicker
                  avance={avance}
                  value={selectedProgramacion}
                  onChange={(destino) => elegirProgramacion(destino, selectedPedido)}
                  error={getError("programacion_destino")?.message}
                />
                {avanceElegido && avanceElegido.pendiente === 0 && (
                  <p
                    role="status"
                    className="rounded-lg bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
                  >
                    Lo programado a este destino ya está surtido
                    {avanceElegido.excedente > 0
                      ? ` (y ${avanceElegido.excedente} de más)`
                      : ""}
                    . Puedes surtir de todos modos: quedará por encima de lo
                    programado.
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <form.Field name="almacen_origen">
                  {(field) => (
                    <FormSelect
                      label="Almacén origen"
                      name={field.name}
                      // Un id que ya no es opción cae al placeholder (ver el
                      // efecto de coherencia del origen).
                      value={origenOptions.some((a) => a.id === field.state.value) ? field.state.value : 0}
                      disabled={origenOptions.length === 0}
                      onChange={(event) => {
                        const next = Number(event.target.value);
                        field.handleChange(Number.isNaN(next) ? 0 : next);
                        setOrigenManual(true);
                        clearError("almacen_origen");
                      }}
                      onBlur={field.handleBlur}
                      // El "requerido" de un envío anterior se va en cuanto hay
                      // origen, también si lo puso la sugerencia.
                      error={field.state.value > 0 ? undefined : getError("almacen_origen")}
                    >
                      <option value="0" disabled>
                        {esperandoSugerencia ? "Buscando el origen sugerido..." : "Seleccionar almacén origen..."}
                      </option>
                      {origenOptions.map((a) => (
                        <option key={a.id} value={a.id} className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white">
                          {a.nombre}
                          {a.id === origenSugeridoId ? " · sugerido" : ""}
                        </option>
                      ))}
                    </FormSelect>
                  )}
                </form.Field>
                {origenOptions.length === 0 ? (
                  <p className="mt-1.5 ml-1 text-xs text-amber-600 dark:text-amber-400">
                    {selectedPedido
                      ? "No hay almacenes de salida en la sucursal de este pedido."
                      : "No hay almacenes de salida distintos del almacén destino."}
                  </p>
                ) : (
                  origenSugerencia.rejection &&
                  origenSugerencia.rejection.param !== "pedido" && (
                    <p className="mt-1.5 ml-1 text-xs text-amber-600 dark:text-amber-400">
                      No se pudo sugerir el origen: {origenSugerencia.rejection.message}
                    </p>
                  )
                )}
                {data?.almacenes_origen_truncado && (
                  <TruncatedNotice>
                    Se muestran los primeros {almacenesOrigen.length} almacenes de salida.
                  </TruncatedNotice>
                )}
              </div>

              <div>
                <form.Field name="almacen_destino">
                  {(field) => (
                    <FormSelect
                      label="Almacén destino"
                      name={field.name}
                      value={field.state.value}
                      disabled={destinoOptions.length === 0}
                      onChange={(event) => {
                        const next = Number(event.target.value);
                        field.handleChange(Number.isNaN(next) ? 0 : next);
                        destinoOrigen.current =
                          form.getFieldValue("pedido") > 0
                            ? "manual"
                            : "previo";
                        clearError("almacen_destino");
                      }}
                      onBlur={field.handleBlur}
                      error={getError("almacen_destino")}
                    >
                      <option value="0" disabled>
                        Seleccionar almacén destino...
                      </option>
                      {opcionesProgramadas.length > 0 && (
                        <optgroup label="Programados para este pedido">
                          {opcionesProgramadas.map((a) => (
                            <option key={a.id} value={a.id} className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white">
                              {a.nombre}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {(opcionesProgramadas.length > 0 ? (
                        <optgroup label="Otros almacenes">
                          {otrasOpciones.map((a) => (
                            <option key={a.id} value={a.id} className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white">
                              {a.nombre}
                            </option>
                          ))}
                        </optgroup>
                      ) : (
                        otrasOpciones.map((a) => (
                          <option key={a.id} value={a.id} className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white">
                            {a.nombre}
                          </option>
                        ))
                      ))}
                    </FormSelect>
                  )}
                </form.Field>
                {/* Cuelga de la MISMA condición que el `disabled` de arriba: si
                    solo se mostrara con pedido elegido, el caso "todos los
                    almacenes de entrada son el propio origen" dejaría el campo
                    en gris sin decir por qué, y sin forma de avanzar. */}
                {destinoOptions.length === 0 && (
                  <p className="mt-1.5 ml-1 text-xs text-amber-600 dark:text-amber-400">
                    {selectedPedido
                      ? "No hay almacenes de entrada en la sucursal de este pedido."
                      : "No hay almacenes de entrada distintos del almacén de origen."}
                  </p>
                )}
                {data?.almacenes_destino_truncado && (
                  <TruncatedNotice>
                    Se muestran los primeros {almacenesDestino.length} almacenes de entrada.
                  </TruncatedNotice>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <form.Field name="tipo">
                {(field) => (
                  <FormSelect
                    label="Tipo de surtido"
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(
                        event.target.value as (typeof PICKING_TIPOS)[number],
                      );
                      clearError("tipo");
                    }}
                    onBlur={field.handleBlur}
                    error={getError("tipo")}
                  >
                    {PICKING_TIPOS.map((value) => (
                      <option
                        key={value}
                        value={value}
                        className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white"
                      >
                        {TIPO_LABELS[value]}
                      </option>
                    ))}
                  </FormSelect>
                )}
              </form.Field>
            </div>

            {!notaAbierta ? (
              <button
                type="button"
                onClick={() => setNotaAbierta(true)}
                className="text-xs font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer"
              >
                + Agregar nota
              </button>
            ) : (
              <form.Field name="observaciones">
                {(field) => (
                  <FormTextarea
                    label="Observaciones (opcional)"
                    placeholder="Notas del surtido"
                    rows={2}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearError("observaciones");
                    }}
                    onBlur={field.handleBlur}
                    error={getError("observaciones")}
                  />
                )}
              </form.Field>
            )}
          </div>
        </section>

        <div className="flex items-center justify-end gap-3 pt-1">
          <FormSubmitButton
            isPending={false}
            disabled={!canAdvance || Boolean(blockedBy)}
            aria-describedby={blockedBy}
          >
            Continuar a surtir tallas
          </FormSubmitButton>
        </div>
      </form>

      <PickingPedidoPickerDialog
        open={isPedidoPickerOpen}
        onOpenChange={setIsPedidoPickerOpen}
        selected={pedidoSelection.row}
        onSelect={handlePedidoSelect}
      />

      {isOrderDetailOpen && selectedPedido && (
        <PickingOrderDetailDialog
          order={selectedPedido}
          open={true}
          onOpenChange={setIsOrderDetailOpen}
        />
      )}
    </>
  );
}

/**
 * Aviso de que el backend recortó un catálogo del Paso 1 (`*_truncado`,
 * EC-987). Estas listas no tienen búsqueda en el servidor: el selector solo
 * ofrece lo que llegó.
 */
function TruncatedNotice({ children }: { children: ReactNode }) {
  return (
    <p className="mt-1.5 ml-1 text-[11px] text-slate-500 dark:text-slate-400">{children}</p>
  );
}
