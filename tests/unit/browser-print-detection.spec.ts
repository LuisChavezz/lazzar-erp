import { expect, test } from "@playwright/test";
import {
  DETECT_DEVICES_TIMEOUT_DETAIL,
  DETECT_DEVICES_TIMEOUT_MS,
  detectBrowserPrintDevices,
} from "@/src/features/rfid-labels/utils/detectBrowserPrintDevices";
import { SEND_LABEL_TIMEOUT_MS } from "@/src/features/rfid-labels/utils/sendZplToDevice";

/**
 * EC-1104 (#531): la detección de impresoras de Browser Print
 * (`getDefaultDevice` → `getLocalDevices`) tiene un watchdog de 15 s, el mismo
 * tope que el envío de una etiqueta. Con un SDK falso que responde, falla o se
 * queda mudo; nunca se habla con un agente real.
 */

const zebra = (uid: string): BrowserPrintDevice => ({ uid, name: `Zebra ${uid}` }) as BrowserPrintDevice;

type Step =
  | { kind: "ok"; value: BrowserPrintDevice | null | BrowserPrintDevice[] }
  | { kind: "error"; detail: unknown }
  | { kind: "silent" };

/**
 * SDK falso: cada método responde según su paso. Con `lateMs`, un
 * `getDefaultDevice` mudo responde con un equipo DESPUÉS de ese tiempo.
 * `localCalls` cuenta las llamadas a `getLocalDevices`.
 */
const fakeSdk = (defaultStep: Step, localStep: Step, lateMs?: number) => {
  const calls = { local: 0 };
  const sdk = {
    getDefaultDevice: (_type: string, success: (d: BrowserPrintDevice | null) => void, error?: (d: unknown) => void) => {
      if (defaultStep.kind === "ok") success(defaultStep.value as BrowserPrintDevice | null);
      else if (defaultStep.kind === "error") error?.(defaultStep.detail);
      else if (lateMs !== undefined) setTimeout(() => success(zebra("tarde")), lateMs);
    },
    getLocalDevices: (success: (d: BrowserPrintDevice[]) => void, error?: (d: unknown) => void) => {
      calls.local += 1;
      if (localStep.kind === "ok") success(localStep.value as BrowserPrintDevice[]);
      else if (localStep.kind === "error") error?.(localStep.detail);
    },
  };
  return Object.assign(sdk as unknown as BrowserPrintApi, { calls });
};

test("el tope es de 15 s, igual que el envío de una etiqueta", () => {
  expect(DETECT_DEVICES_TIMEOUT_MS).toBe(15_000);
  expect(DETECT_DEVICES_TIMEOUT_MS).toBe(SEND_LABEL_TIMEOUT_MS);
});

test("con el agente mudo termina como no-detectado al vencer el tope", async () => {
  const started = Date.now();
  const result = await detectBrowserPrintDevices(fakeSdk({ kind: "silent" }, { kind: "silent" }), 40);
  expect(Date.now() - started).toBeLessThan(2_000);
  expect(result).toEqual({
    status: "no-detectado",
    devices: [],
    failure: { detail: DETECT_DEVICES_TIMEOUT_DETAIL, timedOut: true },
  });
});

test("si la predeterminada respondió y getLocalDevices se colgó, conserva lo detectado", async () => {
  const result = await detectBrowserPrintDevices(
    fakeSdk({ kind: "ok", value: zebra("A") }, { kind: "silent" }),
    40,
  );
  expect(result.status).toBe("detectado");
  expect(result.devices.map((d) => d.uid)).toEqual(["A"]);
  expect(result.failure?.timedOut).toBe(true);
});

test("un callback tardío del SDK se ignora: no sigue la cadena ni cambia el desenlace", async () => {
  const sdk = fakeSdk({ kind: "silent" }, { kind: "ok", value: [zebra("A")] }, 60);
  const result = await detectBrowserPrintDevices(sdk, 20);
  // La predeterminada responde 40 ms después del tope.
  await new Promise((resolve) => setTimeout(resolve, 120));
  expect(result.status).toBe("no-detectado");
  expect(result.devices).toEqual([]);
  expect(sdk.calls.local).toBe(0);
});

test("el camino normal: predeterminada primero, sin duplicados, y sin impresoras", async () => {
  const found = await detectBrowserPrintDevices(
    fakeSdk({ kind: "ok", value: zebra("B") }, { kind: "ok", value: [zebra("A"), zebra("B")] }),
    1_000,
  );
  expect(found.status).toBe("detectado");
  expect(found.devices.map((d) => d.uid)).toEqual(["B", "A"]);
  expect(found.failure).toBeUndefined();

  const none = await detectBrowserPrintDevices(fakeSdk({ kind: "ok", value: null }, { kind: "ok", value: [] }), 1_000);
  expect(none).toEqual({ status: "sin-impresoras", devices: [] });
});

test("un error del SDK termina antes del tope con su detalle", async () => {
  const result = await detectBrowserPrintDevices(fakeSdk({ kind: "error", detail: "" }, { kind: "silent" }), 60_000);
  expect(result).toEqual({ status: "no-detectado", devices: [], failure: { detail: "", timedOut: false } });
});

test("un SDK que lanza al detectar termina como no-detectado, sin rechazar", async () => {
  const throwing = {
    getDefaultDevice: () => {
      throw new TypeError("BrowserPrint a medio cargar");
    },
    getLocalDevices: () => {},
  } as unknown as BrowserPrintApi;
  const result = await detectBrowserPrintDevices(throwing, 60_000);
  expect(result.status).toBe("no-detectado");
  expect(result.failure?.timedOut).toBe(false);
  expect(result.failure?.detail).toBeInstanceOf(TypeError);
});

test("si getLocalDevices lanza, se conserva la predeterminada que ya respondió", async () => {
  const sdk = {
    getDefaultDevice: (_type: string, success: (d: BrowserPrintDevice | null) => void) => success(zebra("A")),
    getLocalDevices: () => {
      throw new TypeError("BrowserPrint a medio cargar");
    },
  } as unknown as BrowserPrintApi;
  const result = await detectBrowserPrintDevices(sdk, 60_000);
  expect(result.status).toBe("detectado");
  expect(result.devices.map((d) => d.uid)).toEqual(["A"]);
});
