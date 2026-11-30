import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import { InfiniteQueryObserver, QueryClient, QueryObserver, type InfiniteData } from "@tanstack/react-query";
import {
  rfidReconciliationActions,
  rfidReconciliationLabel,
  rfidReconciliationOriginFolio,
} from "@/src/features/rfid-reconciliations/constants/rfidReconciliations";
import {
  classifyBatchError,
  epcSendError,
  matchBatchResult,
  normalizeEpc,
  readBatchPayload,
  readCreatedFeedback,
  unassignedReadReason,
} from "@/src/features/rfid-reconciliations/utils/rfidReadResult";
import {
  advanceFeedCursor,
  cursorFeedPageParams,
  drainFeedAfterCursor,
  entregarNuevas,
  RfidFeedMemory,
  nextCursorFeedMount,
  nextCursorFeedSession,
  rfidCursorScansKey,
  RFID_FEED_CURSOR_LIMIT,
  ScanOutbox,
  rfidScansQueryParams,
  withPollOutcome,
  type CursorFeedSession,
  type RfidFeedPage,
} from "@/src/features/rfid-scanner/utils/rfidScansParams";
import { estadoCatalogoLectores, rfidLectorListo } from "@/src/features/rfid-scanner/utils/rfidLectorListo";
import { agregarDetectadas, RFID_DETECTADAS_VISIBLES, registroVacio } from "@/src/features/rfid-scanner/utils/rfidDetectadas";
import { buildCreateRfidReconciliationPayload } from "@/src/features/rfid-reconciliations/utils/rfidReconciliationPayload";
import { rfidReconciliationsTable } from "@/src/features/rfid-reconciliations/constants/rfidReconciliationsTable";
import { readServerTableState, serverTableRequest } from "@/src/utils/serverTableParams";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import {
  acceptAvailability,
  isCapturing,
  nextCaptureState,
  reconciliationBalance,
  rowBalance,
  showsScanPanel,
} from "@/src/features/rfid-reconciliations/utils/rfidReconciliationBalance";
import {
  RFID_READ_RETRY_DELAYS_MS,
  RfidReadQueueCore,
  SESSION_READS_LIMIT,
} from "@/src/features/rfid-reconciliations/utils/rfidReadQueueCore";
import { rfidReadBatchMutationKey, sendRfidReadBatch } from "@/src/features/rfid-reconciliations/utils/rfidReadBatch";
import {
  applyRfidReconciliationStatus,
  detailFreshness,
  refreshAfterRfidReconciliationChange,
  refreshDetailAfterReads,
  refreshListAfterReading,
  refreshReadsFromEnd,
} from "@/src/features/rfid-reconciliations/utils/rfidReconciliationCache";
import {
  rfidReconciliationDetailQueryKey,
  rfidReconciliationReadsQueryKey,
} from "@/src/features/rfid-reconciliations/constants/rfidReconciliations";
import {
  loadLatestReads,
  loadReadsBefore,
  mergeReads,
  nextReadsEnd,
  type RfidReadsBlock,
} from "@/src/features/rfid-reconciliations/utils/rfidReadBlocks";
import type {
  RfidReadBatchResult,
  RfidReadRejectionMotivo,
  RfidReconciliationRead,
  RfidReconciliationReadLight,
  RfidRejectedReadResult,
} from "@/src/features/rfid-reconciliations/interfaces/rfid-reconciliation.interface";

/**
 * EC-961: encuadres RFID de recepción. Reglas puras de la pantalla: qué
 * acciones se ofrecen por estatus, cómo se nombra el encuadre, qué significa
 * cada respuesta de `lecturas/` y el cuerpo del alta. Corren con
 * `npm run test:unit`.
 */

const CROSS = "Esta pieza ya se leyó en el encuadre 14 de la misma orden.";
const REPEATED = "Este tag ya fue leído en este encuadre.";

/** Lectura de `creadas[]`, asignada a un renglón. `epc_leido` = el EPC si no se indica. */
const createdRead = (
  codigo_tag: string,
  metadata: RfidReconciliationReadLight["metadata"] = {},
  id = 1,
): RfidReconciliationReadLight => ({
  id,
  codigo_tag,
  epc: codigo_tag,
  orden_compra_detalle: null,
  orden_produccion_detalle: 19,
  producto_nombre: "Gorra",
  producto_variante_nombre: "Gorra - Caqui - UNI",
  metadata: { resolved: true, source: "EPC", epc_leido: codigo_tag, ...metadata },
  created_at: "2026-11-27T10:00:00-06:00",
});

const rejectedRead = (epc: string, motivo: RfidReadRejectionMotivo): RfidRejectedReadResult =>
  motivo === "en_otro_encuadre"
    ? { epc, motivo, mensaje: CROSS, encuadre: 14 }
    : { epc, motivo, mensaje: REPEATED };

