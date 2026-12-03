"use client";

import { useMemo, useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import { useForm } from "@tanstack/react-form";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import { runWithSubmitLock } from "@/src/utils/actionLocks";
import { isInitialLoadError } from "@/src/utils/isInitialLoadError";
import { isActionOutcomeUnknown } from "@/src/utils/actionOutcome";
import type { FormFieldError } from "@/src/utils/getFieldError";
import { scrollToFirstValidationError } from "@/src/utils/scrollToFirstValidationError";
import { fieldNameFromIssuePath } from "@/src/utils/fieldNameFromIssuePath";
import { useCompanyBranches } from "@/src/features/branches/hooks/useCompanyBranches";
import { useValidWorkspaceBranchId } from "@/src/features/workspace/hooks/useValidWorkspaceBranchId";
import {
  getSinSucursalMessage,
  WORKSPACE_BRANCH_LOADING_MESSAGE,
  type WorkspaceBranchDocument,
} from "@/src/features/workspace/utils/workspaceBranchMessages";
import {
  PolizaFormSchema,
  createEmptyPolizaForm,
  createEmptyPolizaLine,
  type PolizaFormValues,
} from "../schemas/poliza.schema";
import { buildPolizaPayload } from "../utils/buildPolizaPayload";
import { contabilizarPoliza, getOwnDraftIds } from "../services/actions";
import { parsePolizaError, polizaErrorToastMessage } from "../utils/parsePolizaError";
import { refreshPolizaLists, writePolizaState } from "./polizaQueryCache";
import {
  POLIZA_CREATE_NOT_SAVED_MESSAGE,
  useCreatePoliza,
  type ParsedCreatePolizaError,
} from "./useCreatePoliza";
import type { PolizaCreateRecovery } from "./usePolizaCreateRecovery";
import { useChartOfAccounts } from "@/src/features/chart-of-accounts/hooks/useChartOfAccounts";
import { useCostCenters } from "@/src/features/cost-centers/hooks/useCostCenters";
import { useSessionCompanyId } from "@/src/features/workspace/hooks/useSessionCompany";

const LINE_ERROR_PREFIX = "poliza_detalles";

/** No se pudo leer la línea base del alta (`getOwnDraftIds`): no se envió nada. */
export const POLIZA_BASELINE_FAILED_MESSAGE =
  "No se pudieron consultar tus borradores de póliza antes de guardar, así que no se envió nada. Intenta de nuevo.";

/** La sesión aún no trae el id del usuario: sin él no hay línea base por usuario. */
export const POLIZA_SESSION_LOADING_MESSAGE =
  "Cargando tu sesión. Espera un momento y vuelve a guardar.";

/** La sesión terminó de cargar sin el id del usuario. */
export const POLIZA_SESSION_USER_MISSING_MESSAGE =
  "No se pudo identificar tu usuario en la sesión, así que no se puede guardar la póliza. Recarga la página.";

/**
 * Los borradores del usuario antes del `POST`, con UN reintento: un fallo
 * pasajero no debe impedir el alta, pero si vuelve a fallar no se envía nada.
 */
const readExistingDraftIds = async (usuarioId: number): Promise<ReadonlySet<number>> => {
  try {
    return new Set(await getOwnDraftIds(usuarioId));
  } catch {
    return new Set(await getOwnDraftIds(usuarioId));
  }
};

/** La póliza en los textos del aviso compartido de sucursal. */
export const POLIZA_SUCURSAL_DOCUMENT: WorkspaceBranchDocument = {
  asignarA: "a la póliza",
  guardar: "la póliza",
};

/**
 * Detecta la ruta de un CAMPO de un movimiento (`poliza_detalles.<i>.<campo>`) y
 * captura su índice (grupo 1) y el nombre del campo (grupo 2), para derivar la
 * clave del error a nivel de línea (`poliza_detalles.<i>._form`) de esa misma
 * línea. Mismo mecanismo que `useCreditNoteForm`/`useStockTransferForm`.
 */
const LINE_FIELD_PATH_RE = new RegExp(`^${LINE_ERROR_PREFIX}\\.(\\d+)\\.(.+)$`);

/**
 * `submitLockRef` es el ÚNICO candado del envío y es del diálogo: se toma de
 * forma SÍNCRONA al enviar (`runWithSubmitLock`), antes de la validación
 * asíncrona de TanStack Form, y se suelta al terminar, con cualquier resultado.
 * Mientras está tomado no se envía otra vez, no se cambia entre guardar y
 * contabilizar, no se limpia el formulario y el diálogo no se cierra.
 *
 * `recovery` (de la lista, ver `usePolizaCreateRecovery`): lo que queda de un
 * alta sin respuesta. Sobrevive a cerrar el formulario.
 */
export function usePolizaForm({
  onSuccess,
  submitLockRef,
  recovery,
}: {
  onSuccess?: () => void;
  submitLockRef: RefObject<boolean>;
  recovery: PolizaCreateRecovery;
}) {
  const queryClient = useQueryClient();
  // Quien queda en `usuario_creacion` de la póliza (`session.user.id` es el id
  // del usuario del backend, en texto). Sin él no se guarda: la línea base y la
  // recuperación de un alta perdida se acotan SIEMPRE a este usuario. Mismo
  // trato que la sucursal: mientras carga, el envío avisa; sin él, se bloquea.
  const { data: session, status: sessionStatus } = useSession();
  const sessionUserId = Number(session?.user?.id);
  const usuarioId = Number.isInteger(sessionUserId) && sessionUserId > 0 ? sessionUserId : null;
  const isLoadingSessionUser = sessionStatus === "loading";
  const isSessionUserMissing = !isLoadingSessionUser && usuarioId === null;

  // ── Catálogos ────────────────────────────────────────────────────────────
  // Se piden al montar el CONTENIDO del diálogo (que solo se monta mientras está
  // abierto), así que la carga es bajo demanda. Los tres alimentan tanto los
  // selectores como las etiquetas de lo ya elegido en cada renglón, por eso se
  // cargan UNA vez aquí y se pasan hacia abajo en vez de que cada selector traiga
  // los suyos — mismo reparto que `useStockTransferForm`.
  // La sucursal NO se captura (EC-676, mismo criterio que RH en EC-623): es la
  // del workspace, solo si es válida entre las sucursales del usuario
  // (`useValidWorkspaceBranchId`, sin respaldo a una fija). Sin ella el
  // formulario avisa (`WorkspaceBranchNotice`) y el guardado se bloquea.
  const {
    branchId: sucursalId,
    isLoading: isLoadingWorkspaceBranch,
    isError: isErrorWorkspaceBranch,
  } = useValidWorkspaceBranchId();
  // Nombre de la sucursal para el campo de solo lectura: `mis-sucursales` (la
  // misma consulta en caché que valida el id); si no está, el id.
  const companyId = useSessionCompanyId();
  const { branches } = useCompanyBranches(companyId);
  const sucursalLabel =
    sucursalId === null
      ? ""
      : (branches.find((branch) => branch.id === sucursalId)?.nombre ??
        `Sucursal #${sucursalId}`);
  /** Sin sucursal válida (ya resuelta): el formulario avisa y no guarda. */
  const isSucursalMissing = !isLoadingWorkspaceBranch && sucursalId === null;
  // Solo cuentas que admiten un asiento DIRECTO: el filtro va al servidor. Una
  // cuenta de agrupación (`acepta_movimientos=false`, las que solo suman a sus
  // hijas) no puede recibir un cargo o un abono, y una inactiva no debe
  // ofrecerse. El backend NO impone esta regla —`PolizaDetalle.cuenta_contable`
  // acepta cualquier cuenta de la empresa—, así que este filtro es lo único que
  // lo impide.
  const {
    cuentasContables,
    hasLoaded: hasLoadedCuentas,
    isLoading: isLoadingCuentas,
    isError: isErrorCuentas,
  } = useChartOfAccounts({ acepta_movimientos: true, activo: true });
  // Solo los centros de costo ACTIVOS: el filtro va al servidor, igual que el de
  // las cuentas. Uno dado de baja sigue en el catálogo y en las pólizas que ya lo
  // usan, pero no debe ofrecerse en una captura nueva. Alimenta los DOS
  // selectores —el de la cabecera y el de cada movimiento—, que son dos campos
  // distintos del mismo catálogo (`Poliza` y `PolizaDetalle` declaran cada uno su
  // FK a `CentroCosto`): una sola entrada de caché sirve a los dos.
  const {
    centrosCosto,
    hasLoaded: hasLoadedCentros,
    isLoading: isLoadingCentros,
    isError: isErrorCentros,
  } = useCostCenters({ activo: true });

  const isLoadingFormData = isLoadingCuentas || isLoadingCentros;
  // Si CUALQUIER catálogo falla no se puede armar el formulario con selectores
  // válidos: una lista vacía por error de red se confundiría con un catálogo
  // legítimamente vacío y mandaría al usuario a "crear" datos que sí existen.
  // Cada catálogo se juzga por su propia carga INICIAL (`isInitialLoadError`):
  // un refetch fallido con datos cargados conserva el formulario y lo avisa el
  // toast del hook. No se usan las variantes `*List` (EC-1011): son el catálogo
  // completo sin filtros, y aquí el filtro va al servidor. La sucursal no
  // entra: su falta la explica `WorkspaceBranchNotice`.
  const isErrorFormData =
    isInitialLoadError(isErrorCuentas, hasLoadedCuentas) ||
    isInitialLoadError(isErrorCentros, hasLoadedCentros);

  /**
   * Prerrequisitos de captura. Sin cuentas contables que acepten movimientos no
   * hay asiento posible: es un bloqueo de CONFIGURACIÓN, no un error, y se
   * distingue del estado de error de red. Los centros de costo NO entran: son
   * opcionales en los dos niveles. La sucursal tampoco: sale del workspace y su
   * falta la avisa `WorkspaceBranchNotice`.
   */
  const missingItems = useMemo(() => {
    const items: string[] = [];
    if (cuentasContables.length === 0) {
      items.push(
        "Cuentas contables activas que acepten movimientos (catálogo contable)",
      );
    }
    return items;
  }, [cuentasContables.length]);

  // ── Estado de UI ─────────────────────────────────────────────────────────
  // Errores indexados por ruta ("tipo", "poliza_detalles.0.cargo").
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverBanner, setServerBanner] = useState<string | null>(null);
  // Cambia en CADA rechazo (aunque el mensaje sea idéntico al anterior), para que
  // la vista pueda desplazarse al banner en cada intento fallido y no solo cuando
  // el texto cambia. Mismo recurso que `useStockTransferForm`.
  const [bannerErrorTick, setBannerErrorTick] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Formulario del DOM, para llevar a la vista el primer campo inválido tras una
  // validación local fallida. Mismo cableado que `useEmployeeForm` y
  // `useCustomerForm`: la ref vive en el hook y la vista la engancha al `<form>`.
  const formRef = useRef<HTMLFormElement | null>(null);

  // Claves estables por movimiento, para que borrar uno intermedio no reutilice
  // el estado local de otro. Arranca con dos: los del formulario vacío.
  const lineKeyCounter = useRef(2);
  const [lineKeys, setLineKeys] = useState<number[]>([0, 1]);

  // ── Helpers de errores ───────────────────────────────────────────────────
  const getError = (path: string): FormFieldError | undefined =>
    errors[path] ? { message: errors[path] } : undefined;

  const clearError = (path: string) => {
    setErrors((prev) => {
      // Al limpiar el error de un CAMPO de un movimiento se limpia también el de
      // LÍNEA (`_form`): si el usuario edita el renglón lo está corrigiendo, así
      // que el aviso del backend deja de ser vigente.
      const match = LINE_FIELD_PATH_RE.exec(path);
      const lineFormKey =
        match && match[2] !== "_form"
          ? `${LINE_ERROR_PREFIX}.${match[1]}._form`
          : null;
      const keys = [path, lineFormKey].filter((key): key is string => key !== null);
      if (!keys.some((key) => key in prev)) return prev;
      const next = { ...prev };
      keys.forEach((key) => delete next[key]);
      return next;
    });
  };

  /**
   * Descarta TODOS los errores de movimiento (y el banner). Se usa al QUITAR un
   * renglón, porque el borrado recorre los índices posteriores y sus errores
   * quedarían mal atribuidos. Agregar al final no los recorre, así que `addLine`
   * no la invoca.
   */
  const resetLineErrors = () => {
    setErrors((prev) => {
      const next: Record<string, string> = {};
      for (const [key, value] of Object.entries(prev)) {
        if (!key.startsWith(LINE_ERROR_PREFIX)) next[key] = value;
      }
      return next;
    });
    setServerBanner(null);
  };

  // ── Reparto del error del backend ────────────────────────────────────────
  const handleServerError = (parsed: ParsedCreatePolizaError) => {
    // Sin confirmar el resultado, el banner no puede decir que no se registró nada.
    if (parsed.unconfirmed) {
      setServerBanner(parsed.formError ?? null);
      setBannerErrorTick((tick) => tick + 1);
      return;
    }

    const next: Record<string, string> = {};

    (Object.keys(parsed.fieldErrors) as (keyof typeof parsed.fieldErrors)[]).forEach(
      (field) => {
        const message = parsed.fieldErrors[field];
        if (message) next[field] = message;
      },
    );

    Object.entries(parsed.lineErrors).forEach(([index, fields]) => {
      Object.entries(fields).forEach(([field, message]) => {
        next[`${LINE_ERROR_PREFIX}.${index}.${field}`] = message;
      });
    });

    setErrors((prev) => ({ ...prev, ...next }));

    const hasFieldOrLine =
      Object.keys(parsed.fieldErrors).length > 0 ||
      Object.keys(parsed.lineErrors).length > 0;
    const detail =
      parsed.formError ??
      (hasFieldOrLine ? "Revisa los campos marcados." : "Intenta de nuevo.");
    // El alta es atómica (`@transaction.atomic` en `perform_create`): se le dice
    // al usuario explícitamente que NADA quedó registrado —ni la cabecera ni un
    // solo movimiento—, para que no busque una póliza a medias ni reintente
    // creyendo que duplicará algo.
    setServerBanner(`No se registró ninguna póliza. ${detail}`);
    setBannerErrorTick((tick) => tick + 1);
  };

  const { mutateAsync: createPolizaMutation, isPending: isCreating } =
    useCreatePoliza(handleServerError);

  // ── Formulario ───────────────────────────────────────────────────────────
  // `useState` con inicializador: `useForm` recibe `defaultValues` en cada
  // `update`, y un objeto nuevo por render lo tentaría a reinicializar el store
  // mientras el usuario escribe. La sucursal NO vive aquí: se agrega al validar
  // (ver `onSubmit`), así que los valores iniciales no dependen del workspace.
  // Cada `reset` usa un objeto NUEVO (`createEmptyPolizaForm()`): reusar este
  // haría que una sola instancia de `poliza_detalles` respaldara todas las
  // altas, y una escritura en sitio arrastraría movimientos a la siguiente.
  const [defaultValues] = useState<PolizaFormValues>(createEmptyPolizaForm);

  /**
   * Contabiliza la póliza RECIÉN CREADA, encadenando la acción al alta.
   *
   * Se llama a la acción directamente en vez de a `useContabilizarPoliza`
   * porque el mensaje al usuario es distinto: aquí lo importante no es solo el
   * motivo del rechazo, sino que la póliza SÍ QUEDÓ GUARDADA como borrador. El
   * toast genérico del hook diría solo la mitad. La invalidación se hace a mano,
   * que es lo único que se pierde al no usarlo. Sin respuesta, tampoco se dice
   * que no se contabilizó: pudo aplicarse. En ningún caso se repite el alta.
   *
   * Nunca es un `PATCH { estatus }`: contabilizar pasa siempre por la acción.
   */
  const contabilizarRecienCreada = async (poliza: {
    id: number;
    folio: string | null;
  }) => {
    const etiqueta = poliza.folio || `#${poliza.id}`;
    try {
      const result = await contabilizarPoliza(poliza.id);
      // La relectura del alta pudo traerla todavía como borrador.
      await writePolizaState(queryClient, poliza.id, result);
      toast.success(`Póliza ${etiqueta} registrada y contabilizada`);
    } catch (error) {
      console.error(error);
      if (isActionOutcomeUnknown(error)) {
        toast.error(
          `La póliza ${etiqueta} se guardó como Borrador, pero no se recibió respuesta al contabilizarla: no se pudo confirmar si quedó contabilizada. No la captures otra vez; revisa su estatus en el listado.`,
          { duration: 10000 },
        );
        return;
      }
      const parsed = parsePolizaError(error, "No se pudo contabilizar la póliza.");
      const motivo = polizaErrorToastMessage(
        parsed,
        "No se pudo contabilizar la póliza.",
      );
      toast.error(
        `La póliza ${etiqueta} se guardó como Borrador, pero NO se contabilizó: ${motivo}\nPuedes contabilizarla desde el listado.`,
        // Más tiempo del habitual: es un resultado PARCIAL y el usuario tiene que
        // leer las dos mitades (qué se guardó y qué no) antes de que desaparezca.
        { duration: 10000 },
      );
    } finally {
      await refreshPolizaLists(queryClient);
    }
  };

  const form = useForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      setServerBanner(null);

      // La sucursal sale del contexto, no de un campo: se revisa ANTES que el
      // resto para no hacer corregir todo el formulario y bloquear al final.
      if (isLoadingWorkspaceBranch) {
        toast.error(WORKSPACE_BRANCH_LOADING_MESSAGE, { id: "poliza-sin-sucursal" });
        return;
      }
      if (sucursalId === null) {
        toast.error(getSinSucursalMessage(isErrorWorkspaceBranch, POLIZA_SUCURSAL_DOCUMENT), {
          id: "poliza-sin-sucursal",
        });
        return;
      }
      if (isLoadingSessionUser) {
        toast.error(POLIZA_SESSION_LOADING_MESSAGE, { id: "poliza-sin-usuario" });
        return;
      }
      if (usuarioId === null) {
        toast.error(POLIZA_SESSION_USER_MISSING_MESSAGE, { id: "poliza-sin-usuario" });
        return;
      }

      const parsed = PolizaFormSchema.safeParse({ ...value, sucursal: sucursalId });
      if (!parsed.success) {
        const nextErrors: Record<string, string> = {};
        parsed.error.issues.forEach((issue) => {
          const key = issue.path.join(".");
          if (!nextErrors[key]) nextErrors[key] = issue.message;
        });
        setErrors(nextErrors);
        // Sin esto el envío fallido no produce NINGÚN cambio visible cuando el
        // campo culpable está fuera de la vista: el mensaje se pinta bajo un
        // campo que el usuario no tiene en pantalla (el caso típico es un
        // movimiento fuera de la vista del diálogo), y desde su
        // punto de vista el botón "Guardar" no hizo nada. El helper compartido
        // elige el primer control inválido por ORDEN DEL DOM —no por el orden en
        // que Zod emite los issues— y difiere el scroll un frame para que los
        // mensajes ya estén pintados.
        scrollToFirstValidationError(
          formRef.current,
          parsed.error.issues.map((issue) => fieldNameFromIssuePath(issue.path)),
        );
        return;
      }
      setErrors({});

      // El reenvío concurrente lo impide el candado del envío (`submitLockRef`).
      setIsSubmitting(true);

      const payload = buildPolizaPayload(parsed.data);
      // Línea base del alta, ANTES del `POST`: los borradores del usuario que ya
      // existen. Si el `POST` se queda sin respuesta, el borrador que dejó es uno
      // que no esté aquí (`findSubmittedDraft`); el folio no sirve para eso
      // porque lo asigna el servidor. Se reintenta una vez; si vuelve a fallar no
      // se envía: un alta perdida no se podría reconocer y el usuario podría
      // duplicarla.
      let existingDraftIds: ReadonlySet<number>;
      try {
        existingDraftIds = await readExistingDraftIds(usuarioId);
      } catch (error) {
        console.error(error);
        setServerBanner(POLIZA_BASELINE_FAILED_MESSAGE);
        setBannerErrorTick((tick) => tick + 1);
        toast.error(POLIZA_BASELINE_FAILED_MESSAGE);
        setIsSubmitting(false);
        return;
      }

      try {
        const poliza = await createPolizaMutation(payload);

        // El POST SIEMPRE crea un borrador. Si la intención era contabilizar, se
        // encadena la acción — que es la única que valida el cuadre.
        if (parsed.data.estatus_objetivo === "Contabilizada") {
          await contabilizarRecienCreada(poliza);
        } else {
          toast.success(
            `Borrador de póliza ${poliza.folio || `#${poliza.id}`} guardado`,
          );
        }

        // Valores frescos en cada limpieza: reusar un objeto memoizado haría que
        // una sola instancia de `poliza_detalles` respaldara el montaje inicial y
        // todos los `reset`, y bastaría una escritura en sitio del arreglo para
        // que la siguiente alta arrancara con los movimientos de la anterior.
        form.reset(createEmptyPolizaForm());
        setLineKeys([lineKeyCounter.current++, lineKeyCounter.current++]);
        setErrors({});
        setServerBanner(null);
        onSuccess?.();
      } catch (error) {
        // El error del ALTA ya se repartió en `handleServerError` (banner +
        // errores por campo/movimiento) y el toast salió desde la mutación. Se
        // captura aquí a propósito: sin este `catch`, el rechazo de `mutateAsync`
        // escaparía por el `void form.handleSubmit()` como unhandled rejection.
        // El fallo de `contabilizarRecienCreada` NO llega aquí: lo maneja ella y
        // no relanza, porque la póliza sí se creó y el formulario debe limpiarse.
        // Sin respuesta, el envío sigue ocupado hasta que termina la relectura.
        // Si se guardó, el aviso lo da `recovery.savedMessage`.
        if (isActionOutcomeUnknown(error)) {
          const outcome = await recovery.check(payload, { existingDraftIds, usuarioId });
          if (outcome === "saved") setServerBanner(null);
          if (outcome === "absent") setServerBanner(POLIZA_CREATE_NOT_SAVED_MESSAGE);
        }
      } finally {
        setIsSubmitting(false);
      }
    },
  });

  const isPending = isSubmitting || isCreating;

  // ── Movimientos ──────────────────────────────────────────────────────────
  const addLine = () => {
    const key = lineKeyCounter.current++;
    form.pushFieldValue("poliza_detalles", createEmptyPolizaLine());
    setLineKeys((prev) => [...prev, key]);
    // Agregar al FINAL no recorre los índices existentes, así que sus errores
    // siguen siendo válidos y se conservan a propósito. Solo se limpia el error
    // del arreglo (mínimo de movimientos, descuadre), que acaba de recalcularse.
    clearError("poliza_detalles");
  };

  const removeLine = (index: number) => {
    form.removeFieldValue("poliza_detalles", index);
    setLineKeys((prev) => prev.filter((_, i) => i !== index));
    resetLineErrors();
  };

  // ── Submit / reset ───────────────────────────────────────────────────────
  /**
   * Envía el formulario fijando primero la INTENCIÓN con la que se envía.
   *
   * Vive en los VALORES del formulario (y no como argumento del envío) porque el
   * `superRefine` del esquema aplica reglas distintas según cuál sea: a un
   * borrador no se le exige todavía cuadrar. `setFieldValue` escribe en el store
   * de forma síncrona, así que el `handleSubmit` de la línea siguiente ya lee el
   * valor nuevo. Mismo mecanismo que `submitAs` en notas de crédito.
   */
  const submitAs = (objetivo: PolizaFormValues["estatus_objetivo"]) => {
    // Con un envío en curso no se toca ni la intención: la etiqueta de pendiente
    // sigue en el botón que se pulsó. Con `isBlocked` los botones ya están
    // deshabilitados; cubre un envío por otra vía.
    if (submitLockRef.current || recovery.isBlocked) return;
    form.setFieldValue("estatus_objetivo", objetivo);
    void runWithSubmitLock(submitLockRef, () => form.handleSubmit());
  };

  /**
   * `onSubmit` nativo del `<form>`: se dispara al pulsar Enter dentro de un
   * campo. Guarda como BORRADOR, la opción inocua — contabilizar cierra un
   * asiento contable y no debe poder ocurrir por un Enter accidental; para eso
   * está su botón explícito.
   */
  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    submitAs("Borrador");
  };

  const handleReset = () => {
    if (submitLockRef.current) return;
    form.reset(createEmptyPolizaForm());
    setLineKeys([lineKeyCounter.current++, lineKeyCounter.current++]);
    setErrors({});
    setServerBanner(null);
  };

  return {
    form,
    formRef,
    isPending,
    isLoadingFormData,
    isErrorFormData,
    missingItems,
    sucursalLabel,
    isSucursalMissing,
    isSessionUserMissing,
    cuentasContables,
    centrosCosto,
    lineKeys,
    // El de un alta que sí se guardó gana, y no se descarta: explica el bloqueo.
    serverBanner: recovery.savedMessage ?? serverBanner,
    bannerErrorTick,
    dismissBanner: recovery.savedMessage ? null : () => setServerBanner(null),
    lostResponse: recovery,
    getError,
    clearError,
    addLine,
    removeLine,
    submitAs,
    handleFormSubmit,
    handleReset,
  };
}
