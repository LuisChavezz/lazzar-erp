import { expect, test } from "@playwright/test";
import { sendZplToDevice } from "@/src/features/rfid-labels/utils/sendZplToDevice";

/** Envío a Browser Print con un equipo falso; nunca se habla con un agente real. */

type Send = BrowserPrintDevice["send"];
const device = (send: Send) => ({ uid: "Z", name: "Zebra", send }) as BrowserPrintDevice;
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
