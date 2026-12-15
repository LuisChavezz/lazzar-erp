import { expect, test } from "@playwright/test";
import http from "node:http";
import Module from "node:module";
import type { AddressInfo } from "node:net";
import { AxiosError } from "axios";
import type { AxiosInstance } from "axios";
import { DEFAULT_REQUEST_TIMEOUT_MS } from "@/src/constants/httpTimeouts";
import {
  embroideryImagesClient,
  fetchEmbroideryImages,
  uploadEmbroideryImage,
} from "@/src/features/quotes/services/ngrok.actions";
import { isRequestTimeoutError, REQUEST_TIMEOUT_MESSAGE } from "@/src/utils/requestTimeout";
import { isNonJsonResponseError } from "@/src/utils/assertJsonResponse";
import {
  embroideryGalleryErrorMessage,
  GALLERY_INLINE_ERROR_FALLBACK,
  GALLERY_TOAST_ERROR_FALLBACK,
} from "@/src/features/quotes/constants/embroideryGalleryErrors";

/**
 * EC-1104 (#531): el cliente del túnel de imágenes (`ngrok_api`, server-only)
 * y el de los Route Handlers de `/api/embroidery-images` llevan el tope por
 * defecto con `clarifyTimeoutError`, y la galería y la subida terminan con el
 * mensaje de tiempo agotado. Contra un servidor que acepta la conexión y no
 * responde.
 */

/**
 * `server-only` lo resuelve el compilador de Next; en Node no existe el
 * paquete. Para importar `ngrok.api.ts` se resuelve a su módulo vacío, solo
 * durante un `require` síncrono (un `import()` dinámico resolvía fuera de la
 * ventana del parche).
 */
const loadNgrokApi = (): AxiosInstance => {
  const moduleWithResolver = Module as unknown as {
    _resolveFilename: (this: unknown, ...args: unknown[]) => string;
  };
  const original = moduleWithResolver._resolveFilename;
  const emptyServerOnly = require.resolve("next/dist/compiled/server-only/empty.js");
  moduleWithResolver._resolveFilename = function (this: unknown, ...args: unknown[]) {
    return args[0] === "server-only" ? emptyServerOnly : original.apply(this, args);
  };
  try {
    // Síncrono a propósito: el parche de `server-only` solo vive en esta ventana.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("@/src/api/ngrok.api").ngrok_api;
  } finally {
    moduleWithResolver._resolveFilename = original;
  }
};

/** Servidor que acepta todo y nunca responde. */
const withHangingServer = async (run: (baseURL: string) => Promise<void>) => {
  const server = http.createServer(() => {});
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
};

test("ngrok_api lleva el tope por defecto y su timeout llega como ETIMEDOUT", async () => {
  const ngrokApi = loadNgrokApi();
  expect(ngrokApi.defaults.timeout).toBe(DEFAULT_REQUEST_TIMEOUT_MS);
  expect(ngrokApi.defaults.transitional).toMatchObject({ clarifyTimeoutError: true });

  const previousEnv = {
    base: process.env.NEXT_PUBLIC_NGROK_BASE_URL,
    token: process.env.NGROK_API_TOKEN,
  };
  try {
    await withHangingServer(async (baseURL) => {
      process.env.NEXT_PUBLIC_NGROK_BASE_URL = baseURL;
      process.env.NGROK_API_TOKEN = "token-de-prueba";
      const failure = await ngrokApi
        .get("/api/vendedor/imagenes", { adapter: "http", timeout: 200 })
        .catch((error: unknown) => error);
      expect((failure as AxiosError).code).toBe(AxiosError.ETIMEDOUT);
      expect(isRequestTimeoutError(failure)).toBe(true);
    });
  } finally {
    if (previousEnv.base === undefined) delete process.env.NEXT_PUBLIC_NGROK_BASE_URL;
    else process.env.NEXT_PUBLIC_NGROK_BASE_URL = previousEnv.base;
    if (previousEnv.token === undefined) delete process.env.NGROK_API_TOKEN;
    else process.env.NGROK_API_TOKEN = previousEnv.token;
  }
});

