"use client";

import { useRef, useState } from "react";
import { FolioLink } from "@/src/components/FolioLink";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { ChevronDownIcon } from "@/src/components/Icons";
import { EmptyLines } from "@/src/components/DetailDialogPrimitives";
import { ErrorState } from "@/src/components/ErrorState";
import { FormSelect } from "@/src/components/FormSelect";
import { StatusBadge } from "@/src/components/StatusBadge";
import { useClientNow } from "@/src/hooks/useClientNow";
import { useMutationLock } from "@/src/hooks/useMutationLock";
import { formatQuantityValue } from "@/src/utils/formatCurrency";
import { formatShortCalendarDate } from "@/src/utils/formatDate";
import { getMexicoTodayDate } from "@/src/utils/mexicoTime";
import { hasPermission } from "@/src/utils/permissions";
import { useSuppliers } from "@/src/features/suppliers/hooks/useSuppliers";
import { NEED_STATUS_CFG } from "@/src/features/pre-orders/components/PreOrderTracking";
import { PendingCreateNotice } from "@/src/components/PendingCreateNotice";
import { isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import {
  CREATE_OC_FROM_NEEDS_MUTATION_KEY,
  useCreateOcFromNeeds,
  useOcFromNeedsPendingCreate,
  usePurchaseNeedGroups,
} from "../hooks/usePurchaseNeeds";
import { createdPurchaseOrders, type CreateOcFromNeedsPayload } from "../services/actions";
import { formatUltimoCosto, showsUltimoCosto, type PurchaseNeedGroup } from "../utils/normalizeNeedGroup";
import { usePurchaseAmountsVisibility } from "@/src/features/purchase-orders/hooks/usePurchaseAmountsVisibility";
import type { PurchaseNeed } from "@/src/features/pre-orders/interfaces/pre-order.interface";
import type { PurchaseOrder } from "@/src/features/purchase-orders/interfaces/purchase-order.interface";
import { CreatedOrdersNotice } from "./CreatedOrdersNotice";

const LINK_CLASS = "font-mono text-xs font-semibold";

/** `id` del aviso del alta pendiente, para `aria-describedby` del botón que bloquea. */
const PENDING_NOTE_ID = "oc-from-needs-pending-create-note";

/**
 * Días de calendario (México) que faltan para una fecha `YYYY-MM-DD`
 * (negativo = vencida). `null` durante el prerender (`useClientNow`).
 */
function daysUntil(value: string | null, now: number | null): number | null {
  if (!value || now === null) return null;
  const today = getMexicoTodayDate(new Date(now));
  const utc = (key: string) => Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10)));
  return Math.round((utc(value.slice(0, 10)) - utc(today)) / 86_400_000);
}

/**
 * Necesidades de compra agrupadas por material: compras ve, por ejemplo,
 * "DRY OXFORD · 47 M en 6 pedidos, el más urgente para el 14 nov", elige
 * las necesidades, el proveedor y crea la orden de compra consolidada (dos si
 * mezcla materia prima y producto terminado).
 * El reparto al recibir lo hace el backend (por fecha requerida).
 */
