import { useRef } from "react";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { AxiosError } from "axios";
import { parseLineItemsDrfError, type ParsedLineItemsError } from "@/src/utils/parseLineItemsDrfError";
import { firstDocumentIdInMessage, rewriteParsedDocumentIds } from "@/src/utils/documentIdMessages";
import { createCobro, updateCobro } from "../services/actions";
import { cobroDuplicatesNotice } from "../utils/cobroDuplicates";
import { dismissCobroGoneToast, toastCobroGone } from "../utils/cobroGoneToast";
import { cobroLabel } from "../utils/collection.utils";
import { toastWarning } from "@/src/utils/toastWarning";
import { isActionOutcomeUnknown, isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import { PrecheckError } from "@/src/hooks/useMutationLock";
import { usePendingCreate, type CreateSubmission, type PendingCreate } from "@/src/hooks/usePendingCreate";
import { pendingCreateCancelledMessage } from "@/src/utils/pendingCreateOutcome";
import { COBRO_DRAFT_INACTIVE_ACCOUNT_MESSAGE, COBRO_DRAFT_INACTIVE_CLIENT_MESSAGE } from "../utils/cobroDraft";
import { cobroDetailKey } from "./cobroDetailOptions";
import {
  COBRO_APPLY_FIELDS,
  refreshCobro,
  refreshCobroDetail,
  refreshCobroEffects,
  refreshCobroLists,
  writeCobroResult,
} from "./cobroQueryCache";
import { CobroStaleError, isCobroGoneError, requireUnchangedCobro } from "./requireUnchangedCobro";
import type { CobroCreateResponse, CreateCobroPayload } from "../interfaces/collection.interface";

/** Campos de cabecera que el backend puede señalar en un `400`. */
export type CobroHeaderErrorField =
  | "cliente"
  | "cuenta_bancaria"
  | "fecha_cobro"
  | "tipo_cambio"
  | "metodo_pago"
  | "referencia"
  | "referencia_operacion"
  | "observaciones"
  // El cuadre `|suma − total_cobrado| <= 0.01` llega en ESTA llave: es un error
  // de cabecera aunque su causa esté repartida entre las líneas.
  | "total_cobrado";

const HEADER_FIELDS: CobroHeaderErrorField[] = [
  "cliente",
  "cuenta_bancaria",
  "fecha_cobro",
  "tipo_cambio",
  "metodo_pago",
  "referencia",
  "referencia_operacion",
  "observaciones",
  "total_cobrado",
];

/**
 * Llaves del cuerpo que no corresponden a ningún campo del formulario y van al
 * banner: `estatus` / `empresa` (de `perform_create`) y las de la póliza que el
 * alta genera al aplicar con la contabilidad encendida (configuración contable
 * incompleta → 400 y no se guarda nada).
 */
const FORM_LEVEL_KEYS = [
  "detail",
  "non_field_errors",
  "estatus",
  "empresa",
  "cuenta_contable",
  "configuracion_contable",
  "sucursal",
  "poliza_detalles",
  // EC-1031: la `Idempotency-Key` no es válida o ya se usó con otros datos.
  "idempotency_key",
] as const;

/** Mensaje de DRF para un FK fuera del queryset del campo (en español o inglés). */
const DOES_NOT_EXIST_RE = /objeto no existe|does not exist/i;

/** Error de alta o edición de un cobro, normalizado (ver `ParsedLineItemsError`). */
export interface ParsedCobroError extends ParsedLineItemsError<CobroHeaderErrorField> {
  /**
   * El backend no respondió (`isActionOutcomeUnknown`; en el alta, también un
   * 5xx: `isCreateOutcomeUnknown`): el cobro pudo haberse guardado. NO se puede
   * afirmar que no se guardó nada.
   */
  unconfirmed?: boolean;
}

/** Aviso de un alta sin respuesta: repetirla podría registrar el cobro dos veces. */
export const COBRO_CREATE_UNCONFIRMED_MESSAGE =
  "No se recibió respuesta del servidor: el cobro pudo haberse registrado. Usa «Reintentar envío»: no lo registra dos veces.";

/** Lo mismo al editar: repetirla no duplica, pero el borrador pudo cambiar o aplicarse. */
export const COBRO_UPDATE_UNCONFIRMED_MESSAGE =
  "No se recibió respuesta del servidor: los cambios del cobro pudieron haberse guardado. Cierra este formulario y revisa el cobro antes de volver a intentarlo.";

/**
 * Normaliza el error de `POST /finanzas/cobros/` o de `PATCH
 * /finanzas/cobros/{id}/` con el parser compartido de documentos con líneas. Lo
 * propio de cobros:
 *  - `cobro_detalles` hecho solo de strings son errores de NEGOCIO del servicio
 *    ("Importe 60 excede saldo 50 de la CxC 15."), no de la primera línea:
 *    hablan de UNA CxC por su id y se asignan a la línea con ese `cxc` (si no
 *    se encuentra, al banner, como "Las líneas solo se editan mientras el cobro
 *    es Borrador.");
 *  - los mensajes que nombran una CxC por id se reescriben con el folio de su
 *    factura (`folioByCxc`, las líneas enviadas);
 *  - `estatus`, `empresa` y los errores de póliza van al banner.
 *
 *  - un `cliente` o `cuenta_bancaria` que "no existe" (el serializer solo
 *    acepta activos, así que un borrador cuyo cliente o cuenta se desactivó
 *    llega así) se explica con el aviso de inactivo en vez del texto de DRF;
 *  - un corte sin respuesta se marca `unconfirmed`, con su aviso (en el alta,
 *    también un 5xx: se reenvía con la misma `Idempotency-Key`).
 *
 * `cxcIds` son los `cxc` enviados, en el orden de las líneas. `isUpdate` solo
 * cambia el texto genérico.
 */
export function parseCobroError(
  error: unknown,
  cxcIds: readonly number[],
  {
    isUpdate = false,
    folioByCxc = new Map(),
  }: {
    isUpdate?: boolean;
    /**
     * Folio de la factura de cada CxC ENVIADA: los mensajes que nombran una CxC
     * por id se reescriben con él (`rewriteParsedDocumentIds`). Sin él, quedan
     * tal cual.
     */
    folioByCxc?: ReadonlyMap<number, string>;
  } = {},
): ParsedCobroError {
  if (isUpdate ? isActionOutcomeUnknown(error) : isCreateOutcomeUnknown(error)) {
    const message = isUpdate ? COBRO_UPDATE_UNCONFIRMED_MESSAGE : COBRO_CREATE_UNCONFIRMED_MESSAGE;
    return {
      unconfirmed: true,
      formError: message,
      fieldErrors: {},
      lineErrors: {},
      messages: [message],
    };
  }
  const verb = isUpdate ? "guardar" : "registrar";
  const parsed = parseLineItemsDrfError(error, {
    linesKey: "cobro_detalles",
    headerFields: HEADER_FIELDS,
    formLevelKeys: FORM_LEVEL_KEYS,
    genericMessage: `Error al ${verb} el cobro.`,
    validationMessage: `Error de validación al ${verb} el cobro.`,
    wholeArrayStringsAreUnindexed: true,
    resolveUnindexedLine: (message) => {
      const id = firstDocumentIdInMessage(message, "CxC");
      return id === null ? -1 : cxcIds.indexOf(id);
    },
  });

  // "Clave primaria inválida - objeto no existe" de DRF: el FK ya no es elegible.
  const inactiveMessages: Partial<Record<CobroHeaderErrorField, string>> = {
    cliente: COBRO_DRAFT_INACTIVE_CLIENT_MESSAGE,
    cuenta_bancaria: COBRO_DRAFT_INACTIVE_ACCOUNT_MESSAGE,
  };
  for (const [field, friendly] of Object.entries(inactiveMessages) as [CobroHeaderErrorField, string][]) {
    const raw = parsed.fieldErrors[field];
    if (raw && DOES_NOT_EXIST_RE.test(raw)) {
      parsed.fieldErrors[field] = friendly;
      parsed.messages = parsed.messages.map((message) => (message === raw ? friendly : message));
    }
  }
  return rewriteParsedDocumentIds(parsed, "CxC", folioByCxc);
}

/** Una línea ENVIADA: su CxC y el folio de su factura, para nombrarla. */
export interface SentCobroLine {
  cxc: number;
  factura_folio: string;
}

/**
 * Lo que recibe el guardado: el cuerpo y las líneas, para nombrar sus errores
 * por folio. En el alta, además, el envío (clave y cuerpo ya serializado de
 * `usePendingCreate`): es lo que viaja, no `payload`.
 */
export interface SaveCobroVariables {
  payload: CreateCobroPayload;
  lines: readonly SentCobroLine[];
  submission?: CreateSubmission;
}

/** Texto del error de un guardado, como lo muestra el toast. */
const cobroErrorText = (parsed: ParsedCobroError, isUpdate: boolean) =>
  parsed.messages.length > 0
    ? parsed.messages.join("\n")
    : parsed.formError ?? `Error al ${isUpdate ? "guardar" : "registrar"} el cobro`;

export const parseCreateCobroError = (error: unknown, lines: readonly SentCobroLine[]) =>
  parseCobroError(
    error,
    lines.map((line) => line.cxc),
    { folioByCxc: new Map(lines.map((line) => [line.cxc, line.factura_folio])) },
  );

/** Relee y avisa cómo quedó el cobro registrado, según su estatus. */
const announceCobroResult = (queryClient: QueryClient, cobro: CobroCreateResponse) => {
  const label = cobroLabel(cobro);
  if (cobro.estatus === "Borrador") {
    void refreshCobroLists(queryClient);
    toast.success(`Borrador ${label} guardado`);
    return;
  }
  void refreshCobroEffects(queryClient);
  if (cobro.estatus === "Cancelado") toast(pendingCreateCancelledMessage("cobro"), { icon: "ℹ️" });
  else toast.success(`Cobro ${label} registrado`);
};

/**
 * Lo que sigue a un `201` del alta o de su reenvío: releer y avisar. El reenvío
 * trae el cobro en su estado ACTUAL (aplicado después, cancelado…). Si se parece
 * a otros, se avisa aparte, después del resultado (`cobroDuplicatesNotice`).
 */
const announceCobroCreated = (queryClient: QueryClient, cobro: CobroCreateResponse) => {
  announceCobroResult(queryClient, cobro);
  const notice = cobroDuplicatesNotice(cobro.posibles_duplicados);
  if (notice) toastWarning(notice);
};

/** Llave del guardado: la del borrador que se edita o, en un alta, sin id. */
export const saveCobroMutationKey = (cobroId: number | null) => ["save-cobro", cobroId] as const;

/**
 * Lo que sigue a un error definitivo del guardado: si es de líneas o de saldo,
 * puede deberse a saldos que cambiaron por debajo (otro cobro sobre la misma
 * CxC), así que se vuelven a pedir las CxC para que las líneas muestren y
 * validen contra el saldo vigente; y el toast. Lo comparten el `onError` del
 * guardado y el de un reenvío (`useCobroPendingCreate`).
 */
const reportCobroSaveError = (
  queryClient: QueryClient,
  error: unknown,
  parsed: ParsedCobroError,
  isUpdate: boolean,
) => {
  const touchesLines =
    Object.keys(parsed.lineErrors).length > 0 ||
    parsed.messages.some((message) => /saldo/i.test(message)) ||
    (error instanceof AxiosError &&
      typeof error.response?.data === "object" &&
      error.response?.data !== null &&
      "cobro_detalles" in error.response.data);
  if (touchesLines) {
    queryClient.invalidateQueries({ queryKey: ["accounts-receivable"] });
  }
  toast.error(cobroErrorText(parsed, isUpdate));
};

/**
 * Mutación de alta de cobro (sin `draft`, `POST`) y de edición de un borrador
 * (`PATCH`). `onServerError` recibe el error ya normalizado.
 *
 * La edición lee el cobro antes de cada `PATCH` (`requireUnchangedCobro`,
 * EC-1177) y no lo manda si cambió desde `draft.updatedAt`, si ya no es borrador
 * o si no se pudo leer: `onNotSent` recibe el motivo. Va DENTRO de la mutación:
 * durante esa lectura el guardado ya cuenta como en curso (`useCobroWritePending`).
 * Un `404` se avisa aquí mismo (se pudo salir de Cobros) y la relectura del detalle
 * cierra los diálogos. Si no los cerró llega a `onNotSent`, y si encontró el cobro se
 * quita el aviso.
 *
 * - Un `Borrador` (alta o edición) no mueve nada: solo cambian las listas de
 *   cobros (la sección "Cobros" del detalle de CxC lee una de ellas) y, al
 *   editar, su detalle.
 * - Al aplicarse (alta `Aplicado` o PATCH con `estatus: "Aplicado"`), el cobro
 *   baja el saldo de cada CxC (y su estatus), sube el saldo de la cuenta
 *   bancaria, crea un movimiento bancario, puede generar póliza y mueve el
 *   `cobrado_pct` de la trazabilidad del pedido. Se relee todo lo que muestra
 *   esos datos (`refreshCobroEffects`).
 *
 * La respuesta no trae los folios de factura y, al editar, pueden cambiar el
 * cliente, la fecha y las líneas: no se escribe, se relee. Solo si el PATCH
 * APLICÓ el cobro se escriben antes `estatus` y `folio`, para que no siga
 * ofreciendo las acciones de un borrador si la relectura falla. Tras un error de
 * edición también se relee: un 400 puede deberse a que el cobro dejó de ser
 * Borrador en otra pestaña.
 *
 * Si la petición se corta sin respuesta, el cobro pudo guardarse: solo avisa. En
 * el alta el envío queda pendiente en `useCobroPendingCreate` hasta "Reintentar
 * envío"; en la edición, la relectura la espera el formulario
 * (`rereadCobroAfterLostResponse`, `useLostResponseCheck`). Aquí solo se cancela
 * la lectura del detalle en vuelo: salió antes de que terminara el PATCH, y quien
 * esperaba a que terminara para abrir el borrador se uniría a ella (EC-1167).
 */
export const useSaveCobro = (
  draft: { id: number; updatedAt: string } | undefined,
  {
    onServerError,
    onNotSent,
  }: {
    onServerError?: (parsed: ParsedCobroError) => void;
    onNotSent?: (error: PrecheckError) => void;
  } = {},
) => {
  const queryClient = useQueryClient();
  const cobroId = draft?.id;
  // La versión del cobro de la que parte el formulario, y su último envío sin
  // respuesta: si el backend lo guardó, ese cambio no es de otra sesión.
  const baseUpdatedAtRef = useRef(draft?.updatedAt ?? "");
  const unansweredRef = useRef<CreateCobroPayload | null>(null);

  return useMutation({
    mutationKey: saveCobroMutationKey(cobroId ?? null),
    mutationFn: async ({ payload, submission }: SaveCobroVariables) => {
      if (cobroId !== undefined) {
        baseUpdatedAtRef.current = await requireUnchangedCobro(queryClient, cobroId, {
          baseUpdatedAt: baseUpdatedAtRef.current,
          unanswered: unansweredRef.current,
        });
        return updateCobro(cobroId, payload);
      }
      // Un alta siempre lleva su envío (`useCobroPendingCreate.begin`).
      if (!submission) throw new Error("El alta de un cobro necesita su envío (clave y cuerpo).");
      return createCobro(submission);
    },
    onSuccess: async (cobro) => {
      if (cobroId === undefined) {
        announceCobroCreated(queryClient, cobro);
        return;
      }
      const label = cobroLabel(cobro);
      if (cobro.estatus === "Aplicado") {
        await writeCobroResult(queryClient, cobroId, cobro, COBRO_APPLY_FIELDS);
        void refreshCobroEffects(queryClient, cobroId);
        toast.success(`Cobro ${label} aplicado`);
      } else {
        void refreshCobro(queryClient, cobroId);
        toast.success(`Borrador ${label} guardado`);
      }
    },
    onError: (error, { payload, lines }) => {
      if (error instanceof PrecheckError && cobroId !== undefined) {
        if (isCobroGoneError(error)) {
          // Un borrador no tiene folio: su rótulo es el id.
          toastCobroGone(cobroLabel({ id: cobroId, folio: null }));
          const detailState = () => queryClient.getQueryState(cobroDetailKey(cobroId));
          const readsBefore = detailState()?.dataUpdateCount;
          void refreshCobroLists(queryClient);
          void refreshCobroDetail(queryClient, cobroId).then(() => {
            const detail = detailState();
            const wasFound = detail?.status === "success" && detail.dataUpdateCount !== readsBefore;
            if (wasFound) dismissCobroGoneToast();
            onNotSent?.(error);
          });
          return;
        }
        if (error instanceof CobroStaleError) {
          if (error.isNotDraft) void refreshCobroEffects(queryClient, cobroId);
          else void refreshCobro(queryClient, cobroId);
        }
        onNotSent?.(error);
        toast.error(error.message);
        return;
      }
      const isUpdate = cobroId !== undefined;
      const parsed = parseCobroError(
        error,
        payload.cobro_detalles.map((line) => line.cxc),
        { isUpdate, folioByCxc: new Map(lines.map((line) => [line.cxc, line.factura_folio])) },
      );
      onServerError?.(parsed);
      if (parsed.unconfirmed) {
        if (cobroId !== undefined) {
          unansweredRef.current = payload;
          void queryClient.cancelQueries({ queryKey: cobroDetailKey(cobroId), exact: true });
        }
        toast.error(parsed.messages[0]);
        return;
      }
      if (cobroId !== undefined) void refreshCobro(queryClient, cobroId);
      reportCobroSaveError(queryClient, error, parsed, isUpdate);
    },
  });
};

/**
 * El alta de cobro PENDIENTE (EC-1030, `usePendingCreate`): vive en
 * `CollectionList` y llega al asistente, así que cerrar y volver a abrir el
 * diálogo no la borra. "Reintentar envío" reenvía el mismo cuerpo con la misma
 * clave. Al perderse una respuesta y tras cada respuesta del reenvío se relee
 * todo lo que mueve un cobro; si el cobro quedó registrado, `onDone` cierra el
 * diálogo.
 */
export const useCobroPendingCreate = ({ onDone }: { onDone?: () => void } = {}) => {
  const queryClient = useQueryClient();
  return usePendingCreate<CobroCreateResponse, readonly SentCobroLine[]>({
    mutationKey: saveCobroMutationKey(null),
    documento: "cobro",
    send: createCobro,
    refresh: () => void refreshCobroEffects(queryClient),
    onCreated: (cobro) => announceCobroCreated(queryClient, cobro),
    // Como el `onError` del alta: las CxC si el error es de saldo, y el toast.
    onFailed: (error, lines) =>
      reportCobroSaveError(queryClient, error, parseCreateCobroError(error, lines), false),
    onDone,
  });
};

export type CobroPendingCreate = PendingCreate<CobroCreateResponse, readonly SentCobroLine[]>;