test.describe("galería y subida desde el navegador", () => {
  const previous = {
    baseURL: embroideryImagesClient.defaults.baseURL,
    adapter: embroideryImagesClient.defaults.adapter,
    timeout: embroideryImagesClient.defaults.timeout,
  };
  test.afterEach(() => {
    Object.assign(embroideryImagesClient.defaults, previous);
  });

  test("el cliente lleva el tope por defecto con clarifyTimeoutError", () => {
    expect(embroideryImagesClient.defaults.timeout).toBe(DEFAULT_REQUEST_TIMEOUT_MS);
    expect(embroideryImagesClient.defaults.transitional).toMatchObject({ clarifyTimeoutError: true });
  });

  test("la galería que no responde termina con el mensaje de tiempo agotado", async () => {
    await withHangingServer(async (baseURL) => {
      Object.assign(embroideryImagesClient.defaults, { baseURL, adapter: "http", timeout: 200 });
      await expect(fetchEmbroideryImages()).rejects.toThrow(REQUEST_TIMEOUT_MESSAGE);
    });
  });

  test("la subida pasa el tope lento por llamada", async () => {
    let sentTimeout: number | undefined;
    embroideryImagesClient.defaults.adapter = async (config) => {
      sentTimeout = config.timeout;
      throw new AxiosError("timeout of 120000ms exceeded", AxiosError.ETIMEDOUT, config);
    };
    const file = new File([new Uint8Array([0xff, 0xd8])], "arte.jpg", { type: "image/jpeg" });
    await expect(uploadEmbroideryImage({ file, currentPath: "/Bordados" })).rejects.toThrow(
      REQUEST_TIMEOUT_MESSAGE,
    );
    expect(sentTimeout).toBe(120_000);
  });

  test("un 504 del Route Handler muestra su { error }", async () => {
    embroideryImagesClient.defaults.adapter = async (config) => {
      throw new AxiosError("Request failed with status code 504", AxiosError.ERR_BAD_RESPONSE, config, null, {
        status: 504,
        statusText: "",
        headers: {},
        config,
        data: { error: REQUEST_TIMEOUT_MESSAGE },
      });
    };
    await expect(fetchEmbroideryImages()).rejects.toThrow(REQUEST_TIMEOUT_MESSAGE);
  });
});

test.describe("mensaje del fallo de la galería en línea y en el toast (EC-1104)", () => {
  const previous = {
    baseURL: embroideryImagesClient.defaults.baseURL,
    adapter: embroideryImagesClient.defaults.adapter,
    timeout: embroideryImagesClient.defaults.timeout,
  };
  test.afterEach(() => {
    Object.assign(embroideryImagesClient.defaults, previous);
  });

  test("un túnel colgado muestra el mensaje de tiempo agotado en los dos avisos", async () => {
    await withHangingServer(async (baseURL) => {
      Object.assign(embroideryImagesClient.defaults, { baseURL, adapter: "http", timeout: 200 });
      const failure = await fetchEmbroideryImages().catch((error: unknown) => error);
      expect(embroideryGalleryErrorMessage(failure, GALLERY_INLINE_ERROR_FALLBACK)).toBe(REQUEST_TIMEOUT_MESSAGE);
      expect(embroideryGalleryErrorMessage(failure, GALLERY_TOAST_ERROR_FALLBACK)).toBe(REQUEST_TIMEOUT_MESSAGE);
    });
  });

  test("sin error disponible quedan los textos de siempre", () => {
    expect(embroideryGalleryErrorMessage(undefined, GALLERY_INLINE_ERROR_FALLBACK)).toBe(
      "No se pudo conectar al servidor.",
    );
    expect(embroideryGalleryErrorMessage(null, GALLERY_TOAST_ERROR_FALLBACK)).toBe(
      "No se pudieron cargar las imágenes del servidor.",
    );
  });
});

/** Servidor que responde a todo con una página HTML y 200 (la intersticial de ngrok). */
const withHtmlServer = async (run: (baseURL: string) => Promise<void>) => {
  const server = http.createServer((_req, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end("<!DOCTYPE html><html><body>ngrok</body></html>");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
};

test("ngrok_api rechaza una página HTML con 200 en vez de entregarla como datos", async () => {
  const ngrokApi = loadNgrokApi();
  const previousEnv = { base: process.env.NEXT_PUBLIC_NGROK_BASE_URL, token: process.env.NGROK_API_TOKEN };
  try {
    await withHtmlServer(async (baseURL) => {
      process.env.NEXT_PUBLIC_NGROK_BASE_URL = baseURL;
      process.env.NGROK_API_TOKEN = "token-de-prueba";
      const failure = await ngrokApi.get("/api/vendedor/imagenes", { adapter: "http" }).catch((error: unknown) => error);
      expect(isNonJsonResponseError(failure)).toBe(true);
    });
  } finally {
    if (previousEnv.base === undefined) delete process.env.NEXT_PUBLIC_NGROK_BASE_URL;
    else process.env.NEXT_PUBLIC_NGROK_BASE_URL = previousEnv.base;
    if (previousEnv.token === undefined) delete process.env.NGROK_API_TOKEN;
    else process.env.NGROK_API_TOKEN = previousEnv.token;
  }
});

test("el cliente del navegador rechaza una página HTML con 200 y la galería cae a su mensaje", async () => {
  const previous = { baseURL: embroideryImagesClient.defaults.baseURL, adapter: embroideryImagesClient.defaults.adapter };
  try {
    await withHtmlServer(async (baseURL) => {
      Object.assign(embroideryImagesClient.defaults, { baseURL, adapter: "http" });
      await expect(fetchEmbroideryImages()).rejects.toThrow("No se pudieron cargar las imágenes del servidor.");
      const upload = embroideryImagesClient.post("/api/embroidery-images/upload", {}).catch((error: unknown) => error);
      expect(isNonJsonResponseError(await upload)).toBe(true);
    });
  } finally {
    Object.assign(embroideryImagesClient.defaults, previous);
  }
});