export function PurchaseNeedsView() {
  const router = useRouter();
  const now = useClientNow();
  const { groups, hasLoaded, isInitialError, refetch, isFetching } = usePurchaseNeedGroups();
  const { suppliers, isLoading: loadingSuppliers } = useSuppliers();
  const create = useCreateOcFromNeeds();
  const submitLock = useMutationLock(CREATE_OC_FROM_NEEDS_MUTATION_KEY);
  // "Último costo" solo con permiso de importes de compras (EC-1087).
  const { canSeeAmounts } = usePurchaseAmountsVisibility();
  // Crear la OC (`desde-necesidades/`) exige `C-COMPRAS-OC`, igual que "Nueva
  // Orden"; el backend lo valida desde nucleo-erp#1353 (EC-947).
  const { data: session } = useSession();
  const canCreate = hasPermission("C-COMPRAS-OC", session?.user);

  const [open, setOpen] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [proveedor, setProveedor] = useState("");

  // Las OC de un lote mixto (EC-1163); `id` nuevo en cada alta. Queda hasta que
  // el usuario lo cierra u otro lote mixto lo reemplaza.
  const [created, setCreated] = useState<{ id: number; orders: PurchaseOrder[] } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  /**
   * Lo creado (del alta o de su reenvío): se limpia la selección. Una sola OC se
   * abre; con dos no se navega, porque abrir una escondería la otra.
   */
  const handleCreated = (orders: PurchaseOrder[]) => {
    setSelected(new Set());
    setProveedor("");
    if (orders.length > 1) {
      setCreated((current) => ({ id: (current?.id ?? 0) + 1, orders }));
      return;
    }
    router.push(`/procurement/purchase-orders/${orders[0].id}`);
  };
  const dismissCreated = () => {
    setCreated(null);
    // El botón con el foco desaparece: el foco vuelve a la vista, no al `body`.
    rootRef.current?.focus();
  };
  // Con la respuesta perdida, la OC pudo crearse (EC-1098): no se consolida
  // otra hasta "Reintentar envío", que manda el mismo cuerpo con la misma clave.
  const pendingCreate = useOcFromNeedsPendingCreate({ onCreated: handleCreated });
  const isBlocked = pendingCreate.isBlocked;
  const isBusy = create.isPending || pendingCreate.isRetrying;

  // Solo las necesidades pendientes se pueden juntar en una OC nueva.
  const pendientes = (g: PurchaseNeedGroup) => g.necesidades.filter((n) => n.estatus === "pendiente");
  // El backend ya las manda de la más urgente a la menos urgente.
  const ordered = groups;
  // Lo elegido que sigue pendiente A LA VISTA: una necesidad que ya se compró
  // (aquí o en otra sesión) desaparece al releer y no debe contar ni enviarse.
  const pendingIds = new Set(ordered.flatMap((g) => pendientes(g).map((n) => n.id)));
  const selectedIds = [...selected].filter((id) => pendingIds.has(id));
  const selectedGroups = ordered.filter((g) => pendientes(g).some((n) => selected.has(n.id)));
  const sugerido = selectedGroups.find((g) => g.proveedorHabitualId)?.proveedorHabitualId ?? null;
  const proveedorId = proveedor ? Number(proveedor) : sugerido;

  const toggleOpen = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleNeeds = (ids: number[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const submit = () => {
    if (!proveedorId || selectedIds.length === 0 || isBlocked) return;
    // Candado síncrono: `create.isPending` (el `disabled` del botón) llega un
    // render tarde y un doble clic mandaba dos POST (EC-1087).
    if (!submitLock.isIdle()) return;
    // La clave y el cuerpo se fijan AQUÍ, una sola vez: un reintento manda
    // exactamente los mismos bytes. Con un envío pendiente no hay otro.
    const payload: CreateOcFromNeedsPayload = { proveedor: proveedorId, necesidades: selectedIds };
    const submission = pendingCreate.begin(payload, null);
    if (!submission) return;
    create.mutate(submission, {
      onSuccess: (res) => {
        pendingCreate.clear();
        handleCreated(createdPurchaseOrders(res));
      },
      onError: (error) => {
        // Sin respuesta, la OC pudo crearse: el envío queda pendiente. Otro
        // error no consumió la clave y el siguiente envío lleva una nueva.
        if (isCreateOutcomeUnknown(error)) pendingCreate.markLost();
        else pendingCreate.clear();
      },
    });
  };

  if (!hasLoaded && !isInitialError) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-20 rounded-2xl bg-slate-100 dark:bg-white/5 animate-pulse" />
        ))}
      </div>
    );
  }
  if (isInitialError) {
    return (
      <ErrorState
        title="No se pudieron cargar las necesidades"
        message="Recarga la página para intentar de nuevo."
      />
    );
  }

  return (
    <div ref={rootRef} tabIndex={-1} className="space-y-4 pb-28 outline-none">
      {/* Región viva montada SIEMPRE: así el lector anuncia el aviso al aparecer.
          Vacía no se oculta (dejaría de anunciar), solo pierde su margen. */}
      <div role="status" className="empty:mb-0!">
        {created && (
          <CreatedOrdersNotice key={created.id} orders={created.orders} onDismiss={dismissCreated} />
        )}
      </div>
      {isBlocked && (
        <PendingCreateNotice
          id={PENDING_NOTE_ID}
          documento="orden de compra"
          isRetrying={pendingCreate.isRetrying}
          lastAttempt={pendingCreate.lastAttempt}
          hint={pendingCreate.hint}
          onRetry={() => void pendingCreate.retry()}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Lo que les falta a las pre-órdenes (pedidos especiales y resurtidos), juntado por material. Elige las necesidades y crea
          la orden de compra; si mezclas materia prima y producto terminado, se crean dos.
        </p>
        <button
          type="button"
          onClick={() => void refetch()}
          disabled={isFetching}
          className="rounded-xl border border-slate-200 dark:border-white/10 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer disabled:opacity-50"
        >
          {isFetching ? "Actualizando…" : "Actualizar"}
        </button>
      </div>

      {ordered.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 dark:border-white/5 bg-white dark:bg-zinc-900 p-8">
          <EmptyLines>No hay necesidades de compra. Aparecen cuando almacén confirma una pre-orden con faltantes.</EmptyLines>
        </div>
      ) : (
        <ul className="space-y-3">
          {ordered.map((g) => {
            const pend = pendientes(g);
            const pendIds = pend.map((n) => n.id);
            const allOn = pendIds.length > 0 && pendIds.every((id) => selected.has(id));
            const someOn = pendIds.some((id) => selected.has(id));
            // Con algo recién pedido (`markNeedsOrdered`), los datos del grupo aún lo
            // cuentan: "—" hasta releer, en vez de un total que ya no es cierto.
            const isOutdated = pend.length < g.necesidades.length;
            const fechaMasUrgente = isOutdated ? null : g.fechaMasUrgente;
            const dias = daysUntil(fechaMasUrgente, now);
            const isOpen = open.has(g.key);
            return (
              <li
                key={g.key}
                className={`rounded-2xl border bg-white dark:bg-zinc-900 transition-colors ${
                  someOn ? "border-sky-300 dark:border-sky-500/40" : "border-slate-200 dark:border-white/5"
                }`}
              >
                <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-sky-600 cursor-pointer"
                    aria-label={`Seleccionar las necesidades pendientes de ${g.nombre}${g.sku ? ` (SKU ${g.sku})` : ""}`}
                    checked={allOn}
                    ref={(el) => {
                      if (el) el.indeterminate = someOn && !allOn;
                    }}
                    disabled={pendIds.length === 0}
                    onChange={(e) => toggleNeeds(pendIds, e.target.checked)}
                  />
                  <div className="min-w-48 flex-1">
                    <p className="font-semibold text-slate-900 dark:text-white">{g.nombre}</p>
                    <p className="font-mono text-[11px] text-slate-400">
                      {g.codigo ?? "—"}
                      {/* La variante distingue dos filas del mismo material. */}
                      {g.sku && <span className="ml-2 text-slate-500 dark:text-slate-300">SKU {g.sku}</span>}
                    </p>
                  </div>
                  <Stat label="Total a pedir" strong>
                    {isOutdated ? "—" : `${formatQuantityValue(g.total)} ${g.unidad ?? ""}`}
                  </Stat>
                  <Stat label="Pedidos">{isOutdated ? "—" : g.pedidos}</Stat>
                  <Stat label="Más urgente">
                    <span
                      className={
                        dias !== null && dias < 0
                          ? "text-rose-600 dark:text-rose-400"
                          : dias !== null && dias <= 3
                            ? "text-amber-600 dark:text-amber-400"
                            : undefined
                      }
                    >
                      {formatShortCalendarDate(fechaMasUrgente)}
                    </span>
                  </Stat>
                  <Stat label="Existencia">{g.existencia === null ? "—" : formatQuantityValue(g.existencia)}</Stat>
                  <Stat label="En camino">{g.enTransito === null ? "—" : formatQuantityValue(g.enTransito)}</Stat>
                  <Stat label="Proveedor habitual">
                    <span className="block max-w-40 truncate" title={g.proveedorHabitualNombre ?? undefined}>
                      {g.proveedorHabitualNombre ?? "—"}
                    </span>
                  </Stat>
                  {showsUltimoCosto(canSeeAmounts, g) && (
                    <Stat label="Último costo">{formatUltimoCosto(g)}</Stat>
                  )}
                  <button
                    type="button"
                    onClick={() => toggleOpen(g.key)}
                    aria-expanded={isOpen}
                    className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
                  >
                    {isOpen ? "Ocultar" : `Ver ${g.necesidades.length}`}
                    <ChevronDownIcon className={`w-4 h-4 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                  </button>
                </div>

                {isOpen && (
                  <div className="border-t border-slate-100 dark:border-white/5 px-5 py-3">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-xs text-slate-500 dark:text-slate-400">
                          <th className="w-8 py-1.5" />
                          <th className="py-1.5 font-medium">Origen</th>
                          <th className="py-1.5 font-medium">Requerida para</th>
                          <th className="py-1.5 font-medium text-right">Cantidad</th>
                          <th className="py-1.5 font-medium pl-4">Estatus</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                        {g.necesidades.map((n) => {
                          const editable = n.estatus === "pendiente";
                          return (
                            <tr key={n.id}>
                              <td className="py-2">
                                <input
                                  type="checkbox"
                                  className="h-4 w-4 accent-sky-600 cursor-pointer disabled:cursor-not-allowed"
                                  aria-label={`Seleccionar necesidad de ${n.referencia ?? n.pedido_folio ?? n.id}`}
                                  checked={selected.has(n.id)}
                                  disabled={!editable}
                                  onChange={(e) => toggleNeeds([n.id], e.target.checked)}
                                />
                              </td>
                              <td className="py-2">
                                <PurchaseNeedPreOrdenLink need={n} />
                              </td>
                              <td className="py-2 tabular-nums text-slate-600 dark:text-slate-300">
                                {formatShortCalendarDate(n.fecha_requerida)}
                              </td>
                              <td className="py-2 text-right tabular-nums font-semibold text-slate-800 dark:text-white">
                                {formatQuantityValue(n.cantidad)} {n.unidad ?? g.unidad ?? ""}
                              </td>
                              <td className="py-2 pl-4">
                                <StatusBadge status={n.estatus ?? "pendiente"} config={NEED_STATUS_CFG} />
                                <PurchaseNeedOcLink need={n} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* Barra de acción: aparece al seleccionar */}
      {selectedIds.length > 0 && (
        <div className="fixed inset-x-4 bottom-4 z-20 mx-auto max-w-4xl rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-zinc-900 shadow-lg px-5 py-3">
          <div className="flex flex-wrap items-end gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                {selectedIds.length} {selectedIds.length === 1 ? "necesidad" : "necesidades"} de{" "}
                {selectedGroups.length} {selectedGroups.length === 1 ? "material" : "materiales"}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Se crea en borrador. Si mezclas materia prima y producto terminado, se crean dos órdenes.
              </p>
            </div>
            <div className="w-64">
              <FormSelect
                label="Proveedor"
                name="proveedor"
                className="py-2!"
                value={proveedor || (sugerido ? String(sugerido) : "")}
                disabled={loadingSuppliers || isBusy}
                onChange={(e) => setProveedor(e.target.value)}
              >
                <option value="" disabled>
                  Seleccionar proveedor…
                </option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                    {s.id === sugerido ? " (habitual)" : ""}
                  </option>
                ))}
              </FormSelect>
            </div>
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              disabled={isBusy}
              className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
            >
              Limpiar
            </button>
            {canCreate ? (
              <button
                type="button"
                onClick={submit}
                disabled={!proveedorId || isBusy || isBlocked}
                aria-describedby={isBlocked ? PENDING_NOTE_ID : undefined}
                className="rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {create.isPending ? "Creando…" : "Crear orden de compra"}
              </button>
            ) : (
              <p className="self-center text-xs text-slate-500 dark:text-slate-400">
                No tienes permiso para crear órdenes de compra.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Pre-orden de origen de una necesidad. Necesidades de compra (`R-COMPRAS`) no
 * abre Pre-órdenes (`C-PRODUCCION-OP`): sin acceso, `FolioLink` pinta texto.
 */
export function PurchaseNeedPreOrdenLink({ need }: { need: PurchaseNeed }) {
  if (!need.pre_orden) {
    return <span className="font-mono text-xs">{need.referencia ?? need.pedido_folio ?? "—"}</span>;
  }
  return (
    <FolioLink href={`/manufacturing/pre-orders/${need.pre_orden}`} className={LINK_CLASS}>
      {need.referencia ?? need.pedido_folio ?? `Pre-orden #${need.pre_orden}`}
    </FolioLink>
  );
}

/** OC generada para una necesidad; sin `R-COMPRAS-OC`, texto (`FolioLink`). */
export function PurchaseNeedOcLink({ need }: { need: PurchaseNeed }) {
  if (!need.orden_compra) return null;
  return (
    <FolioLink href={`/procurement/purchase-orders/${need.orden_compra}`} className={`${LINK_CLASS} ml-2`}>
      {need.orden_compra_folio ?? `OC #${need.orden_compra}`}
    </FolioLink>
  );
}

function Stat({ label, children, strong = false }: { label: string; children: React.ReactNode; strong?: boolean }) {
  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
      <p
        className={`tabular-nums ${strong ? "text-base font-bold text-slate-900 dark:text-white" : "text-sm text-slate-700 dark:text-slate-200"}`}
      >
        {children}
      </p>
    </div>
  );
}
