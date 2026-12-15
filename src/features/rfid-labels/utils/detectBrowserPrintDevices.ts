import { deviceKey } from "./browserPrintDevice";

/**
 * Espera máxima de la detección (EC-1104). El SDK no pone timeout ni garantiza
 * que llegue alguno de sus callbacks: si el agente acepta la conexión y nunca
 * responde, la detección se quedaba en "Detectando impresoras..." para siempre.
 * Mismo tope que el envío de una etiqueta (`SEND_LABEL_TIMEOUT_MS`).
 */
export const DETECT_DEVICES_TIMEOUT_MS = 15000;

/** Detalle que se muestra cuando la detección vence su tope. */
export const DETECT_DEVICES_TIMEOUT_DETAIL = "Browser Print no respondió a tiempo.";

/** Desenlace de una detección. `failure` solo cuando el SDK falló o venció el tope. */
export interface DetectDevicesResult {
  status: "detectado" | "sin-impresoras" | "no-detectado";
  /** Sin duplicados; la predeterminada del sistema, si la hay, va primera. */
  devices: BrowserPrintDevice[];
  failure?: { detail: unknown; timedOut: boolean };
}

/**
 * Detecta las impresoras (`getDefaultDevice` → `getLocalDevices`) y resuelve
 * (nunca rechaza, ni aunque el SDK lance) con el desenlace. Gana el PRIMERO en llegar —el final de la
 * cadena, un error o el watchdog— y los callbacks tardíos del SDK se ignoran.
 *
 * Ante un error o el tope: si `getDefaultDevice` sí respondió con un equipo, el
 * agente está vivo y se conserva lo detectado (`detectado`); si no, es
 * `no-detectado`.
 */
export function detectBrowserPrintDevices(
  sdk: BrowserPrintApi,
  timeoutMs: number = DETECT_DEVICES_TIMEOUT_MS,
): Promise<DetectDevicesResult> {
  return new Promise((resolve) => {
    let settled = false;
    const found: BrowserPrintDevice[] = [];

    const settle = (result: DetectDevicesResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const addDevice = (device: BrowserPrintDevice | null | undefined) => {
      if (!device) return;
      if (!found.some((item) => deviceKey(item) === deviceKey(device))) {
        found.push(device);
      }
    };

    const fail = (detail: unknown, timedOut: boolean) =>
      settle({
        status: found.length > 0 ? "detectado" : "no-detectado",
        devices: [...found],
        failure: { detail, timedOut },
      });

    const timer = setTimeout(() => fail(DETECT_DEVICES_TIMEOUT_DETAIL, true), timeoutMs);

    // Un SDK a medio cargar puede lanzar en vez de llamar a sus callbacks: se
    // resuelve por el mismo camino de fallo, nunca como una promesa rechazada.
    try {
      sdk.getDefaultDevice(
        "printer",
        (defaultDevice) => {
          if (settled) return;
          addDevice(defaultDevice);

          try {
            sdk.getLocalDevices(
              (deviceList) => {
                if (settled) return;
                (deviceList ?? []).forEach(addDevice);
                settle({
                  status: found.length > 0 ? "detectado" : "sin-impresoras",
                  devices: [...found],
                });
              },
              (detail) => fail(detail, false),
              "printer",
            );
          } catch (error) {
            fail(error, false);
          }
        },
        (detail) => fail(detail, false),
      );
    } catch (error) {
      fail(error, false);
    }
  });
}
