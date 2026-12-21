import { expect, test } from "@playwright/test";
import { sendZplBatch } from "@/src/features/rfid-labels/utils/sendZplBatch";
import { sendZplToDevice } from "@/src/features/rfid-labels/utils/sendZplToDevice";

/** Envío a Browser Print con un equipo falso; nunca se habla con un agente real. */

type Send = BrowserPrintDevice["send"];
const device = (send: Send) => ({ uid: "Z", name: "Zebra", send }) as BrowserPrintDevice;
const ok: Send = (_zpl, success) => success?.("");
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("éxito y error del SDK", async () => {
  const received: string[] = [];
  expect(await sendZplToDevice(device((zpl, success) => { received.push(zpl); success?.(""); }), "^XA^XZ")).toEqual({ ok: true });
  expect(received).toEqual(["^XA^XZ"]);
  expect(await sendZplToDevice(device((_zpl, _success, error) => error?.("Sin papel")), "A")).toEqual({
    ok: false, detail: "Sin papel", timedOut: false,
  });
});

test("sin respuesta vence el tope, y una respuesta tardía no cambia el desenlace", async () => {
  const result = sendZplToDevice(device((_zpl, success) => { setTimeout(() => success?.(""), 40); }), "A", 10);
  expect(await result).toEqual({ ok: false, detail: null, timedOut: true });
  await wait(60);
  expect(await result).toEqual({ ok: false, detail: null, timedOut: true });
});

test("si el SDK lanza, resuelve con un fallo y no deja vivo el watchdog", async () => {
  const cleared: unknown[] = [];
  const original = globalThis.clearTimeout;
  globalThis.clearTimeout = ((id: Parameters<typeof clearTimeout>[0]) => { cleared.push(id); original(id); }) as typeof clearTimeout;
  try {
    const result = await sendZplToDevice(device(() => { throw new Error("El agente se cerró"); }), "A");
    expect(result).toEqual({ ok: false, detail: "El agente se cerró", timedOut: false });
    expect(cleared).toHaveLength(1);
  } finally {
    globalThis.clearTimeout = original;
  }
});

test("el lote sale en orden, uno por uno", async () => {
  const events: string[] = [];
  const target = device((zpl, success) => {
    events.push(`envía ${zpl}`);
    setTimeout(() => { events.push(`confirma ${zpl}`); success?.(""); }, 5);
  });
  const progress: string[] = [];
  const result = await sendZplBatch(target, ["A", "B", "C"], { onProgress: (current, total) => progress.push(`${current}/${total}`) });
  expect(result).toEqual({ sent: 3, total: 3, failure: null, stopped: false });
  expect(events).toEqual(["envía A", "confirma A", "envía B", "confirma B", "envía C", "confirma C"]);
  expect(progress).toEqual(["1/3", "2/3", "3/3"]);
});

test("se detiene en el primer error", async () => {
  const received: string[] = [];
  const result = await sendZplBatch(device((zpl, success, error) => {
    received.push(zpl);
    if (zpl === "B") error?.("Atasco"); else success?.("");
  }), ["A", "B", "C"]);
  expect(result).toEqual({ sent: 1, total: 3, failure: { detail: "Atasco", timedOut: false }, stopped: false });
  expect(received).toEqual(["A", "B"]);
});

test("shouldStop corta el lote después del envío en curso", async () => {
  const received: string[] = [];
  const result = await sendZplBatch(device((zpl, success) => { received.push(zpl); ok(zpl, success); }), ["A", "B"], {
    shouldStop: () => received.length === 1,
  });
  expect(result).toEqual({ sent: 1, total: 2, failure: null, stopped: true });
  expect(received).toEqual(["A"]);
});