const axiosError = (status: number, data: unknown) =>
  new AxiosError("error", String(status), undefined, undefined, {
    status,
    statusText: "",
    data,
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

test.describe("acciones por estatus", () => {
  test("pendiente: escanear, aceptar y cancelar", () => {
    expect(rfidReconciliationActions("PENDIENTE")).toEqual({ canScan: true, canAccept: true, canCancel: true });
  });
  test("aceptado: solo cancelar", () => {
    expect(rfidReconciliationActions("ACEPTADO")).toEqual({ canScan: false, canAccept: false, canCancel: true });
  });
  test("cancelado: nada", () => {
    expect(rfidReconciliationActions("CANCELADO")).toEqual({ canScan: false, canAccept: false, canCancel: false });
  });
});

test.describe("nombre del encuadre", () => {
  test("usa el folio de la OC o de la OP según el origen", () => {
    expect(rfidReconciliationLabel({ id: 7, tipo_origen: "OC", orden_compra_folio: "OC-00045", op_folio: null })).toBe(
      "Encuadre #7 · OC-00045",
    );
    expect(rfidReconciliationOriginFolio({ tipo_origen: "OP", orden_compra_folio: "OC-1", op_folio: "OP-0003" })).toBe(
      "OP-0003",
    );
  });
  test("sin folio queda el id", () => {
    expect(rfidReconciliationLabel({ id: 7, tipo_origen: "OC", orden_compra_folio: "  ", op_folio: null })).toBe(
      "Encuadre #7",
    );
  });
});

test.describe("cómo se pinta una lectura creada", () => {
  const base = { orden_compra_detalle: null, orden_produccion_detalle: null, producto_nombre: null, producto_variante_nombre: null, metadata: {} };

  test("sumada a un renglón de la OC o de la OP", () => {
    expect(readCreatedFeedback({ ...base, orden_compra_detalle: 7, producto_variante_nombre: "Gorra - Caqui - UNI" })).toEqual({
      tone: "ok",
      title: "Enviada",
      detail: "Gorra - Caqui - UNI",
    });
    expect(readCreatedFeedback({ ...base, orden_produccion_detalle: 3, producto_nombre: "Gorra" }).tone).toBe("ok");
  });
  test("creada sin asignar lleva su motivo", () => {
    expect(
      readCreatedFeedback({ ...base, producto_nombre: "Gorra", metadata: { resolved: true } }),
    ).toEqual({ tone: "warn", title: "Enviada · Sin asignar", detail: "No es de esta orden · Gorra" });
    expect(readCreatedFeedback({ ...base, metadata: { resolved: false, motivo: "epc_no_registrado" } })).toEqual({
      tone: "warn",
      title: "Enviada · Sin asignar",
      detail: "EPC no registrado",
    });
    expect(readCreatedFeedback({ ...base, metadata: { resolved: false } }).detail).toBe("Código no reconocido");
  });
});

test.describe("lectura sin asignar por EPC", () => {
  const unassigned = { producto_nombre: null, producto_variante_nombre: null, orden_compra_detalle: null, orden_produccion_detalle: null };

  test("muestra el motivo del backend", () => {
    expect(unassignedReadReason({ ...unassigned, metadata: { resolved: false, motivo: "epc_no_registrado" } })).toBe(
      "EPC no registrado",
    );
    expect(
      readCreatedFeedback({ ...unassigned, metadata: { resolved: false, motivo: "etiqueta_sin_producto" } }),
    ).toEqual({ tone: "warn", title: "Enviada · Sin asignar", detail: "Etiqueta sin producto" });
  });
  test("un motivo desconocido se muestra tal cual y una asignada no tiene motivo", () => {
    expect(unassignedReadReason({ ...unassigned, metadata: { motivo: "otro_motivo" } })).toBe("otro_motivo");
    expect(unassignedReadReason({ ...unassigned, orden_compra_detalle: 1, metadata: {} })).toBeNull();
  });
});

test.describe("errores de una tanda completa", () => {
  test("encuadre que ya no está pendiente, 404 y 403 detienen la cola", () => {
    const estatus = "Solo se puede escanear un encuadre pendiente.";
    expect(classifyBatchError(axiosError(400, { estatus }), 3)).toEqual({ kind: "stop", message: estatus });
    expect(classifyBatchError(axiosError(404, { detail: "No encontrado." }), 3).kind).toBe("stop");
    expect(classifyBatchError(axiosError(403, { detail: "Falta C-WMS-RECEPCIONES." }), 3)).toEqual({
      kind: "stop",
      message: "Falta C-WMS-RECEPCIONES.",
    });
  });
  test("400 epcs por índice señala las piezas; un índice fuera de la tanda no", () => {
    const error = axiosError(400, { epcs: { 1: ["Este campo no puede estar en blanco."], 9: ["x"] } });
    expect(classifyBatchError(error, 3)).toEqual({
      kind: "invalid-items",
      items: new Map([[1, "Este campo no puede estar en blanco."]]),
    });
    expect(classifyBatchError(axiosError(400, { epcs: { 9: ["x"] } }), 3).kind).toBe("rejected");
  });
  test("400 epcs en lista y cualquier otro 4xx rechazan la tanda con su mensaje", () => {
    expect(classifyBatchError(axiosError(400, { epcs: ["Máximo 200 EPC por tanda."] }), 3)).toEqual({
      kind: "rejected",
      message: "Máximo 200 EPC por tanda.",
    });
    expect(classifyBatchError(axiosError(429, { detail: "Demasiadas peticiones." }), 3)).toEqual({
      kind: "rejected",
      message: "Demasiadas peticiones.",
    });
    expect(classifyBatchError(axiosError(409, "<html>"), 3)).toEqual({
      kind: "rejected",
      message: "No se pudieron registrar las lecturas.",
    });
  });
  test("red, timeout y 5xx se reintentan", () => {
    expect(classifyBatchError(new AxiosError("Network Error", "ERR_NETWORK"), 3).kind).toBe("retry");
    expect(classifyBatchError(new AxiosError("timeout", "ETIMEDOUT"), 3).kind).toBe("retry");
    expect(classifyBatchError(axiosError(503, "<html>"), 3)).toEqual({ kind: "retry", message: "El servidor no respondió." });
  });
});

test.describe("envío por EPC", () => {
  test("el cuerpo es {epcs} con los EPC tal como llegan de la antena", () => {
    expect(readBatchPayload([" e280 11 ", "A"])).toEqual({ epcs: [" e280 11 ", "A"] });
  });
  test("normaliza como el backend para comparar", () => {
    expect(normalizeEpc(" e2:80-11 60 ")).toBe("E2801160");
    expect(normalizeEpc(null)).toBe("");
  });
  test("un EPC vacío o de más de 120 caracteres no se manda", () => {
    expect(epcSendError(" - : ")).toBe("EPC vacío.");
    expect(epcSendError("A".repeat(121))).toBe("El EPC tiene más de 120 caracteres.");
    expect(epcSendError("A".repeat(120))).toBeNull();
  });
});

test.describe("resultado de cada pieza de una tanda", () => {
  test("empareja por epc_leido, no por el codigo_tag canónico", () => {
    const padded = "e2801170 0000ec96 10000001 00000000";
    const read = createdRead("E28011700000EC9610000001", { epc_leido: "E28011700000EC961000000100000000" });
    expect(matchBatchResult([padded], { creadas: [read], rechazadas: [] })).toEqual([{ kind: "creada", read }]);
  });
  test("conserva el orden y separa cada motivo", () => {
    const results = matchBatchResult(["A", "a0", "B", "C", "D"], {
      creadas: [createdRead("D"), createdRead("A")],
      rechazadas: [
        rejectedRead("a0", "repetido_en_tanda"),
        rejectedRead("B", "repetido_en_encuadre"),
        rejectedRead("C", "en_otro_encuadre"),
      ],
    });
    expect(results.map((item) => item.kind)).toEqual(["creada", "ya-registrada", "ya-registrada", "rechazada", "creada"]);
    expect(results[3]).toEqual({ kind: "rechazada", message: CROSS });
  });
  test("lo que el servidor no confirma, o un motivo desconocido, no se da por registrado", () => {
    const odd = { epc: "B", motivo: "otro" as RfidReadRejectionMotivo, mensaje: "Motivo nuevo." };
    expect(matchBatchResult(["A", "B"], { creadas: [], rechazadas: [odd] })).toEqual([
      { kind: "rechazada", message: "El servidor no confirmó esta lectura." },
      { kind: "rechazada", message: "Motivo nuevo." },
    ]);
    expect(matchBatchResult(["A"], "<html>" as never)[0].kind).toBe("rechazada");
  });
});

/**
 * `cursor` de `scans/` (EC-998): sin `despues_de_id`, el `id` más alto de
 * todas las lecturas visibles (0 sin ninguna); con él, el más alto devuelto o
 * el mismo.
 */
const serverPage = <T extends { id: number }>(
  cursor: number | null,
  visibles: readonly T[],
  scans: readonly T[],
): RfidFeedPage<T> => ({
  scans,
  cursor: cursor === null ? Math.max(0, ...visibles.map((r) => r.id)) : Math.max(cursor, ...scans.map((r) => r.id)),
});

test.describe("cursor del feed de la antena", () => {
  const scans = (...ids: number[]) => ids.map((id) => ({ id }));

  test("la primera respuesta fija su cursor, tal cual, y no entrega nada", () => {
    expect(advanceFeedCursor(null, { scans: scans(41), cursor: 57 })).toEqual({ cursor: 57, fresh: [] });
    expect(advanceFeedCursor(null, { scans: [], cursor: 0 })).toEqual({ cursor: 0, fresh: [] });
  });
  test("después entrega solo lo posterior y avanza al cursor de la respuesta", () => {
    expect(advanceFeedCursor(57, { scans: scans(60, 58), cursor: 60 })).toEqual({ cursor: 60, fresh: scans(58, 60) });
    expect(advanceFeedCursor(60, { scans: [], cursor: 60 })).toEqual({ cursor: 60, fresh: [] });
    // Algo anterior al cursor nunca se entrega.
    expect(advanceFeedCursor(60, { scans: scans(59), cursor: 60 })).toEqual({ cursor: 60, fresh: [] });
  });
  test("sin un cursor válido el sondeo falla: nunca sigue desde 0", async () => {
    for (const cursor of [undefined, null, "57", -1, 1.5, Number.NaN]) {
      const fetchPage = async () => ({ scans: scans(900), cursor }) as never;
      await expect(drainFeedAfterCursor(null, fetchPage)).rejects.toThrow("cursor válido");
      await expect(drainFeedAfterCursor(57, fetchPage)).rejects.toThrow("cursor válido");
    }
  });
  test("una lectura que entra entre fijar el cursor y leer scans no lo mueve y sale en el siguiente sondeo (EC-998)", async () => {
    // El backend fijó 100 y la 101 se guardó antes de que leyera `scans`.
    const rows = [{ id: 100 }, { id: 101 }];
    const fetchPage = async (cursor: number | null): Promise<RfidFeedPage<{ id: number }>> =>
      cursor === null
        ? { scans: [{ id: 101 }], cursor: 100 }
        : serverPage(cursor, rows, rows.filter((r) => r.id > cursor));
    const start = await drainFeedAfterCursor(null, fetchPage);
    expect(start).toEqual({ cursor: 100, fresh: [], pages: 1 });
    const next = await drainFeedAfterCursor(start.cursor, fetchPage);
    expect(next.fresh).toEqual([{ id: 101 }]);
    expect(next.cursor).toBe(101);
  });
  test("con cursor pide despues_de_id, unicos y limite 200", () => {
    expect(rfidScansQueryParams({ soloMatch: true, despuesDeId: 57, limite: RFID_FEED_CURSOR_LIMIT })).toEqual({
      unicos: 1,
      solo_match: 1,
      despues_de_id: 57,
      limite: 200,
    });
    expect(rfidScansQueryParams({ soloMatch: true, despuesDeId: 0, limite: 200 }).despues_de_id).toBe(0);
  });
  test("con lector elegido lo manda junto con el cursor", () => {
    expect(rfidScansQueryParams({ soloMatch: true, lector: 3, despuesDeId: 57, limite: 200 })).toEqual({
      unicos: 1,
      solo_match: 1,
      lector: 3,
      despues_de_id: 57,
      limite: 200,
    });
    expect(rfidScansQueryParams({ soloMatch: true, lector: null })).toEqual({ unicos: 1, solo_match: 1 });
  });
  test("el arranque del cursor va sin solo_match ni unicos, solo con lector; los sondeos los conservan (EC-997)", () => {
    const filtros = { soloMatch: true, lector: 9 };
    expect(rfidScansQueryParams({ ...filtros, ...cursorFeedPageParams(null) })).toEqual({ lector: 9, limite: 1 });
    expect(rfidScansQueryParams({ ...filtros, ...cursorFeedPageParams(104090) })).toEqual({
      unicos: 1,
      solo_match: 1,
      lector: 9,
      despues_de_id: 104090,
      limite: 200,
    });
  });
  test("una lectura vieja que se liga después no entra: el arranque toma el id más alto de todas (EC-997)", async () => {
    // La 4000 es la última ya ligada; 5000-5029 son tags aún sin etiqueta del ERP, leídos antes de Iniciar.
    const rows = [
      { id: 4000, ligada: true },
      ...Array.from({ length: 30 }, (_, i) => ({ id: 5000 + i, ligada: false })),
    ];
    const fetchPage = async (cursor: number | null) => {
      const { soloMatch = true, despuesDeId } = cursorFeedPageParams(cursor);
      const visibles = rows.filter((r) => !soloMatch || r.ligada);
      const scans =
        despuesDeId === undefined
          ? [...visibles].sort((a, b) => b.id - a.id).slice(0, 1)
          : visibles.filter((r) => r.id > despuesDeId).sort((a, b) => a.id - b.id);
      return serverPage(cursor, rows, scans);
    };
    const start = await drainFeedAfterCursor(null, fetchPage);
    expect(start.cursor).toBe(5029);
    // Se imprime la etiqueta de la 5010 (`ligar_lecturas_previas`) y llega una lectura nueva ya ligada.
    rows[11].ligada = true;
    rows.push({ id: 5030, ligada: true });
    expect((await drainFeedAfterCursor(start.cursor, fetchPage)).fresh.map((r) => r.id)).toEqual([5030]);
  });
  test("sin la opción la petición es la de siempre (Nueva Recepción y monitor)", () => {
    expect(rfidScansQueryParams({ soloMatch: true })).toEqual({ unicos: 1, solo_match: 1 });
    expect(rfidScansQueryParams({ soloMatch: false })).toEqual({ unicos: 1 });
  });
});

test.describe("cuerpo del alta", () => {
  const values = { almacen: 4, serie_codigo: "RC", remision: " rem-1 ", factura_referencia: "", observaciones: "  " };

  test("OC: manda orden_compra y omite lo vacío", () => {
    const candidate = { type: "compra", order: { id: 45 } } as never;
    expect(buildCreateRfidReconciliationPayload(candidate, values)).toEqual({
      tipo_origen: "OC",
      orden_compra: 45,
      almacen: 4,
      serie_codigo: "RC",
      remision: "rem-1",
      factura_referencia: undefined,
      observaciones: undefined,
    });
  });
  test("OP: manda op, nunca orden_compra", () => {
    const candidate = { type: "produccion", order: { id: 12 }, salidaMaquila: null } as never;
    const payload = buildCreateRfidReconciliationPayload(candidate, values);
    expect(payload).toMatchObject({ tipo_origen: "OP", op: 12 });
    expect("orden_compra" in payload).toBe(false);
  });
});

test.describe("parámetros del listado", () => {
  test("siempre pagina y descarta un estatus inválido", () => {
    const url = new URLSearchParams("estatus=BORRADOR&tipo_origen=OP&almacen=3&search=OC-1&page=2");
    const state = readServerTableState(rfidReconciliationsTable, (key) => url.get(key));
    const params = serverTableRequest(rfidReconciliationsTable, state, limitOffsetAdapter());
    expect(params.estatus).toBeUndefined();
    expect(params).toMatchObject({ tipo_origen: "OP", almacen: "3", search: "OC-1", ordering: "-created_at,-id" });
    expect(typeof params.limit).toBe("number");
    expect(params.offset).toBe(params.limit);
  });
});

test.describe("cuándo se puede aceptar", () => {
  const ready = {
    estatus: "PENDIENTE",
    reading: false,
    pending: 0,
    queueStatus: "idle",
    busy: false,
    freshness: "current",
  } as const;

  test("en pausa, sin nada por enviar y con los totales al día; nunca fuera de PENDIENTE", () => {
    expect(acceptAvailability(ready)).toEqual({ allowed: true, reason: null, canRefresh: false });
    expect(acceptAvailability({ ...ready, estatus: "ACEPTADO" })).toEqual({ allowed: false, reason: null, canRefresh: false });
  });
  test("bloqueado mientras se lee, queda algo por enviar o hay un sondeo o envío en vuelo", () => {
    expect(acceptAvailability({ ...ready, reading: true }).reason).toBe("Pausa la lectura para aceptar.");
    const waiting = "Espera a que terminen de enviarse las lecturas.";
    expect(acceptAvailability({ ...ready, pending: 3 }).reason).toBe(waiting);
    expect(acceptAvailability({ ...ready, busy: true }).reason).toBe(waiting);
  });
  test("una cola fallida bloquea hasta reintentar o descartar", () => {
    const state = acceptAvailability({ ...ready, pending: 3, queueStatus: "failed" });
    expect(state).toEqual({
      allowed: false,
      reason: "Reintenta o descarta las lecturas por enviar.",
      canRefresh: false,
    });
  });
  test("con totales viejos espera; si la relectura falló ofrece actualizarlos", () => {
    expect(acceptAvailability({ ...ready, freshness: "refreshing" })).toEqual({
      allowed: false,
      reason: "Actualizando totales…",
      canRefresh: false,
    });
    expect(acceptAvailability({ ...ready, freshness: "stale" })).toEqual({
      allowed: false,
      reason: "No se pudieron actualizar los totales.",
      canRefresh: true,
    });
  });
});

test.describe("cuadre por renglón", () => {
  const line = (esperado: string, leido: string) => ({
    detalle_id: 1,
    producto_id: 1,
    producto_nombre: "Gorra",
    producto_variante_id: 1,
    producto_variante_sku: "G-1",
    producto_variante_talla: "UNI",
    ordenado: esperado,
    ya_recibido: "0",
    esperado,
    leido,
    diferencia: String(Number(esperado) - Number(leido)),
  });

  test("lecturas de otro producto: diferencia distinta de 0 y no cuadra", () => {
    // El backend: total_leido 2, aunque nada sumó a un renglón.
    const balance = reconciliationBalance({ detalle: [line("2.0000", "0.0000")], total_sin_asignar: "2.0000" });
    expect(balance).toMatchObject({ esperado: 2, leido: 0, sinAsignar: 2, diferencia: 2, cuadra: false });
  });
  test("dos renglones que se compensan no cuadran", () => {
    const balance = reconciliationBalance({
      detalle: [line("2", "3"), line("2", "1")],
      total_sin_asignar: "0",
    });
    expect(balance.diferencia).toBe(0);
    expect(balance.renglonesConDiferencia).toBe(2);
    expect(balance.cuadra).toBe(false);
  });
  test("cuadra solo sin diferencias ni lecturas sin asignar", () => {
    expect(reconciliationBalance({ detalle: [line("2", "2")], total_sin_asignar: "0" }).cuadra).toBe(true);
    expect(reconciliationBalance({ detalle: [line("2", "2")], total_sin_asignar: "1" }).cuadra).toBe(false);
  });
  test("la fila del listado cuenta como leído solo lo asignado", () => {
    expect(rowBalance({ total_esperado: "2", total_leido: "2", total_sin_asignar: "2" })).toEqual({
      esperado: 2,
      leido: 0,
      sinAsignar: 2,
      cuadra: false,
    });
    expect(rowBalance({ total_esperado: "2", total_leido: "2", total_sin_asignar: "0" }).cuadra).toBe(true);
  });
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const codes = (count: number, from = 1) => Array.from({ length: count }, (_, i) => `E${from + i}`);

/** Todo creado, en el orden en que se mandó. */
const allCreated = (epcs: string[]): RfidReadBatchResult => ({
  creadas: epcs.map((epc) => createdRead(epc)),
  rechazadas: [],
});

const networkError = () => new AxiosError("Network Error", "ERR_NETWORK");

/**
 * Cola con el envío y el reloj en manos de la prueba: cada `POST` queda en
 * `posts` hasta que la prueba lo resuelve, y cada reintento en `timers`.
 */
const makeQueue = (auto?: (epcs: string[], call: number) => Promise<RfidReadBatchResult>) => {
  const calls = {
    sent: [] as string[][],
    stops: [] as string[],
    listRefreshes: 0,
    settledAfterClose: 0,
    publishes: 0,
    maxInFlight: 0,
  };
  const posts: { resolve: (result: RfidReadBatchResult) => void; reject: (error: unknown) => void }[] = [];
  const timers: { ms: number; run: () => void; cancelled: boolean }[] = [];
  let inFlight = 0;
  const core = new RfidReadQueueCore({
    send: async (epcs) => {
      calls.sent.push(epcs);
      inFlight += 1;
      calls.maxInFlight = Math.max(calls.maxInFlight, inFlight);
      try {
        return auto
          ? await auto(epcs, calls.sent.length)
          : await new Promise<RfidReadBatchResult>((resolve, reject) => posts.push({ resolve, reject }));
      } finally {
        inFlight -= 1;
      }
    },
    onStop: (message) => calls.stops.push(message),
    refreshList: () => {
      // Nunca con un envío en vuelo.
      expect(inFlight).toBe(0);
      calls.listRefreshes += 1;
    },
    onSettledAfterClose: () => {
      expect(inFlight).toBe(0);
      calls.settledAfterClose += 1;
    },
    schedule: (run, ms) => {
      const timer = { ms, run, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
  });
  core.subscribe(() => {
    calls.publishes += 1;
  });
  /** Una entrega de la antena: los EPC y, al final, `onBatchEnd`. */
  const deliver = (epcs: readonly string[]) => {
    epcs.forEach(core.enqueue);
    core.flush();
  };
  return { core, calls, posts, timers, deliver, state: core.getSnapshot };
};

test.describe("la cola manda por tandas", () => {
  for (const [count, sizes] of [
    [1, [1]],
    [200, [200]],
    [201, [200, 1]],
    [450, [200, 200, 50]],
  ] as const) {
    test(`${count} EPC de una entrega: tandas de ${sizes.join(", ")}, en orden y de una en una`, async () => {
      const { calls, deliver, state } = makeQueue((epcs) => Promise.resolve(allCreated(epcs)));
      deliver(codes(count));
      expect(state().pending).toBe(count);
      await flush();
      expect(calls.sent.map((batch) => batch.length)).toEqual([...sizes]);
      expect(calls.sent.flat()).toEqual(codes(count));
      expect(calls.maxInFlight).toBe(1);
      expect(state()).toMatchObject({ status: "idle", pending: 0, tally: { enviadas: count, rechazadas: 0 } });
      expect(state().created).toHaveLength(count);
      expect(state().posts).toBe(sizes.length);
      // Un aviso por la entrega y uno por cada tanda que termina.
      expect(calls.publishes).toBe(1 + sizes.length);
    });
  }
  test("enqueue no manda nada: la primera tanda no se va con una sola pieza", () => {
    const { core, calls } = makeQueue();
    codes(5).forEach(core.enqueue);
    expect(calls).toMatchObject({ sent: [], publishes: 0 });
    core.flush();
    expect(calls.sent).toEqual([codes(5)]);
  });
  test("lo que llega durante un envío espera y se junta en la siguiente tanda", async () => {
    const { calls, posts, deliver, state } = makeQueue();
    deliver(codes(2));
    deliver(codes(3, 10));
    deliver(codes(2, 20));
    expect(calls.sent).toEqual([codes(2)]);
    expect(state().pending).toBe(7);
    posts[0].resolve(allCreated(codes(2)));
    await flush();
    expect(calls.sent[1]).toEqual([...codes(3, 10), ...codes(2, 20)]);
    expect(state().pending).toBe(5);
  });
  test("un EPC vacío o demasiado largo se aparta y el resto se manda", async () => {
    const { calls, deliver, state } = makeQueue((epcs) => Promise.resolve(allCreated(epcs)));
    deliver(["E1", "  ", "A".repeat(121), "E2"]);
    await flush();
    expect(calls.sent).toEqual([["E1", "E2"]]);
    expect(state().rejected).toEqual([
      { key: "A".repeat(121), code: "A".repeat(121), message: "El EPC tiene más de 120 caracteres." },
      { key: "", code: "(vacío)", message: "EPC vacío." },
    ]);
    expect(state().tally).toEqual({ enviadas: 2, sinAsignar: 0, yaLeidas: 0, rechazadas: 2 });
  });
  test("solo EPC no válidos: no se manda una tanda vacía, pero se muestran", () => {
    const { calls, deliver, state } = makeQueue();
    deliver([""]);
    expect(calls.sent).toEqual([]);
    expect(state()).toMatchObject({ pending: 0, tally: { rechazadas: 1 } });
  });
  test("no repite lo de esta sesión, ni su forma canónica; otra forma la decide el backend", async () => {
    const padded = "E28011700000EC961000000100000000";
    const canonical = "E28011700000EC9610000001";
    const { calls, deliver, state } = makeQueue((epcs) =>
      Promise.resolve({ creadas: [createdRead(canonical, { epc_leido: epcs[0] })], rechazadas: [] }),
    );
    deliver([padded]);
    await flush();
    expect(state().tally.enviadas).toBe(1);
    deliver([padded.toLowerCase(), canonical]);
    await flush();
    expect(calls.sent).toEqual([[padded]]);
    expect(state().tally.yaLeidas).toBe(2);
  });
  test("la lista muestra las últimas 50 y los totales siguen contando", async () => {
    const { deliver, state } = makeQueue((epcs) => Promise.resolve(allCreated(epcs)));
    deliver(codes(60));
    expect(state().reads[0]).toMatchObject({ code: "E60", title: "Por enviar…" });
    await flush();
    expect(state().reads).toHaveLength(SESSION_READS_LIMIT);
    expect(state().reads[0]).toMatchObject({ code: "E60", title: "Enviada" });
    expect(state().tally.enviadas).toBe(60);
  });
});

test.describe("cada resultado de la tanda", () => {
  test("repetidos: Ya registrada, en Ya leídas y fuera de las no registradas", async () => {
    const { deliver, state } = makeQueue(() =>
      Promise.resolve({
        creadas: [createdRead("E1")],
        rechazadas: [rejectedRead("E100", "repetido_en_tanda"), rejectedRead("E2", "repetido_en_encuadre")],
      }),
    );
    deliver(["E1", "E100", "E2"]);
    await flush();
    expect(state().tally).toEqual({ enviadas: 1, sinAsignar: 0, yaLeidas: 2, rechazadas: 0 });
    expect(state().rejected).toEqual([]);
    expect(state().reads.map((read) => read.title)).toEqual(["Ya registrada", "Ya registrada", "Enviada"]);
  });
  test("reabrir y volver a leer 500 piezas ya registradas no las muestra como no registradas", async () => {
    const { deliver, state } = makeQueue((epcs) =>
      Promise.resolve({ creadas: [], rechazadas: epcs.map((epc) => rejectedRead(epc, "repetido_en_encuadre")) }),
    );
    deliver(codes(500));
    await flush();
    expect(state().tally).toEqual({ enviadas: 0, sinAsignar: 0, yaLeidas: 500, rechazadas: 0 });
  });
  test("creada sin asignar cuenta como enviada y como sin asignar", async () => {
    const unassigned = {
      ...createdRead("E1", { resolved: false, motivo: "epc_no_registrado" }),
      orden_produccion_detalle: null,
      producto_nombre: null,
      producto_variante_nombre: null,
    };
    const { deliver, state } = makeQueue(() => Promise.resolve({ creadas: [unassigned], rechazadas: [] }));
    deliver(["E1"]);
    await flush();
    expect(state().tally).toMatchObject({ enviadas: 1, sinAsignar: 1 });
    expect(state().reads[0]).toMatchObject({ title: "Enviada · Sin asignar", detail: "EPC no registrado" });
  });
  test("en otro encuadre: sale una vez por EPC, se puede releer y al registrarse deja de salir", async () => {
    let cancelled = false;
    const { calls, deliver, state } = makeQueue((epcs) =>
      Promise.resolve(
        cancelled ? allCreated(epcs) : { creadas: [], rechazadas: epcs.map((epc) => rejectedRead(epc, "en_otro_encuadre")) },
      ),
    );
    deliver(["E1", "E2"]);
    await flush();
    // Pausar → Iniciar: la antena la vuelve a entregar, escrita de otra forma.
    deliver(["e1"]);
    await flush();
    expect(calls.sent).toEqual([["E1", "E2"], ["e1"]]);
    expect(state().rejected).toEqual([
      { key: "E1", code: "e1", message: CROSS },
      { key: "E2", code: "E2", message: CROSS },
    ]);
    expect(state().tally.rechazadas).toBe(2);
    // Se cancela el otro encuadre.
    cancelled = true;
    deliver(["E1"]);
    await flush();
    expect(state().rejected.map((read) => read.key)).toEqual(["E2"]);
    expect(state().tally).toMatchObject({ enviadas: 1, rechazadas: 1 });
  });
});

test.describe("la tanda completa falla", () => {
  for (const [name, error, message] of [
    ["400 estatus", axiosError(400, { estatus: "Solo se puede escanear un encuadre pendiente." }), "Solo se puede escanear un encuadre pendiente."],
    ["404", axiosError(404, { detail: "No encontrado." }), "El encuadre ya no está disponible."],
    ["403", axiosError(403, { detail: "Falta C-WMS-RECEPCIONES." }), "Falta C-WMS-RECEPCIONES."],
  ] as const) {
    test(`${name}: se detiene y nada de lo pendiente se manda`, async () => {
      const { calls, posts, timers, deliver, state } = makeQueue();
      deliver(codes(201));
      deliver(["E900"]);
      posts[0].reject(error);
      await flush();
      expect(calls.sent).toHaveLength(1);
      expect(calls.stops).toEqual([message]);
      expect(timers).toEqual([]);
      expect(state()).toMatchObject({ status: "stopped", pending: 0, error: message, tally: { enviadas: 0, rechazadas: 202 } });
      expect(state().rejected[0]).toEqual({ key: "E900", code: "E900", message: `No se envió: ${message}` });
      // No se reanuda, y el listado se relee.
      deliver(["E901"]);
      expect(calls.sent).toHaveLength(1);
      expect(state().tally.rechazadas).toBe(202);
      expect(calls.listRefreshes).toBe(1);
    });
  }
  test("400 epcs por índice: aparta las señaladas y manda el resto en el mismo orden", async () => {
    const { calls, deliver, state } = makeQueue((epcs, call) =>
      call === 1
        ? Promise.reject(axiosError(400, { epcs: { 0: ["No válido."], 2: ["Muy largo."] } }))
        : Promise.resolve(allCreated(epcs)),
    );
    deliver(codes(4));
    await flush();
    expect(calls.sent).toEqual([codes(4), ["E2", "E4"]]);
    expect(state().rejected.map((read) => [read.code, read.message])).toEqual([["E3", "Muy largo."], ["E1", "No válido."]]);
    expect(state()).toMatchObject({ status: "idle", pending: 0, tally: { enviadas: 2 } });
  });
  test("si todas las piezas son inválidas sigue con la siguiente tanda", async () => {
    const { calls, posts, deliver, state } = makeQueue();
    deliver(["E1"]);
    deliver(["E2"]);
    posts[0].reject(axiosError(400, { epcs: { 0: ["No válido."] } }));
    await flush();
    expect(calls.sent).toEqual([["E1"], ["E2"]]);
    expect(state()).toMatchObject({ status: "sending", pending: 1 });
  });
  for (const [name, error, message] of [
    ["400 epcs en lista", axiosError(400, { epcs: ["Máximo 200 EPC por tanda."] }), "Máximo 200 EPC por tanda."],
    ["otro 4xx", axiosError(429, { detail: "Demasiadas peticiones." }), "Demasiadas peticiones."],
  ] as const) {
    test(`${name}: no registradas con su mensaje, sin reintento, y sigue con las demás`, async () => {
      const { calls, posts, timers, deliver, state } = makeQueue();
      deliver(["E1", "E2"]);
      deliver(["E3"]);
      posts[0].reject(error);
      await flush();
      expect(timers).toEqual([]);
      expect(calls.sent).toEqual([["E1", "E2"], ["E3"]]);
      expect(state().rejected.map((read) => read.message)).toEqual([message, message]);
      // Se pueden volver a leer.
      posts[1].resolve(allCreated(["E3"]));
      await flush();
      deliver(["E1"]);
      expect(calls.sent[2]).toEqual(["E1"]);
    });
  }
});

test.describe("red, timeout o 5xx", () => {
  test("respuesta perdida: repite la misma tanda y lo ya guardado cuenta como Ya leída", async () => {
    const { calls, posts, timers, deliver, state } = makeQueue();
    deliver(codes(3));
    posts[0].reject(networkError()); // el servidor la guardó, la respuesta se perdió
    await flush();
    expect(state()).toMatchObject({ status: "retrying", pending: 3, error: "El servidor no respondió." });
    // Lo que llega mientras tanto no cambia la tanda.
    deliver(["E9"]);
    expect(timers.map((timer) => timer.ms)).toEqual([1_000]);
    timers[0].run();
    expect(calls.sent).toEqual([codes(3), codes(3)]);
    posts[1].resolve({ creadas: [], rechazadas: codes(3).map((epc) => rejectedRead(epc, "repetido_en_encuadre")) });
    await flush();
    expect(state().tally).toEqual({ enviadas: 0, sinAsignar: 0, yaLeidas: 3, rechazadas: 0 });
    expect(calls.sent[2]).toEqual(["E9"]);
    expect(calls.maxInFlight).toBe(1);
  });
  test("respuesta perdida y luego un 429: queda Sin confirmar, no como No registrada", async () => {
    const { posts, timers, deliver, state } = makeQueue();
    deliver(["E1"]);
    posts[0].reject(networkError());
    await flush();
    deliver(["E2"]);
    timers[0].run();
    posts[1].reject(axiosError(429, { detail: "Demasiadas peticiones." }));
    await flush();
    expect(timers).toHaveLength(1);
    expect(state().rejected).toEqual([{ key: "E1", code: "E1", message: "Sin confirmar: Demasiadas peticiones." }]);
    expect(state().reads[1]).toMatchObject({ code: "E1", title: "Sin confirmar", detail: "Demasiadas peticiones." });
    // La duda es de esa tanda, no de la siguiente.
    posts[2].reject(axiosError(429, { detail: "Demasiadas peticiones." }));
    await flush();
    expect(state().reads[0]).toMatchObject({ code: "E2", title: "No registrada" });
    expect(state().rejected[0].message).toBe("Demasiadas peticiones.");
  });

  /** Falla el primer envío y sus tres reintentos. */
  const exhaust = async (queue: ReturnType<typeof makeQueue>) => {
    const first = queue.posts.length - 1;
    for (let i = 0; i <= RFID_READ_RETRY_DELAYS_MS.length; i += 1) {
      queue.posts[first + i].reject(i % 2 === 0 ? networkError() : axiosError(502, "<html>"));
      await flush();
      if (i < RFID_READ_RETRY_DELAYS_MS.length) queue.timers.at(-1)!.run();
    }
  };

  test("espera 1, 3 y 9 s; agotados, conserva la cola y ofrece reintentar", async () => {
    const queue = makeQueue();
    const { calls, posts, timers, deliver, state, core } = queue;
    deliver(codes(201));
    await exhaust(queue);
    expect(timers.map((timer) => timer.ms)).toEqual([1_000, 3_000, 9_000]);
    expect(calls.sent).toEqual(Array.from({ length: 4 }, () => codes(200)));
    expect(state()).toMatchObject({ status: "failed", pending: 201, tally: { rechazadas: 0 } });
    // Lo nuevo se acumula, no se manda.
    deliver(["E900"]);
    expect(state().pending).toBe(202);
    expect(calls.sent).toHaveLength(4);
    expect(calls.listRefreshes).toBe(0);

    core.retry();
    expect(state()).toMatchObject({ status: "sending", error: null });
    expect(calls.sent[4]).toEqual(codes(200));
    posts[4].resolve(allCreated(codes(200)));
    await flush();
    expect(calls.sent[5]).toEqual(["E201", "E900"]);
    posts[5].resolve(allCreated(["E201", "E900"]));
    await flush();
    expect(state()).toMatchObject({ status: "idle", pending: 0, tally: { enviadas: 202 } });
  });
  test("Reintentar vuelve a dar los tres reintentos", async () => {
    const queue = makeQueue();
    queue.deliver(["E1"]);
    await exhaust(queue);
    queue.core.retry();
    await exhaust(queue);
    expect(queue.timers.map((timer) => timer.ms)).toEqual([1_000, 3_000, 9_000, 1_000, 3_000, 9_000]);
    expect(queue.state().status).toBe("failed");
  });
  test("descartar: no afirma que la tanda que falló no se envió, y todo se puede releer", async () => {
    const queue = makeQueue();
    const { calls, deliver, state, core } = queue;
    deliver(codes(201));
    core.discard(); // solo vale con la cola fallida
    expect(state().pending).toBe(201);
    await exhaust(queue);
    core.requestListRefresh();
    expect(calls.listRefreshes).toBe(0);
    core.discard();
    expect(state()).toMatchObject({ status: "idle", pending: 0, error: null, tally: { rechazadas: 201 } });
    expect(state().rejected[0]).toMatchObject({ code: "E201", message: "No se envió: Descartada." });
    expect(state().rejected[1]).toMatchObject({ code: "E200", message: "Sin confirmar: Descartada." });
    expect(calls.listRefreshes).toBe(1);
    deliver(["E1"]);
    expect(calls.sent.at(-1)).toEqual(["E1"]);
  });
});

test.describe("cerrar el detalle durante un envío", () => {
  test("el envío termina, lo demás se descarta y el listado se relee hasta entonces", async () => {
    const { core, calls, posts, deliver } = makeQueue();
    deliver(codes(201));
    core.requestListRefresh();
    core.dispose();
    expect(calls.listRefreshes).toBe(0);
    posts[0].resolve(allCreated(codes(200)));
    await flush();
    expect(calls.sent).toHaveLength(1);
    expect(calls).toMatchObject({ listRefreshes: 1, settledAfterClose: 1 });
  });
  test("si ese envío falla no se reintenta, pero se relee: pudo haberse guardado", async () => {
    const { core, calls, posts, timers, deliver } = makeQueue();
    deliver(["E1"]);
    core.dispose();
    posts[0].reject(networkError());
    await flush();
    expect(timers).toEqual([]);
    expect(calls).toMatchObject({ listRefreshes: 1, settledAfterClose: 1, stops: [] });
    expect(calls.sent).toHaveLength(1);
  });
  test("cerrar entre reintentos cancela el que sigue", async () => {
    const { core, calls, posts, timers, deliver } = makeQueue();
    deliver(["E1"]);
    posts[0].reject(networkError());
    await flush();
    core.requestListRefresh();
    core.dispose();
    expect(timers[0].cancelled).toBe(true);
    expect(calls).toMatchObject({ listRefreshes: 1, settledAfterClose: 0 });
    core.flush();
    expect(calls.sent).toHaveLength(1);
  });
  test("al pausar, el listado espera a que se vacíe la cola; sin nada pendiente se relee ya", async () => {
    const { core, calls, posts, deliver } = makeQueue();
    core.requestListRefresh();
    expect(calls.listRefreshes).toBe(1);
    deliver(codes(201));
    core.requestListRefresh();
    posts[0].resolve(allCreated(codes(200)));
    await flush();
    expect(calls.listRefreshes).toBe(1);
    posts[1].resolve(allCreated(["E201"]));
    await flush();
    expect(calls.listRefreshes).toBe(2);
  });
  test("el doble montaje de StrictMode no deja la cola cerrada", () => {
    const { core, calls, deliver } = makeQueue();
    core.activate();
    core.dispose();
    core.activate();
    deliver(["E1"]);
    expect(calls.sent).toEqual([["E1"]]);
    expect(calls.listRefreshes).toBe(0);
  });
});

test.describe("totales al día después de cada envío", () => {
  const detailKey = rfidReconciliationDetailQueryKey(8);

  /** Detalle abierto (con observador) cuyas respuestas controla la prueba. */
  const openDetail = async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const requests: { resolve: (total: number) => void; reject: () => void }[] = [];
    const observer = new QueryObserver(client, {
      queryKey: detailKey,
      queryFn: () =>
        new Promise<{ total: number }>((resolve, reject) => {
          requests.push({ resolve: (total) => resolve({ total }), reject: () => reject(new Error("red")) });
        }),
    });
    const unsubscribe = observer.subscribe(() => {});
    requests[0].resolve(0);
    await flush();
    return { client, requests, observer, unsubscribe, freshness: () => detailFreshness(client, 8, 0) };
  };

  test("cada tanda relee solo el detalle; el listado, al pausar o cerrar", () => {
    const invalidated: unknown[] = [];
    const queryClient = { invalidateQueries: (filters: unknown) => invalidated.push(filters) } as never;
    refreshDetailAfterReads(queryClient, 8);
    expect(invalidated).toEqual([{ queryKey: ["rfid-reconciliations", "detail", 8], exact: true }]);
    refreshListAfterReading(queryClient);
    expect(invalidated[1]).toEqual({ queryKey: ["rfid-reconciliations", "list"] });
  });
  test("al terminar el envío los totales ya no están al día, y lo están con la relectura", async () => {
    const { client, requests, unsubscribe, freshness } = await openDetail();
    expect(freshness()).toBe("current");
    let post!: (result: RfidReadBatchResult) => void;
    const sending = () => client.isMutating({ mutationKey: rfidReadBatchMutationKey(8), exact: true });
    // Desde que empieza el envío, en ningún momento "nada en vuelo" con los totales de antes.
    let started = false;
    const gaps: string[] = [];
    client.getMutationCache().subscribe(() => {
      started ||= sending() > 0;
      if (started && sending() === 0 && freshness() === "current") gaps.push("sin envío y al día");
    });
    const sent = sendRfidReadBatch(client, 8, ["E1"], () => new Promise((resolve) => (post = resolve)));
    await flush();
    expect(sending()).toBe(1);
    post(allCreated(["E1"]));
    expect((await sent).creadas).toHaveLength(1);
    expect(sending()).toBe(0);
    expect(started).toBe(true);
    expect(gaps).toEqual([]);
    expect(freshness()).toBe("refreshing");
    requests[1].resolve(1);
    await flush();
    expect(freshness()).toBe("current");
    unsubscribe();
  });
  test("un envío que falla también invalida: pudo haberse guardado", async () => {
    const { client, unsubscribe, freshness } = await openDetail();
    await expect(sendRfidReadBatch(client, 8, ["E1"], () => Promise.reject(networkError()))).rejects.toThrow();
    expect(freshness()).toBe("refreshing");
    unsubscribe();
  });
  test("una relectura pedida antes del envío no los pone al día", async () => {
    const { client, requests, unsubscribe, freshness } = await openDetail();
    refreshDetailAfterReads(client, 8); // tanda 1
    refreshDetailAfterReads(client, 8); // tanda 2, con la relectura de la 1 en vuelo
    requests[1].resolve(200);
    await flush();
    expect(freshness()).toBe("refreshing");
    requests[2].resolve(400);
    await flush();
    expect(freshness()).toBe("current");
    expect(client.getQueryData(detailKey)).toEqual({ total: 400 });
    unsubscribe();
  });
  test("si la relectura falla siguen sin estar al día hasta que una salga bien", async () => {
    const { client, requests, unsubscribe, freshness } = await openDetail();
    refreshDetailAfterReads(client, 8);
    requests[1].reject();
    await flush();
    expect(freshness()).toBe("stale");
    refreshDetailAfterReads(client, 8); // "Actualizar totales"
    expect(freshness()).toBe("refreshing");
    requests[2].resolve(5);
    await flush();
    expect(freshness()).toBe("current");
    unsubscribe();
  });
  test("al reabrir no valen los totales en caché: hace falta una respuesta correcta de esa apertura", async () => {
    const { client, requests, observer, unsubscribe } = await openDetail();
    unsubscribe();
    // Reabrir: la caché sigue vigente, pero otro equipo pudo leer.
    const updatesAtOpen = client.getQueryState(detailKey)!.dataUpdateCount;
    const freshness = () => detailFreshness(client, 8, updatesAtOpen);
    expect(client.getQueryState(detailKey)?.isInvalidated).toBe(false);
    expect(freshness()).toBe("stale");
    observer.setOptions({ ...observer.options, refetchOnMount: "always" });
    const close = observer.subscribe(() => {});
    expect(requests).toHaveLength(2);
    expect(freshness()).toBe("refreshing");
    requests[1].reject();
    await flush();
    expect(freshness()).toBe("stale");
    refreshDetailAfterReads(client, 8); // "Actualizar totales"
    requests[2].resolve(200);
    await flush();
    expect(freshness()).toBe("current");
    close();
  });
  test("un envío que termina con el detalle cerrado lo deja pendiente de releer", async () => {
    const { client, unsubscribe, freshness } = await openDetail();
    unsubscribe();
    await sendRfidReadBatch(client, 8, ["E1"], () => Promise.resolve(allCreated(["E1"])));
    expect(freshness()).toBe("stale");
  });
});

test.describe("lecturas por bloques, de la más reciente a la más vieja", () => {
  const fullRead = (id: number): RfidReconciliationRead => ({
    ...createdRead(`E${id}`, {}, id),
    etiqueta: id,
    producto: 1,
    producto_variante: 1,
    cantidad_leida: "1.0000",
  });

  /** `GET {id}/lecturas/`: por `id` ascendente y de a lo más 500. Los ids no son consecutivos. */
  const fakeReads = (count: number) => {
    const rows = Array.from({ length: count }, (_, i) => fullRead(1000 + i * 3));
    const requests: { offset: number; limit: number }[] = [];
    const fetchPage = async ({ offset, limit }: { offset: number; limit: number }) => {
      requests.push({ offset, limit });
      expect(limit).toBeGreaterThan(0);
      expect(offset).toBeGreaterThanOrEqual(0);
      return {
        count: rows.length,
        next: null,
        previous: null,
        results: rows.slice(offset, offset + Math.min(limit, 500)),
      };
    };
    /** Se guardan `n` lecturas más; devuelve sus `creadas[]`. */
    const save = (n: number) => {
      const last = rows.at(-1)?.id ?? 1000;
      const added = Array.from({ length: n }, (_, i) => fullRead(last + (i + 1) * 3));
      rows.push(...added);
      return added.map((read): RfidReconciliationReadLight => createdRead(read.codigo_tag, {}, read.id));
    };
    return { rows, requests, fetchPage, save };
  };
  /** "Cargar más" hasta el final. */
  const loadRest = async (blocks: RfidReadsBlock[], fetchPage: Parameters<typeof loadReadsBefore>[0]) => {
    for (let end = nextReadsEnd(blocks.at(-1)!); end !== undefined; end = nextReadsEnd(blocks.at(-1)!)) {
      blocks.push(await loadReadsBefore(fetchPage, end));
    }
  };
  const idsOf = (rows: readonly { id: number }[]) => rows.map((row) => row.id);
  const newestFirst = (rows: readonly { id: number }[]) => idsOf(rows).reverse();

  test("con el total esperado basta una petición, siempre con limit", async () => {
    const api = fakeReads(250);
    const block = await loadLatestReads(api.fetchPage, 250);
    expect(api.requests).toEqual([{ offset: 150, limit: 100 }]);
    expect(idsOf(block.rows)).toEqual(idsOf(api.rows.slice(150)));
    expect(nextReadsEnd(block)).toBe(150);
  });
  test("sin lecturas, con menos de un bloque o con uno exacto no hay más que cargar", async () => {
    for (const count of [0, 1, 99, 100]) {
      const api = fakeReads(count);
      const block = await loadLatestReads(api.fetchPage, count);
      expect(api.requests).toEqual([{ offset: 0, limit: 100 }]);
      expect(block.rows).toHaveLength(count);
      expect(nextReadsEnd(block)).toBeUndefined();
    }
  });
  test("si el total esperado es viejo, el count de la primera respuesta queda como ancla", async () => {
    for (const expected of [0, 100, 249, 251, 900]) {
      const api = fakeReads(250);
      const blocks = [await loadLatestReads(api.fetchPage, expected)];
      expect(api.requests.length).toBeLessThanOrEqual(2);
      expect(mergeReads(blocks, [])[0].id).toBe(api.rows.at(-1)!.id);
      await loadRest(blocks, api.fetchPage);
      expect(idsOf(mergeReads(blocks, []))).toEqual(newestFirst(api.rows));
    }
  });
  test("sin lecturas y con un total viejo no hay otra petición (sería limit=0)", async () => {
    const api = fakeReads(0);
    expect(await loadLatestReads(api.fetchPage, 250)).toEqual({ start: 0, rows: [] });
    expect(api.requests).toEqual([{ offset: 150, limit: 100 }]);
  });
  test("los bloques son contiguos y el último pide solo lo que falta", async () => {
    const api = fakeReads(250);
    const blocks = [await loadLatestReads(api.fetchPage, 250)];
    await loadRest(blocks, api.fetchPage);
    expect(api.requests).toEqual([
      { offset: 150, limit: 100 },
      { offset: 50, limit: 100 },
      { offset: 0, limit: 50 },
    ]);
    expect(idsOf(mergeReads(blocks, []))).toEqual(newestFirst(api.rows));
  });
  test("leer mientras se cargan más no deja huecos ni repite ninguna", async () => {
    const api = fakeReads(250);
    const blocks = [await loadLatestReads(api.fetchPage, 250)];
    const created = api.save(200);
    blocks.push(await loadReadsBefore(api.fetchPage, nextReadsEnd(blocks[0])!));
    created.push(...api.save(50));
    await loadRest(blocks, api.fetchPage);
    const rows = mergeReads(blocks, created);
    expect(idsOf(rows)).toEqual(newestFirst(api.rows));
    expect(new Set(idsOf(rows)).size).toBe(500);
  });
  test("una carga que ya trae lo de la tanda no lo repite", async () => {
    const api = fakeReads(10);
    const created = api.save(5);
    const block = await loadLatestReads(api.fetchPage, 10);
    expect(idsOf(mergeReads([block], created))).toEqual(newestFirst(api.rows));
  });
  test("antes de la primera carga se ve lo de la sesión, lo más reciente primero", () => {
    expect(idsOf(mergeReads([], [createdRead("A", {}, 5), createdRead("B", {}, 9)]))).toEqual([9, 5]);
  });
  test("releer desde el final acomoda lo de la sesión, sin saltarse lo de otra", async () => {
    const api = fakeReads(0);
    const empty = await loadLatestReads(api.fetchPage, 0);
    const created = api.save(150);
    api.save(1); // otra sesión
    created.push(...api.save(150));
    expect(mergeReads([empty], created)).toHaveLength(300);
    // En pausa y sin pendientes: el último bloque manda y lo demás llega con "Cargar más".
    const blocks = [await loadLatestReads(api.fetchPage, 301)];
    expect(idsOf(mergeReads(blocks, created))).toEqual(newestFirst(api.rows).slice(0, 100));
    await loadRest(blocks, api.fetchPage);
    expect(idsOf(mergeReads(blocks, created))).toEqual(newestFirst(api.rows));
  });
  test("releer desde el final pide solo el último bloque, con el ancla nueva", async () => {
    const api = fakeReads(250);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const queryKey = rfidReconciliationReadsQueryKey(8);
    const observer = new InfiniteQueryObserver(client, {
      queryKey,
      queryFn: ({ pageParam }: { pageParam: number | null }) =>
        pageParam === null ? loadLatestReads(api.fetchPage, api.rows.length) : loadReadsBefore(api.fetchPage, pageParam),
      initialPageParam: null as number | null,
      getNextPageParam: nextReadsEnd,
    });
    const unsubscribe = observer.subscribe(() => {});
    await flush();
    await observer.fetchNextPage();
    expect(api.requests).toHaveLength(2);
    api.save(30);
    await refreshReadsFromEnd(client, 8);
    await flush();
    expect(api.requests.slice(2)).toEqual([{ offset: 180, limit: 100 }]);
    const starts = () =>
      client.getQueryData<InfiniteData<RfidReadsBlock>>([...queryKey])?.pages.map((block) => block.start);
    expect(starts()).toEqual([180]);
    await observer.fetchNextPage();
    expect(starts()).toEqual([180, 80]);
    unsubscribe();
  });
});

test.describe("una tanda termina con la carga inicial de lecturas en vuelo", () => {
  /** Lecturas abiertas cuyas respuestas controla la prueba. */
  const openReads = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const requests: ((rows: { id: number }[]) => void)[] = [];
    const observer = new InfiniteQueryObserver(client, {
      queryKey: rfidReconciliationReadsQueryKey(8),
      queryFn: () =>
        new Promise<RfidReadsBlock>((resolve) => {
          requests.push((rows) => resolve({ start: 0, rows: rows as RfidReconciliationRead[] }));
        }),
      initialPageParam: null as number | null,
      getNextPageParam: nextReadsEnd,
      gcTime: 0,
    });
    const close = observer.subscribe(() => {});
    return { client, requests, close, rows: () => observer.getCurrentResult().data?.pages[0].rows };
  };

  test("al pausar pide otra vez y la respuesta de antes ya no cuenta", async () => {
    const { client, requests, close, rows } = openReads();
    expect(requests).toHaveLength(1);
    await refreshReadsFromEnd(client, 8);
    expect(requests).toHaveLength(2);
    requests[1]([{ id: 1 }, { id: 2 }]);
    requests[0]([{ id: 1 }]);
    await flush();
    expect(rows()).toEqual([{ id: 1 }, { id: 2 }]);
    close();
  });
  test("cerrar a media tanda y reabrir: la lista trae lo que guardó ese envío", async () => {
    const clients: QueryClient[] = [];
    let settle!: (result: RfidReadBatchResult) => void;
    const core = new RfidReadQueueCore({
      send: () => new Promise((resolve) => (settle = resolve)),
      onStop: () => {},
      refreshList: () => {},
      onSettledAfterClose: () => clients.forEach((client) => void refreshReadsFromEnd(client, 8)),
    });
    core.enqueue("E1");
    core.flush();
    core.dispose();
    // Se reabre: la carga inicial sale antes de que el envío guarde.
    const reopened = openReads();
    clients.push(reopened.client);
    settle(allCreated(["E1"]));
    await flush();
    expect(reopened.requests).toHaveLength(2);
    reopened.requests[0]([]);
    reopened.requests[1]([{ id: 1 }]);
    await flush();
    expect(reopened.rows()).toEqual([{ id: 1 }]);
    reopened.close();
  });
});

test.describe("una lectura con el mismo id que su encuadre", () => {
  test("aceptar cambia el estatus del encuadre y no toca ni relee las lecturas", async () => {
    const client = new QueryClient();
    const listKey = ["rfid-reconciliations", "list", {}];
    const readsKey = rfidReconciliationReadsQueryKey(8);
    const row = { id: 8, estatus: "PENDIENTE" };
    const read = createdRead("E8", {}, 8);
    client.setQueryData(listKey, { count: 1, results: [row] });
    client.setQueryData(rfidReconciliationDetailQueryKey(8), row);
    // También con la forma de página que sí recorre `patchCachedRowById`.
    client.setQueryData([...readsKey], { count: 1, results: [read] });

    // `aceptar/` responde solo la cabecera.
    await applyRfidReconciliationStatus(client, 8, { id: 8, estatus: "ACEPTADO", estatus_label: "Aceptado" });
    refreshAfterRfidReconciliationChange(client);

    const accepted = { id: 8, estatus: "ACEPTADO", estatus_label: "Aceptado" };
    expect(client.getQueryData(listKey)).toEqual({ count: 1, results: [accepted] });
    expect(client.getQueryData(rfidReconciliationDetailQueryKey(8))).toEqual(accepted);
    expect(client.getQueryData([...readsKey])).toEqual({ count: 1, results: [read] });
    expect(client.getQueryState([...readsKey])?.isInvalidated).toBe(false);
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
  });
});

test.describe("cursor en orden ascendente con re-sondeo inmediato (EC-984)", () => {
  type Row = { id: number; created_at: number; lector?: number };
  /** Lecturas con `created_at` en el mismo orden que el `id` (el caso normal). */
  const ids = (from: number, to: number, lector?: number): Row[] =>
    Array.from({ length: to - from + 1 }, (_, i) => ({ id: from + i, created_at: from + i, lector }));
  /**
   * Feed falso con el contrato de `scans/` (EC-984): con cursor, `id`
   * ascendente y las primeras `limite`; sin cursor, `-created_at, -id`. Cada
   * página pide lo que manda el hook (`cursorFeedPageParams`) y se registra.
   */
  const fakeFeed = (rows: Row[], { failOnCall, lector }: { failOnCall?: number; lector?: number } = {}) => {
    const calls: (number | null)[] = [];
    const limits: (number | undefined)[] = [];
    const fetchPage = async (cursor: number | null) => {
      const { limite, despuesDeId } = cursorFeedPageParams(cursor);
      calls.push(cursor);
      limits.push(limite);
      if (failOnCall !== undefined && calls.length === failOnCall) throw new Error("red");
      const visibles = rows.filter((r) => lector === undefined || r.lector === lector);
      const scans =
        despuesDeId === undefined
          ? [...visibles].sort((a, b) => b.created_at - a.created_at || b.id - a.id).slice(0, limite)
          : visibles.filter((r) => r.id > despuesDeId).sort((a, b) => a.id - b.id).slice(0, limite);
      return serverPage(cursor, visibles, scans);
    };
    return { fetchPage, calls, limits };
  };

  test("entrega en id ascendente aunque la respuesta llegue desordenada", () => {
    const page = { scans: [{ id: 13 }, { id: 11 }, { id: 12 }], cursor: 13 };
    expect(advanceFeedCursor(10, page).fresh.map((s) => s.id)).toEqual([11, 12, 13]);
  });
  test("más de 200 lecturas nuevas se piden seguidas, en orden y sin saltar ninguna", async () => {
    const feed = fakeFeed(ids(1001, 1450));
    const result = await drainFeedAfterCursor(1000, feed.fetchPage);
    expect(result.fresh.map((s) => s.id)).toEqual(ids(1001, 1450).map((s) => s.id));
    expect(result.cursor).toBe(1450);
    // 200 + 200 + 50: tres páginas en el mismo sondeo.
    expect(feed.calls).toEqual([1000, 1200, 1400]);
  });
  test("una página incompleta termina el sondeo; exactamente 200 pide una más", async () => {
    const corto = fakeFeed(ids(1001, 1150));
    expect((await drainFeedAfterCursor(1000, corto.fetchPage)).pages).toBe(1);
    const justo = fakeFeed(ids(1001, 1200));
    const result = await drainFeedAfterCursor(1000, justo.fetchPage);
    expect(justo.calls).toEqual([1000, 1200]);
    expect(result.fresh).toHaveLength(200);
  });
  test("al iniciar solo fija el cursor, sin paginar ni entregar", async () => {
    const feed = fakeFeed(ids(1, 900));
    const result = await drainFeedAfterCursor(null, feed.fetchPage);
    expect(result).toEqual({ cursor: 900, fresh: [], pages: 1 });
    expect(feed.calls).toEqual([null]);
  });
  test("el arranque pide limite=1 y los sondeos siguientes el tope, después del cursor (EC-997)", async () => {
    expect(cursorFeedPageParams(null)).toEqual({ limite: 1, soloMatch: false, unicos: false });
    expect(cursorFeedPageParams(0)).toEqual({ limite: RFID_FEED_CURSOR_LIMIT, despuesDeId: 0 });
    const feed = fakeFeed(ids(1, 900));
    const start = await drainFeedAfterCursor(null, feed.fetchPage);
    await drainFeedAfterCursor(start.cursor, feed.fetchPage);
    expect(feed.limits).toEqual([1, 200]);
    expect(feed.calls).toEqual([null, 900]);
  });
  test("el arranque parte del id más alto aunque la más reciente por created_at sea otra (EC-998)", async () => {
    // Dos `scans/receive/` cruzados: la 901 tiene fecha anterior a la 900, que es la que trae `scans`.
    const feed = fakeFeed([...ids(1, 899), { id: 901, created_at: 899.5 }, { id: 900, created_at: 900 }]);
    expect((await drainFeedAfterCursor(null, feed.fetchPage)).cursor).toBe(901);
  });
  test("cambiar de lector arranca el cursor del nuevo sin traer su rezago (EC-997)", async () => {
    // El lector 9 lleva días sin leer; el 24 acumula 3000 lecturas desde entonces.
    const rows = [...ids(1, 50, 9), ...ids(51, 3050, 24)];
    // Lo que hace el hook: un cursor por sesión, y cada sesión arranca sin cursor.
    let feed: CursorFeedSession = nextCursorFeedSession({ enabled: false, lector: null, session: 0 }, true, 9);
    const cursors = new Map<number, number>();
    const poll = async () => {
      const result = await drainFeedAfterCursor(cursors.get(feed.session) ?? null, fakeFeed(rows, { lector: feed.lector ?? undefined }).fetchPage);
      cursors.set(feed.session, result.cursor);
      return result.fresh.map((r) => r.id);
    };
    expect(await poll()).toEqual([]);
    expect(cursors.get(feed.session)).toBe(50);

    feed = nextCursorFeedSession(feed, true, 24);
    expect(await poll()).toEqual([]);
    expect(cursors.get(feed.session)).toBe(3050);
    rows.push({ id: 3051, created_at: 3051, lector: 24 });
    expect(await poll()).toEqual([3051]);

    // Con el cursor del 9 (el error de antes) el primer sondeo del 24 traía su rezago.
    const reused = await drainFeedAfterCursor(50, fakeFeed(rows, { lector: 24 }).fetchPage);
    expect(reused.fresh).toHaveLength(3001);
  });
  test("un error en una página posterior corta sin perder lo recibido", async () => {
    const feed = fakeFeed(ids(1001, 1450), { failOnCall: 2 });
    const result = await drainFeedAfterCursor(1000, feed.fetchPage);
    expect(result.fresh.map((s) => s.id)).toEqual(ids(1001, 1200).map((s) => s.id));
    expect(result.cursor).toBe(1200);
    expect(feed.calls).toHaveLength(2);
  });
  test("un error en la primera página se propaga y el tope evita un ciclo sin fin", async () => {
    await expect(drainFeedAfterCursor(1000, async () => Promise.reject(new Error("red")))).rejects.toThrow("red");
    const feed = fakeFeed(ids(1001, 6000));
    const result = await drainFeedAfterCursor(1000, feed.fetchPage, { maxPages: 3 });
    expect(feed.calls).toHaveLength(3);
    expect(result.cursor).toBe(1600);
  });
});

test.describe("sesión del cursor por lector (EC-997)", () => {
  const start = { enabled: false, lector: null, session: 0 };
  test("encender empieza una sesión; sin cambios es el mismo objeto", () => {
    const on = nextCursorFeedSession(start, true, 9);
    expect(on).toEqual({ enabled: true, lector: 9, session: 1 });
    expect(nextCursorFeedSession(on, true, 9)).toBe(on);
  });
  test("cambiar de lector encendido empieza otra, también de null a un lector", () => {
    const sinLector = nextCursorFeedSession(start, true, null);
    const conLector = nextCursorFeedSession(sinLector, true, 24);
    expect(conLector.session).toBe(sinLector.session + 1);
    expect(nextCursorFeedSession(conLector, true, 9).session).toBe(conLector.session + 1);
  });
  test("apagar o cambiar de lector en pausa no empieza nada; volver a encender sí", () => {
    const on = nextCursorFeedSession(start, true, 9);
    const off = nextCursorFeedSession(on, false, 9);
    expect(off.session).toBe(on.session);
    const otroEnPausa = nextCursorFeedSession(off, false, 24);
    expect(otroEnPausa.session).toBe(on.session);
    expect(nextCursorFeedSession(otroEnPausa, true, 24).session).toBe(on.session + 1);
  });
});

test.describe("memoria de la captura entre Detener e Iniciar (EC-997)", () => {
  type Scan = { id: number; epc: string };
  /** Feed con el contrato de `scans/`: sin cursor, el más reciente; con cursor, `id` ascendente. */
  const feed = (rows: Scan[]) => async (cursor: number | null) =>
    serverPage(
      cursor,
      rows,
      cursor === null
        ? [...rows].sort((a, b) => b.id - a.id).slice(0, 1)
        : rows.filter((r) => r.id > cursor).sort((a, b) => a.id - b.id),
    );
  /** Un sondeo como el de `useRfidCursorScans`, y la entrega como la de `useRfidEpcFeed`. */
  const sondear = async (memory: RfidFeedMemory<Scan>, sesion: string, lector: number, rows: Scan[]) => {
    memory.empezar(sesion, lector);
    const next = await drainFeedAfterCursor(memory.cursor, feed(rows));
    memory.avanzar(sesion, next.cursor);
    memory.outbox.push(next.fresh);
  };
  const entregar = (memory: RfidFeedMemory<Scan>) => {
    const entregadas: number[] = [];
    entregarNuevas(memory.outbox.take(), memory.vistos, (s) => entregadas.push(s.id));
    return entregadas;
  };
  const viejas = Array.from({ length: 5 }, (_, i) => ({ id: 100 + i, epc: `OLD${i}` }));

  test("al reanudar sigue el cursor: entra lo leído en la pausa y lo ya contado no vuelve a sumar", async () => {
    const memory = new RfidFeedMemory<Scan>(true);
    const rows = [...viejas];
    await sondear(memory, "1:0", 9, rows);
    expect(entregar(memory)).toEqual([]);
    rows.push({ id: 105, epc: "A" }, { id: 106, epc: "B" });
    await sondear(memory, "1:0", 9, rows);
    expect(entregar(memory)).toEqual([105, 106]);
    // Detener: se leen C y D sin sondear, y A se vuelve a guardar (30 s después).
    rows.push({ id: 107, epc: "C" }, { id: 108, epc: "D" }, { id: 109, epc: "A" });
    // Iniciar: otro montaje, misma memoria.
    await sondear(memory, "2:0", 9, rows);
    expect(entregar(memory)).toEqual([107, 108]);
  });
  test("un sondeo en vuelo al detener no se pierde, ni se cuenta dos veces si la sesión nueva lo vuelve a pedir", async () => {
    const memory = new RfidFeedMemory<Scan>(true);
    const rows = [...viejas];
    await sondear(memory, "1:0", 9, rows);
    rows.push({ id: 105, epc: "A" }, { id: 106, epc: "B" });
    // El sondeo del montaje 1 sigue en vuelo cuando ya arrancó el montaje 2.
    memory.empezar("1:0", 9);
    const enVuelo = drainFeedAfterCursor(memory.cursor, feed(rows));
    await sondear(memory, "2:0", 9, rows);
    const tardio = await enVuelo;
    memory.avanzar("1:0", tardio.cursor);
    memory.outbox.push(tardio.fresh);
    expect(entregar(memory)).toEqual([105, 106]);
    expect(memory.cursor).toBe(106);
  });
  test("un formulario nuevo arranca con limite=1 y otro lector empieza de cero", async () => {
    const usada = new RfidFeedMemory<Scan>(true);
    const rows = [...viejas, { id: 105, epc: "A" }];
    await sondear(usada, "1:0", 9, rows);
    rows.push({ id: 106, epc: "B" });
    await sondear(usada, "1:0", 9, rows);
    expect(entregar(usada)).toEqual([106]);
    // Otro lector en el mismo formulario: cursor y EPC vistos desde cero.
    usada.empezar("1:1", 24);
    expect([usada.cursor, usada.vistos.size]).toEqual([null, 0]);
    // Otro formulario (memoria nueva): arranca, no entrega nada viejo.
    const nueva = new RfidFeedMemory<Scan>(true);
    await sondear(nueva, "3:0", 9, rows);
    expect(entregar(nueva)).toEqual([]);
    expect(nueva.cursor).toBe(106);
  });
  test("sin `continua` (el encuadre) cada sesión empieza de cero, como siempre", async () => {
    const memory = new RfidFeedMemory<Scan>(false);
    const rows = [...viejas];
    await sondear(memory, "1:1", 9, rows);
    rows.push({ id: 105, epc: "A" });
    await sondear(memory, "1:1", 9, rows);
    expect(entregar(memory)).toEqual([105]);
    rows.push({ id: 106, epc: "B" });
    // Pausa y reanuda: sesión nueva, arranca otra vez.
    await sondear(memory, "1:2", 9, rows);
    expect(entregar(memory)).toEqual([]);
    expect(memory.vistos.size).toBe(0);
  });
});

test.describe("aviso de sondeo fallido en la tira (EC-997)", () => {
  test("se enciende cuando falla un sondeo posterior y se apaga con la siguiente respuesta", async () => {
    let failed = false;
    const report = (value: boolean) => (failed = value);
    // La tira: "sin respuesta" si la sesión nunca respondió O el último sondeo falló.
    const indicador = (isInitialError: boolean) => isInitialError || failed;

    await withPollOutcome(async () => ({ fresh: 0 }), report);
    expect(indicador(false)).toBe(false);
    await expect(withPollOutcome(() => Promise.reject(new Error("red")), report)).rejects.toThrow("red");
    // Ya había respondido: `isInitialError` sigue en false, pero el aviso sí se enciende.
    expect(indicador(false)).toBe(true);
    await expect(withPollOutcome(async () => ({ fresh: 2 }), report)).resolves.toEqual({ fresh: 2 });
    expect(indicador(false)).toBe(false);
  });
  test("un corte en una página posterior no cuenta como fallo: el sondeo entregó lo recibido", async () => {
    let failed: boolean | null = null;
    let call = 0;
    const fetchPage = async (cursor: number | null) => {
      call += 1;
      if (call === 2) throw new Error("red");
      const scans = Array.from({ length: 200 }, (_, i) => ({ id: (cursor ?? 0) + i + 1 }));
      return serverPage(cursor, scans, scans);
    };
    await withPollOutcome(() => drainFeedAfterCursor(0, fetchPage), (value) => (failed = value));
    expect(failed).toBe(false);
  });
});

test.describe("antena solo con el lector resuelto (EC-997)", () => {
  test("nada se pide mientras el catálogo de lectores no responde", () => {
    // Primer render: catálogo en vuelo, `lectores` vacío y `lectorId` null.
    expect(rfidLectorListo({ catalogoResuelto: false, lectores: 0, lectorId: null })).toBe(false);
    expect(rfidLectorListo({ catalogoResuelto: false, lectores: 2, lectorId: 9 })).toBe(false);
  });
  test("con el catálogo: un lector o el elegido sí; varios sin elegir no", () => {
    expect(rfidLectorListo({ catalogoResuelto: true, lectores: 1, lectorId: 9 })).toBe(true);
    expect(rfidLectorListo({ catalogoResuelto: true, lectores: 2, lectorId: 24 })).toBe(true);
    expect(rfidLectorListo({ catalogoResuelto: true, lectores: 2, lectorId: null })).toBe(false);
  });
  test("un catálogo resuelto sin lista (backend sin el endpoint) lee de todos, como antes", () => {
    expect(rfidLectorListo({ catalogoResuelto: true, lectores: 0, lectorId: null })).toBe(true);
  });
  test("catálogo 404 lee de todos; otro fallo deja la antena apagada y avisa", () => {
    const sinEndpoint = estadoCatalogoLectores({ hasLoaded: false, isInitialError: false, noDisponible: true });
    expect(sinEndpoint).toEqual({ resuelto: true, fallido: false });
    expect(rfidLectorListo({ catalogoResuelto: sinEndpoint.resuelto, lectores: 0, lectorId: null })).toBe(true);

    const caido = estadoCatalogoLectores({ hasLoaded: false, isInitialError: true, noDisponible: false });
    expect(caido).toEqual({ resuelto: false, fallido: true });
    expect(rfidLectorListo({ catalogoResuelto: caido.resuelto, lectores: 0, lectorId: null })).toBe(false);

    // En vuelo: ni resuelto ni fallido. Ya cargado: un refetch fallido no lo apaga.
    expect(estadoCatalogoLectores({ hasLoaded: false, isInitialError: false, noDisponible: false })).toEqual({ resuelto: false, fallido: false });
    expect(estadoCatalogoLectores({ hasLoaded: true, isInitialError: false, noDisponible: false })).toEqual({ resuelto: true, fallido: false });
  });
});

test.describe("llave del cursor por montaje (EC-997)", () => {
  /** Lo que hace `useRfidCursorScans` con TanStack: misma forma de opciones, sin React. */
  const mountFeed = (client: QueryClient, mount: number, queryFn: () => Promise<{ fresh: number }>) => {
    const observer = new QueryObserver(client, {
      queryKey: rfidCursorScansKey(true, 9, mount, 0),
      queryFn,
      gcTime: 0,
      staleTime: 15 * 60 * 1000,
      retry: false,
    });
    return observer.subscribe(() => {});
  };

  test("Detener → Iniciar con un sondeo en vuelo: el montaje nuevo arranca de inmediato y no lo hereda", async () => {
    const client = new QueryClient();
    let release: (v: { fresh: number }) => void = () => {};
    const calls: string[] = [];
    const first = nextCursorFeedMount();
    const unmountFirst = mountFeed(client, first, () => {
      calls.push("primero");
      return new Promise((resolve) => (release = resolve));
    });
    unmountFirst();
    const second = nextCursorFeedMount();
    expect(second).not.toBe(first);
    const unmountSecond = mountFeed(client, second, async () => {
      calls.push("segundo");
      return { fresh: 0 };
    });
    await flush();
    expect(calls).toEqual(["primero", "segundo"]);

    // La consulta del primero se va de la caché al terminar su sondeo: nada se acumula.
    release({ fresh: 3 });
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(client.getQueryCache().find({ queryKey: rfidCursorScansKey(true, 9, first, 0) })).toBeUndefined();
    unmountSecond();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });
  test("con la llave de antes (sin montaje) el nuevo heredaba el sondeo en vuelo", async () => {
    const client = new QueryClient();
    const calls: string[] = [];
    const sameKey = () =>
      new QueryObserver(client, {
        queryKey: ["rfid-scans", "cursor", true, 9, 0],
        queryFn: () => {
          calls.push("sondeo");
          return new Promise<{ fresh: number }>(() => {});
        },
        gcTime: 0,
        staleTime: 15 * 60 * 1000,
      }).subscribe(() => {});
    sameKey()();
    sameKey();
    await flush();
    expect(calls).toEqual(["sondeo"]);
  });
});


test.describe("pausar a mitad de un sondeo con cursor no pierde lecturas", () => {
  test("lo que trae un sondeo en vuelo llega a la bandeja aunque se pause entre páginas", async () => {
    const rows = Array.from({ length: 450 }, (_, i) => ({ id: 1001 + i, epc: `E${1001 + i}` }));
    const outbox = new ScanOutbox<{ id: number; epc: string }>();
    let paused = false;
    const fetchPage = async (cursor: number | null) => {
      // El operador pausa mientras se piden las páginas 2 y 3.
      if (cursor !== null && cursor > 1000) paused = true;
      return serverPage(cursor, rows, rows.filter((r) => r.id > (cursor ?? 0)).slice(0, 200));
    };
    const result = await drainFeedAfterCursor(1000, fetchPage);
    outbox.push(result.fresh);
    expect(paused).toBe(true);
    // La entrega no depende de la pausa: todo, en orden, una sola vez.
    const delivered = outbox.take();
    expect(delivered.map((r) => r.id)).toEqual(rows.map((r) => r.id));
    expect(outbox.take()).toEqual([]);
    expect(result.cursor).toBe(1450);
  });
  test("la bandeja acumula varios sondeos en orden hasta que se vacía", () => {
    const outbox = new ScanOutbox<number>();
    outbox.push([1, 2]);
    outbox.push([3]);
    expect(outbox.take()).toEqual([1, 2, 3]);
  });
});


test.describe("estado de la lectura en el detalle", () => {
  test("una cola detenida apaga la lectura sin que nadie pause", () => {
    expect(isCapturing(true, "stopped")).toBe(false);
    expect(isCapturing(true, "failed")).toBe(true);
    expect(isCapturing(false, "idle")).toBe(false);
  });
  test("el panel se queda mientras haya algo por enviar o la cola se haya detenido", () => {
    expect(showsScanPanel(true, { pending: 0, status: "idle" })).toBe(true);
    expect(showsScanPanel(false, { pending: 0, status: "idle" })).toBe(false);
    expect(showsScanPanel(false, { pending: 5, status: "sending" })).toBe(true);
    expect(showsScanPanel(false, { pending: 0, status: "stopped" })).toBe(true);
  });
  test("abrir Cancelar apaga la lectura", () => {
    expect(nextCaptureState(true, "cancel-opened")).toEqual({ reading: false, refreshList: true });
    expect(nextCaptureState(false, "cancel-opened")).toEqual({ reading: false, refreshList: false });
  });
  test("encender, pausar y cerrar", () => {
    expect(nextCaptureState(true, "start")).toEqual({ reading: true, refreshList: false });
    expect(nextCaptureState(true, "pause")).toEqual({ reading: false, refreshList: true });
    expect(nextCaptureState(false, "dialog-closed")).toEqual({ reading: false, refreshList: true });
  });
});

test.describe("tira de la antena con tandas grandes (EC-997)", () => {
  type Entrada = { id: number; ok: boolean };
  test("una tanda de 2000 lecturas: un solo aviso al terminar, lista recortada y totales exactos", () => {
    const scans = Array.from({ length: 2000 }, (_, i) => ({ id: i + 1, epc: `E${i + 1}` }));
    const tanda: Entrada[] = [];
    let actualizaciones = 0;
    let registro = registroVacio<Entrada>();
    const vistos = new Set<string>();
    // Lo que hace la tira: acumula cada lectura y agrega la tanda en `onFin`.
    entregarNuevas(
      scans,
      vistos,
      (s) => tanda.push({ id: s.id, ok: s.id % 4 !== 0 }),
      () => {
        actualizaciones += 1;
        registro = agregarDetectadas(registro, tanda.splice(0), (e) => e.ok);
      },
    );
    expect(actualizaciones).toBe(1);
    expect(registro.total).toBe(2000);
    expect(registro.sumadas).toBe(1500);
    expect(registro.recientes).toHaveLength(RFID_DETECTADAS_VISIBLES);
    expect(registro.recientes[0].id).toBe(2000);
    expect(registro.recientes.at(-1)?.id).toBe(2000 - RFID_DETECTADAS_VISIBLES + 1);
  });
  test("las tandas se acumulan; sin lecturas nuevas no hay aviso", () => {
    let registro = agregarDetectadas(registroVacio<Entrada>(), [{ id: 1, ok: true }, { id: 2, ok: false }], (e) => e.ok);
    registro = agregarDetectadas(registro, [{ id: 3, ok: true }], (e) => e.ok);
    expect(registro).toEqual({ recientes: [{ id: 3, ok: true }, { id: 2, ok: false }, { id: 1, ok: true }], total: 3, sumadas: 2 });
    let avisos = 0;
    entregarNuevas([{ epc: "A" }], new Set(["A"]), () => {}, () => (avisos += 1));
    expect(avisos).toBe(0);
  });
});
