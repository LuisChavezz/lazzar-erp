"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import { useForm, useStore } from "@tanstack/react-form";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import {
  FINANCE_READ_PERMISSION,
  FINANCE_READ_REASONS,
  financeSectionReadPermissions,
} from "@/src/constants/financePermissions";
import { financeReadBlockReason, getFinanceReadState } from "@/src/utils/financeRead";
import { useLineItemsFormErrors } from "@/src/hooks/useLineItemsFormErrors";
import type { PrecheckError } from "@/src/hooks/useMutationLock";
import { useLostResponseCheck } from "@/src/hooks/useLostResponseCheck";
import { runWithSubmitLock } from "@/src/utils/actionLocks";
import { isActionOutcomeUnknown, isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import { useAccountingCustomers } from "@/src/features/accounting-customers/hooks/useAccountingCustomers";
import type { AccountingCustomer } from "@/src/features/accounting-customers/interfaces/accounting-customer.interface";
import { useBankAccounts } from "@/src/features/bank-accounts/hooks/useBankAccounts";
import type { CuentaPorCobrar } from "@/src/features/accounts-receivable/interfaces/accounts-receivable.interface";
import type { SucursalLock } from "@/src/features/branches/utils/sucursalLock";
import {
  CobroDraftFormSchema,
  CobroFormSchema,
  createEmptyCobroForm,
  type CobroFormValues,
  type CobroLineFormValues,
} from "../schemas/createCobro.schema";
import type { Cobro, CobroEstatus } from "../interfaces/collection.interface";
import { useCobrableCxcs } from "./useCobrableCxcs";
import { getCxcApplyBlockReason, summarizeApplyBlockReasons } from "../utils/cxcCobroEligibility";
import { cobroLinesSucursalLock } from "../utils/cobroWizard";
import { buildCobroPayload } from "../services/actions";
import { rereadCobroAfterLostResponse } from "./cobroQueryCache";
import { CobroStaleError } from "./requireUnchangedCobro";
import {
  parseCreateCobroError,
  useSaveCobro,
  type CobroPendingCreate,
  type ParsedCobroError,
} from "./useSaveCobro";
import {
  COBRO_DRAFT_INACTIVE_ACCOUNT_MESSAGE,
  COBRO_DRAFT_INACTIVE_CLIENT_MESSAGE,
  COBRO_DRAFT_NOT_DRAFT_NOTE,
  getBlockedCatalogDraftLabels,
} from "../utils/cobroDraft";
import { pickSingleBankAccountId } from "@/src/features/bank-accounts/utils/singleBankAccount";
import { useLateFieldDefault } from "@/src/hooks/useLateFieldDefault";

/** Etiqueta de un cliente en el selector y en el campo una vez elegido. */
export const customerLabel = (customer: Pick<AccountingCustomer, "razon_social" | "nombre">) =>
  customer.razon_social || customer.nombre;

/**
 * Borrador a editar: su id y los valores con que arranca el formulario (ver
 * `cobroToFormValues`). Sin él, el formulario es un alta.
 */
export interface CobroDraftSeed {
  id: number;
  /** `updated_at` de la MISMA lectura que llenó `values` (ver `requireUnchangedCobro`). */
  updatedAt: string;
  values: CobroFormValues;
  /**
   * Nombre del cliente del borrador (`cliente_nombre`): el catálogo solo trae
   * clientes activos, así que si el suyo se desactivó es la única etiqueta.
   */
  clienteNombre: string;
  /**
   * Cuenta bancaria del borrador (`cobroBankAccountLabel`): su etiqueta cuando
   * el catálogo de cuentas no se puede leer (EC-734).
   */
  cuentaBancariaLabel: string;
  /**
   * Sucursal GUARDADA del borrador (`cobro.sucursal`, con su nombre), o `null`.
   * Solo es el respaldo del candado de sucursal mientras no llegan las CxC de
   * sus líneas (`cobroLinesSucursalLock`).
   */
  sucursal: SucursalLock | null;
}

/**
 * Alta desde el asistente (`CobroCreateDialog`): el cliente y las CxC VIGENTES
 * que eligió el Paso 1, todas en una moneda. Sin CxC es un borrador vacío
 * ("Continuar sin facturas"): solo se puede guardar como borrador.
 */
export interface CobroCreateSeed {
  cliente: number;
  /** Etiqueta del cliente (el campo es de solo lectura en el Paso 2). */
  clienteLabel: string;
  cuentas: CuentaPorCobrar[];
}

/** Con qué estatus se envía: guardar borrador o registrar/aplicar. */
interface CobroSubmitMeta {
  estatus: Extract<CobroEstatus, "Borrador" | "Aplicado">;
  /**
   * `withFreshSaldos` del render que envía. Viaja como meta porque depende de
   * los saldos vigentes, que se consultan DESPUÉS de `useForm` (ver la
   * convención de CLAUDE.md, EC-701). `null` solo en el meta por defecto.
   */
  withFreshSaldos: ((values: CobroFormValues) => CobroFormValues) | null;
  /**
   * `lineApplyBlockReason` del render que envía (EC-928), por la misma razón:
   * lee las CxC vigentes. Solo cuenta al aplicar; un borrador no lo consulta.
   */
  lineApplyBlockReason: ((line: Pick<CobroLineFormValues, "cxc">) => string | null) | null;
}

/** Siembra una línea a partir de la CxC elegida en el selector. */
const lineFromCuentaPorCobrar = (cuenta: CuentaPorCobrar): CobroLineFormValues => ({
  cxc: cuenta.id,
  saldo: cuenta.saldo,
  moneda_id: cuenta.moneda_id,
  moneda_codigo: cuenta.moneda_codigo,
  factura_folio: cuenta.factura_folio || `CxC #${cuenta.id}`,
  // Arranca en el SALDO COMPLETO (el caso normal); editable para abonos parciales.
  importe_aplicado: cuenta.saldo,
  observaciones: "",
});

/**
 * Formulario de cobros: alta (sin `draft`) o edición de un borrador (`draft`).
 *
 * Dos envíos, con su schema cada uno: "Guardar borrador" (`CobroDraftFormSchema`,
 * cabecera mínima y líneas opcionales) y registrar/aplicar (`CobroFormSchema`,
 * las reglas que el backend aplica en `aplicar_cobro`). En edición siempre viaja
 * el cobro completo por PATCH (`updateCobro`), y el cliente queda bloqueado
 * mientras haya líneas: cambiarlo exige quitarlas primero.
 */
/**
 * `submitLockRef` es el ÚNICO candado del guardado y es del diálogo: se toma
 * de forma SÍNCRONA al empezar `handleFormSubmit`/`handleSaveDraft` (antes de
 * la validación asíncrona de TanStack Form, que retrasa la mutación) y se
 * suelta cuando el envío termina, también si la validación falla. Con él se
 * ignoran el segundo clic o Enter, "Cancelar"/"Limpiar" y el cierre del diálogo
 * (Cerrar, X, Esc).
 */
export function useCreateCobroForm({
  onSuccess,
  draft,
  create,
  submitLockRef,
  pendingCreate,
}: {
  onSuccess?: () => void;
  draft?: CobroDraftSeed;
  /** Alta desde el asistente: el cliente y las CxC del Paso 1 (ver `CobroCreateSeed`). */
  create?: CobroCreateSeed;
  submitLockRef: RefObject<boolean>;
  /**
   * El alta pendiente de la LISTA (`useCobroPendingCreate`, EC-1030): vive fuera
   * del diálogo, así que ni regresar al Paso 1 ni cerrar y volver a abrir la
   * borran. La edición de un borrador no la usa.
   */
  pendingCreate?: CobroPendingCreate;
}) {
  const isEdit = draft !== undefined;
  // Moneda (id) de las facturas del Paso 1; `null` sin facturas (borrador vacío).
  const seedMonedaId = create?.cuentas[0]?.moneda_id ?? null;
  // ── Permisos de lectura de los catálogos (EC-734) ─────────────────────────
  // Los dos catálogos son de OTRA sección: clientes de contabilidad (su
  // subcódigo o `R-CONTABILIDAD`) y cuentas bancarias (solo `R-CONTABILIDAD`).
  // Sin el permiso no se piden (el backend respondería 403) y su selector queda
  // deshabilitado con el motivo; mientras la sesión carga, se espera.
  const { data: session, status: sessionStatus } = useSession();
  const customersRead = getFinanceReadState(
    session?.user,
    sessionStatus,
    financeSectionReadPermissions("accountingCustomers"),
  );
  const bankAccountsRead = getFinanceReadState(session?.user, sessionStatus, FINANCE_READ_PERMISSION);
  const canReadCustomers = customersRead.canRead;
  const canReadBankAccounts = bankAccountsRead.canRead;
  const customersBlockReason = financeReadBlockReason(customersRead, FINANCE_READ_REASONS.accountingCustomers);
  const bankAccountsBlockReason = financeReadBlockReason(bankAccountsRead, FINANCE_READ_REASONS.bankAccounts);

  // ── Catálogos ─────────────────────────────────────────────────────────────
  // Solo cuenta "falló la PRIMERA carga": un refetch fallido con datos en caché
  // no debe tirar el formulario y las líneas ya capturadas. Clientes ya lo
  // expone así (`isInitialError`, `useGuardedQuery`); cuentas bancarias todavía
  // expone el `isError` crudo y se reduce aquí.
  const {
    customers,
    hasLoaded: hasLoadedCustomers,
    isLoading: isLoadingCustomers,
    isInitialError: isInitialErrorCustomers,
    refetch: refetchCustomers,
  } = useAccountingCustomers({ enabled: canReadCustomers });

  // Al editar, el catálogo de clientes se vuelve a pedir al montar: el caché
  // (15 min) puede no traer un cliente creado después en otra pestaña, y faltar
  // en él es lo que marca al cliente del borrador como inactivo. Hasta que esa
  // lectura fresca termine bien no se marca ni se bloquea nada por esa causa. El
  // alta conserva el caché.
  const [customersRefreshed, setCustomersRefreshed] = useState(!isEdit);
  useEffect(() => {
    // `refetch` ignora `enabled`: sin permiso no se relee.
    if (!isEdit || !canReadCustomers) return;
    let cancelled = false;
    void refetchCustomers().then((result) => {
      if (!cancelled && result.isSuccess) setCustomersRefreshed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [isEdit, canReadCustomers, refetchCustomers]);
  const {
    bankAccounts,
    hasLoaded: hasLoadedBankAccounts,
    isLoading: isLoadingBankAccounts,
    isError: isErrorBankAccounts,
  } = useBankAccounts({ enabled: canReadBankAccounts });

  const isLoadingFormData =
    customersRead.isSessionLoading || isLoadingCustomers || isLoadingBankAccounts;
  const isErrorFormData =
    isInitialErrorCustomers || (isErrorBankAccounts && !hasLoadedBankAccounts);

  // `clientes-contabilidad/` ya devuelve solo activos; se filtra de nuevo por si acaso.
  const activeCustomers = customers.filter((customer) => customer.activo);

  // Al editar, si el cliente del borrador no está entre los activos del catálogo
  // FRESCO, se desactivó (el endpoint solo devuelve activos de la empresa): se
  // agrega a la lista marcado "(inactivo)" para no perder la selección; guardar
  // o aplicar queda bloqueado (ver `isClienteInactivo`). Mientras el catálogo se
  // relee, si falta se muestra con su nombre, sin marcarlo ni bloquear. Los
  // demás inactivos siguen ocultos.
  const draftClienteId = draft?.values.cliente;
  const missingDraftCustomer: AccountingCustomer | null =
    draft && draftClienteId && hasLoadedCustomers && !activeCustomers.some((c) => c.id === draftClienteId)
      ? {
          id: draftClienteId,
          nombre: draft.clienteNombre,
          razon_social: customersRefreshed ? `${draft.clienteNombre} (inactivo)` : draft.clienteNombre,
          rfc: "",
          correo: "",
          telefono: "",
          ciudad: "",
          estado: "",
          activo: false,
          celular: null,
        }
      : null;
  const inactiveDraftCustomer = customersRefreshed ? missingDraftCustomer : null;
  const selectableCustomers = missingDraftCustomer ? [missingDraftCustomer, ...activeCustomers] : activeCustomers;

  // Solo cuentas ACTIVAS: el backend rechaza una inactiva en `cuenta_bancaria`.
  // Excepción: al editar un borrador, SU cuenta sigue en la lista aunque se haya
  // desactivado, marcada "(inactiva)", para no perder la selección ni sus líneas;
  // guardar o aplicar queda bloqueado hasta elegir una activa (ver
  // `isCuentaInactiva`). Las demás inactivas siguen ocultas.
  const draftCuentaId = draft?.values.cuenta_bancaria;
  const activeBankAccounts = bankAccounts.filter((account) => account.activo);
  // En el alta con facturas, además, solo las de su moneda (por id): el backend
  // exige que coincidan al aplicar (nucleo-erp#1549).
  const selectableBankAccounts = bankAccounts.filter(
    (account) =>
      (account.activo || (draftCuentaId !== undefined && account.id === draftCuentaId)) &&
      (seedMonedaId === null || account.moneda === seedMonedaId),
  );
  // Cuenta preseleccionada en el alta con facturas (EC-1069): la ÚNICA activa en
  // su moneda, si la hay. Sin facturas (borrador vacío) la cuenta es la que fija
  // la moneda, así que no hay ninguna que elegir; al editar manda la guardada.
  const singleBankAccountId = isEdit ? null : pickSingleBankAccountId(bankAccounts, seedMonedaId);
  const singleBankAccount = bankAccounts.find((account) => account.id === singleBankAccountId) ?? null;
  // Hay cuentas activas, pero ninguna en la moneda de las facturas del Paso 1.
  const noMatchingAccount =
    seedMonedaId !== null && activeBankAccounts.length > 0 && selectableBankAccounts.length === 0;
  // Sin permiso para un catálogo, el borrador conserva a la vista su cliente y su
  // cuenta (de solo lectura): el selector está deshabilitado y no se consulta.
  const draftLabels = getBlockedCatalogDraftLabels(draft, {
    customers: customersBlockReason !== null,
    bankAccounts: bankAccountsBlockReason !== null,
  });
  const catalogBankAccountOptions = selectableBankAccounts.map((account) => ({
    value: account.id,
    label:
      [account.alias, account.banco_nombre, account.moneda_codigo].filter(Boolean).join(" · ") +
      (account.activo ? "" : " (inactiva)"),
  }));
  const bankAccountOptions = draftLabels.bankAccountOption
    ? [draftLabels.bankAccountOption]
    : catalogBankAccountOptions;

  // Solo en el alta: un borrador ya trae su cliente y su cuenta, y debe poder
  // abrirse (y mostrar por qué no se guarda) aunque ya no haya activos.
  const missingItems: string[] = [];
  // Un catálogo sin permiso no "falta": su selector ya dice por qué no se usa.
  // En el asistente el cliente ya se eligió en el Paso 1.
  if (!isEdit && !create && canReadCustomers && activeCustomers.length === 0) missingItems.push("Clientes activos");
  if (!isEdit && canReadBankAccounts && activeBankAccounts.length === 0) {
    missingItems.push("Cuentas bancarias activas");
  }

  /** Código de moneda de una cuenta del catálogo (`null` si no se resuelve). */
  const monedaOf = (cuentaId: number): string | null =>
    bankAccounts.find((account) => account.id === cuentaId)?.moneda_codigo || null;
  /** Id de la moneda de una cuenta del catálogo (`null` si no se resuelve): con él se compara. */
  const monedaIdOf = (cuentaId: number): number | null =>
    bankAccounts.find((account) => account.id === cuentaId)?.moneda ?? null;

  // ── Estado de UI ──────────────────────────────────────────────────────────
  // Errores de cabecera y de línea, y el banner de "todo o nada" (helper
  // compartido con el alta de pagos).
  const {
    getError,
    clearError,
    resetLineErrors,
    applyValidationIssues,
    applyServerError,
    clearErrors,
    serverBanner,
    setServerBanner,
  } = useLineItemsFormErrors({
    linesKey: "cobro_detalles",
    totalField: "total_cobrado",
    bannerPrefix: isEdit ? "No se guardó ningún cambio del cobro." : "No se registró ningún cobro.",
  });
  // Envío en curso y cuál de los dos botones lo disparó (para su texto).
  const [submittingEstatus, setSubmittingEstatus] = useState<CobroSubmitMeta["estatus"] | null>(null);

  // Claves estables por línea, para que borrar una intermedia no reutilice el
  // estado local de otra. Las líneas del borrador arrancan con las suyas.
  // Valores con que arranca (y a los que regresa "Limpiar" en el alta).
  const initialValues = (): CobroFormValues =>
    draft?.values ??
    (create
      ? {
          ...createEmptyCobroForm(),
          cliente: create.cliente,
          cobro_detalles: create.cuentas.map(lineFromCuentaPorCobrar),
          // Con la cuenta preseleccionada ya cargada, se arranca (y "Limpiar"
          // vuelve) con ella y su moneda, como si se hubiera elegido.
          ...(singleBankAccount
            ? {
                cuenta_bancaria: singleBankAccount.id,
                moneda: singleBankAccount.moneda_codigo || null,
                moneda_id: singleBankAccount.moneda,
              }
            : {}),
        }
      : createEmptyCobroForm());
  const [defaultValues] = useState(initialValues);
  const initialLineCount = defaultValues.cobro_detalles.length;
  const lineKeyCounter = useRef(initialLineCount);
  const [lineKeys, setLineKeys] = useState<number[]>(() => Array.from({ length: initialLineCount }, (_, i) => i));

  // Sin respuesta, no se puede volver a enviar hasta releer cobros y CxC.
  const queryClient = useQueryClient();
  // (Solo la edición: un PATCH repetido no duplica nada.)
  const lostResponse = useLostResponseCheck();
  // El alta, en cambio, queda PENDIENTE en la lista (`pendingCreate`) y no se
  // captura otra hasta "Reintentar envío" (misma clave, mismo cuerpo; EC-1030).
  // Es obligatoria en el alta: una propia del paso se borraría al cerrar.
  if (!isEdit && !pendingCreate) {
    throw new Error("El alta de cobro necesita el envío pendiente de la lista (useCobroPendingCreate).");
  }
  /** No se puede enviar: alta pendiente o edición sin respuesta sin releer. */
  const isLostBlocked = isEdit ? lostResponse.isBlocked : (pendingCreate?.isBlocked ?? false);

  // Sin confirmar el resultado, el banner no puede decir que no se guardó nada.
  // En el alta lo explica el aviso del envío pendiente (`PendingCreateNotice`).
  const handleServerError = (parsed: ParsedCobroError) => {
    if (parsed.unconfirmed) setServerBanner(isEdit ? (parsed.formError ?? null) : null);
    else applyServerError(parsed);
  };
  // El borrador ya no es el que llenó el formulario (EC-1177): no se vuelve a
  // enviar hasta cerrarlo y reabrirlo. Lo capturado sigue a la vista.
  const [staleNote, setStaleNote] = useState<string | null>(null);
  const handleNotSent = (error: PrecheckError) => {
    if (error instanceof CobroStaleError) setStaleNote(error.note);
    // Sin "No se guardó": un envío anterior sin respuesta sí pudo guardarse.
    else setServerBanner(`No se envió ningún cambio. ${error.message}`);
  };
  const { mutateAsync: saveCobroMutation, isPending: isSaving } = useSaveCobro(draft, {
    onServerError: handleServerError,
    onNotSent: handleNotSent,
  });

  // Errores `cobro_detalles.<i>._form` que puso el bloqueo de aplicar (EC-928),
  // con su texto: se quitan solos cuando la línea vuelve a admitir el cobro (ver
  // el efecto junto a `lineApplyBlockReason`). Cualquier otro error de la línea
  // (de saldo, del backend) no está aquí y no se toca.
  const applyGateErrorsRef = useRef(new Map<string, string>());

  // ── Formulario ────────────────────────────────────────────────────────────
  const form = useForm({
    defaultValues,
    // Enter y el botón principal registran/aplican; "Guardar borrador" pasa el suyo.
    // Por defecto NO envía: un envío que no pase los saldos vigentes (cualquier
    // otra vía que `handleFormSubmit`/`handleSaveDraft`) no puede validarlos.
    onSubmitMeta: { estatus: "Aplicado", withFreshSaldos: null, lineApplyBlockReason: null } as CobroSubmitMeta,
    onSubmit: async ({ value, meta }) => {
      if (!meta.withFreshSaldos) return;
      setServerBanner(null);
      // Los botones ya están deshabilitados; esto cubre un envío por Enter, con
      // el mismo aviso como error del campo.
      const blockers: { path: string[]; message: string }[] = [];
      if (inactiveDraftCustomer && value.cliente === inactiveDraftCustomer.id) {
        blockers.push({ path: ["cliente"], message: COBRO_DRAFT_INACTIVE_CLIENT_MESSAGE });
      }
      if (bankAccounts.find((account) => account.id === value.cuenta_bancaria)?.activo === false) {
        blockers.push({ path: ["cuenta_bancaria"], message: COBRO_DRAFT_INACTIVE_ACCOUNT_MESSAGE });
      }
      // Aplicar con una línea cuyo CFDI ya no lo admite (EC-928): el backend lo
      // rechazaría con `400 cobro_detalles`. Guardar el borrador sí procede.
      if (meta.estatus === "Aplicado" && meta.lineApplyBlockReason) {
        value.cobro_detalles.forEach((line, index) => {
          const reason = meta.lineApplyBlockReason?.(line) ?? null;
          if (reason) blockers.push({ path: ["cobro_detalles", String(index), "_form"], message: reason });
        });
      }
      if (blockers.length > 0) {
        applyValidationIssues(blockers);
        applyGateErrorsRef.current = new Map(
          blockers
            .filter((blocker) => blocker.path[0] === "cobro_detalles")
            .map((blocker) => [blocker.path.join("."), blocker.message]),
        );
        return;
      }
      // La moneda sale de la cuenta elegida; la sembrada solo cubre un catálogo
      // que aún no la resolvía.
      const current = {
        ...value,
        moneda: monedaOf(value.cuenta_bancaria) ?? value.moneda,
        moneda_id: monedaIdOf(value.cuenta_bancaria) ?? value.moneda_id,
      };

      // El techo de cada línea es su saldo VIGENTE, no el que traía al
      // agregarse (ver `saldoFor`). Un borrador no lo valida: el saldo se
      // revisa al aplicar.
      const schema = meta.estatus === "Borrador" ? CobroDraftFormSchema : CobroFormSchema;
      const parsed = schema.safeParse(meta.withFreshSaldos(current));
      if (!parsed.success) {
        applyValidationIssues(parsed.error.issues);
        return;
      }
      clearErrors();
      const payload = buildCobroPayload(parsed.data, meta.estatus);
      const lines = parsed.data.cobro_detalles;
      // Alta: la clave y el cuerpo se fijan AQUÍ, una sola vez, y un reintento
      // manda exactamente los mismos bytes. Con un alta pendiente no hay otra.
      const submission = isEdit ? undefined : pendingCreate?.begin(payload, lines);
      if (submission === null) return;
      setSubmittingEstatus(meta.estatus);

      try {
        await saveCobroMutation({ payload, lines, submission });
        if (!isEdit) pendingCreate?.clear();
        // eslint-disable-next-line @typescript-eslint/no-use-before-define -- resetAll usa form (declarado abajo); binding no primitivo, ver CLAUDE.md (EC-701)
        if (!isEdit) resetAll();
        onSuccess?.();
      } catch (error) {
        // Ya repartido en `handleServerError` y avisado por toast; se captura
        // para que el rechazo no escape del `void form.handleSubmit()`. En el
        // alta, sin respuesta el envío queda pendiente; cualquier otro error no
        // consumió la clave y el siguiente envío lleva una nueva. En la edición,
        // sin respuesta el envío sigue ocupado hasta que termina la relectura.
        if (!isEdit) {
          if (isCreateOutcomeUnknown(error)) pendingCreate?.markLost();
          else pendingCreate?.clear();
        } else if (isActionOutcomeUnknown(error)) {
          const account = bankAccounts.find((item) => item.id === parsed.data.cuenta_bancaria);
          await lostResponse.check(async () => {
            await rereadCobroAfterLostResponse(queryClient, {
              cobroId: draft?.id,
              cliente: parsed.data.cliente,
              monedaId: account?.moneda,
            });
            // El envío sí lo aplicó: se dice ya. Con sus saldos en 0, un reintento
            // se quedaría en "el importe excede el saldo", sin llegar a la lectura previa.
            const reread = queryClient
              .getQueryData<Cobro[]>(["cobros", "list", {}])
              ?.find((cobro) => cobro.id === draft?.id);
            if (reread && reread.estatus !== "Borrador") setStaleNote(COBRO_DRAFT_NOT_DRAFT_NOTE);
          });
        }
      } finally {
        setSubmittingEstatus(null);
      }
    },
  });

  const isPending = submittingEstatus !== null || isSaving;

  // ── Saldos vigentes de las líneas ─────────────────────────────────────────
  // Las líneas se siembran con el saldo que trajo el selector, pero ese saldo
  // puede cambiar (otro cobro sobre la misma CxC). Esta consulta es la MISMA que
  // la del selector y se refresca al montarse y tras cualquier error de saldo
  // (`useCreateCobro` invalida las CxC): la línea muestra y valida contra el
  // saldo vigente sin tocar el importe que el usuario tecleó.
  const cliente = useStore(form.store, (state) => state.values.cliente);
  const cuentaBancaria = useStore(form.store, (state) => state.values.cuenta_bancaria);
  // Moneda EFECTIVA: la de la cuenta elegida en el catálogo; la del formulario
  // solo mientras el catálogo no la resuelve (borrador abierto antes de cargar).
  const formMoneda = useStore(form.store, (state) => state.values.moneda);
  const moneda = monedaOf(cuentaBancaria) ?? formMoneda;
  const lineCount = useStore(form.store, (state) => state.values.cobro_detalles.length);
  // En edición el cliente no cambia mientras haya líneas: el backend solo revisa
  // el cliente de cada CxC al guardar líneas, y sus CxC ya son de este cliente.
  const isClienteLocked = isEdit && lineCount > 0;
  const selectedAccount = selectableBankAccounts.find((account) => account.id === cuentaBancaria);
  // La cuenta elegida es la del borrador y ya no está activa: el backend la
  // rechazaría al guardar o aplicar.
  const isCuentaInactiva = selectedAccount !== undefined && !selectedAccount.activo;
  // El cliente elegido es el del borrador y ya no está activo (ver
  // `inactiveDraftCustomer`): el backend lo rechazaría al guardar o aplicar.
  const isClienteInactivo = inactiveDraftCustomer !== null && cliente === inactiveDraftCustomer.id;
  const selectorMoneda = selectedAccount && moneda ? { id: selectedAccount.moneda, codigo: moneda } : null;
  const { byId: freshCxcs, hasLoaded: hasLoadedFreshCxcs } = useCobrableCxcs({
    clienteId: cliente,
    moneda: selectorMoneda,
  });

  /**
   * Saldo vigente de la CxC de una línea. Si la consulta ya cargó y la CxC ya no
   * aparece (`saldo_pendiente=true` solo trae saldos > 0), se liquidó: su saldo
   * es 0. Mientras no carga, el saldo con que se agregó.
   */
  const saldoFor = (line: Pick<CobroLineFormValues, "cxc" | "saldo">): string => {
    const fresh = freshCxcs.get(line.cxc);
    if (fresh) return fresh.saldo;
    return hasLoadedFreshCxcs ? "0.00" : line.saldo;
  };

  /**
   * Motivo por el que la línea impide APLICAR el cobro (EC-928), o `null`: el
   * CFDI de su factura se canceló, tiene la cancelación solicitada o un
   * timbrado pendiente. Se lee de la CxC VIGENTE (`byId`), así que aparece en
   * cuanto la consulta se refresca (al abrir el selector, tras un error de
   * guardado); sin ella, `null`, y el `400` del backend sigue de red. Guardar
   * como borrador no lo consulta.
   */
  const lineApplyBlockReason = (line: Pick<CobroLineFormValues, "cxc">): string | null => {
    const fresh = freshCxcs.get(line.cxc);
    return fresh ? getCxcApplyBlockReason(fresh) : null;
  };
  const lines = useStore(form.store, (state) => state.values.cobro_detalles);
  const applyBlockReason = summarizeApplyBlockReasons(lines.map(lineApplyBlockReason));
  // Candado de sucursal del selector de CxC del borrador (EC-874): el de sus
  // líneas actuales, no el que tenía al abrirse.
  const selectorSucursalLock = cobroLinesSucursalLock(
    lines.map((line) => line.cxc),
    freshCxcs,
    draft?.sucursal ?? null,
  );

  // El error que dejó el bloqueo de aplicar en una línea se quita en cuanto la
  // línea vuelve a admitir el cobro (p. ej. se confirmó el timbrado y la consulta
  // se refrescó). Solo ese error: si el texto ya cambió, otro lo reemplazó.
  useEffect(() => {
    const gateErrors = applyGateErrorsRef.current;
    for (const [key, message] of gateErrors) {
      const line = lines[Number(key.split(".")[1])];
      if (getError(key)?.message !== message) {
        gateErrors.delete(key);
      } else if (!line || lineApplyBlockReason(line) === null) {
        gateErrors.delete(key);
        clearError(key);
      }
    }
  });

  const withFreshSaldos = (values: CobroFormValues): CobroFormValues => ({
    ...values,
    cobro_detalles: values.cobro_detalles.map((line) => ({ ...line, saldo: saldoFor(line) })),
  });

  const resetAll = () => {
    // Valores frescos en cada limpieza (no un objeto compartido).
    form.reset(initialValues());
    setLineKeys(form.state.values.cobro_detalles.map(() => lineKeyCounter.current++));
    clearErrors();
    setServerBanner(null);
  };

  const clearLines = () => {
    form.setFieldValue("cobro_detalles", []);
    setLineKeys([]);
    resetLineErrors();
  };

  // ── Líneas ────────────────────────────────────────────────────────────────
  const addLines = (cuentas: CuentaPorCobrar[]) => {
    if (cuentas.length === 0) return;
    const newKeys = cuentas.map((cuenta) => {
      form.pushFieldValue("cobro_detalles", lineFromCuentaPorCobrar(cuenta));
      return lineKeyCounter.current++;
    });
    setLineKeys((prev) => [...prev, ...newKeys]);
    // Agregar al final no recorre índices: los errores de línea siguen válidos.
    clearError("cobro_detalles");
  };

  const removeLine = (index: number) => {
    form.removeFieldValue("cobro_detalles", index);
    setLineKeys((prev) => prev.filter((_, i) => i !== index));
    resetLineErrors();
  };

  /**
   * Cambiar de cliente VACÍA las líneas: el backend rechaza CxC de otro cliente,
   * y las del anterior ya no aplican. En edición, con líneas, no se permite (ver
   * `isClienteLocked`).
   */
  const handleClienteChange = (customer: AccountingCustomer | null) => {
    if (isClienteLocked) return;
    const nextId = customer?.id ?? 0;
    if (nextId === form.getFieldValue("cliente")) return;
    form.setFieldValue("cliente", nextId);
    clearLines();
    clearError("cliente");
  };

  /**
   * Cambiar a una cuenta de OTRA moneda (por id) vacía las líneas y el tipo de
   * cambio: la cuenta fija la moneda del cobro, y las CxC elegidas y su tipo de
   * cambio eran de la moneda anterior. Con la misma moneda (conocida) se
   * conservan. En el alta, la moneda conocida antes de elegir cuenta es la de
   * las facturas del Paso 1, y solo se ofrecen cuentas de esa moneda: elegir
   * cuenta nunca vacía las líneas.
   */
  const handleCuentaChange = (cuentaId: number) => {
    if (cuentaId === form.getFieldValue("cuenta_bancaria")) return;
    const account = selectableBankAccounts.find((item) => item.id === cuentaId);
    const previousMonedaId =
      monedaIdOf(form.getFieldValue("cuenta_bancaria")) ?? form.getFieldValue("moneda_id") ?? seedMonedaId;
    const nextMonedaId = account?.moneda ?? null;
    form.setFieldValue("cuenta_bancaria", cuentaId);
    form.setFieldValue("moneda", account?.moneda_codigo || null);
    form.setFieldValue("moneda_id", nextMonedaId);
    clearError("cuenta_bancaria");
    if (previousMonedaId !== null && previousMonedaId === nextMonedaId) return;
    form.setFieldValue("tipo_cambio", "");
    clearError("tipo_cambio");
    clearLines();
  };

  // La cuenta preseleccionada puede llegar después de montar (el catálogo
  // carga): se coloca con el campo vacío, una vez, sin pisar una elección. Es
  // de la moneda de las facturas, así que elegirla no toca las líneas.
  useLateFieldDefault({
    defaultValue: singleBankAccountId,
    empty: 0,
    read: () => form.getFieldValue("cuenta_bancaria"),
    write: handleCuentaChange,
  });

  // ── Submit / reset ────────────────────────────────────────────────────────
  const submitWith = (estatus: CobroSubmitMeta["estatus"]) => {
    // Los botones ya están deshabilitados; cubre un envío por otra vía.
    if (isLostBlocked || staleNote !== null) return;
    void runWithSubmitLock(submitLockRef, () => form.handleSubmit({ estatus, withFreshSaldos, lineApplyBlockReason }));
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    submitWith("Aplicado");
  };

  const handleSaveDraft = () => submitWith("Borrador");

  /** ¿Hay un guardado en curso? Lectura SÍNCRONA del candado, para handlers. */
  const isSubmitLocked = () => submitLockRef.current;

  return {
    form,
    isEdit,
    noMatchingAccount,
    isPending,
    submittingEstatus,
    isClienteLocked,
    isCuentaInactiva,
    isClienteInactivo,
    moneda,
    isLoadingFormData,
    isErrorFormData,
    missingItems,
    customersBlockReason,
    bankAccountsBlockReason,
    draftCustomerLabel: draftLabels.customerLabel,
    customers: selectableCustomers,
    bankAccounts: selectableBankAccounts,
    bankAccountOptions,
    selectorMoneda,
    selectorSucursalLock,
    saldoFor,
    lineApplyBlockReason,
    applyBlockReason,
    lineKeys,
    serverBanner,
    dismissBanner: () => setServerBanner(null),
    lostResponse,
    pendingCreate,
    isLostBlocked,
    staleNote,
    /**
     * "Reintentar envío" desde este paso: un error definitivo del reenvío (un
     * `400` de saldo) se reparte en los campos y las líneas, como en el alta.
     */
    retryPendingCreate: () =>
      void pendingCreate?.retry({
        onFailed: (error, lines) => applyServerError(parseCreateCobroError(error, lines)),
      }),
    getError,
    clearError,
    addLines,
    removeLine,
    handleClienteChange,
    handleCuentaChange,
    handleFormSubmit,
    handleSaveDraft,
    handleReset: resetAll,
    isSubmitLocked,
  };
}
