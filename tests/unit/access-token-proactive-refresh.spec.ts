import { expect, test } from "@playwright/test";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { AxiosError, CanceledError } from "axios";
import { api } from "@/src/api/api";
import {
  resetRefreshStateForTests,
  setProactiveRefreshWaitMsForTests,
  v1_api,
} from "@/src/api/v1.api";
import {
  ACCESS_EXPIRATION_STORAGE_KEY,
  isAccessTokenExpiring,
  localAccessExpiration,
  readAccessExpiration,
} from "@/src/features/auth/utils/accessTokenExpiration";
import {
  enterNewSession,
  resetSignOutPageState,
  SERVER_LOGOUT_PATH,
  signOutToLogin,
} from "@/src/features/auth/utils/clientSessionState";

/**
 * EC-1060: `v1_api` renueva el access token ANTES de pedir cuando conoce su
 * vencimiento (guardado en hora local al recibir el login o cada refresh),
 * comparte un solo refresh entre todas las peticiones, no repite el refresh
 * por un 401 de una petición que salió antes del último, espera el refresh
 * previo a lo más un tope, y sin vencimiento conocido se comporta como antes
 * (refresh al primer 401).
 */

type Globals = { window?: unknown };
const globals = globalThis as unknown as Globals;

/** `window` mínimo: `localStorage` en un Map y un `location` que registra la navegación. */
const installWindow = () => {
  const items = new Map<string, string>();
  const location = { href: "", replace: (url: string) => void (location.href = url) };
  globals.window = {
    localStorage: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    },
    location,
  };
  return { items, location };
};

const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

/** JWT sin firma válida, con el `iat`/`exp` dados (en segundos). */
const fakeJwt = (iat: number, exp: number) => {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "HS256", typ: "JWT" })}.${part({ iat, exp, token_type: "access" })}.firma`;
};

type Backend = {
  /** ¿La cookie de acceso que "lleva" el navegador vale? El refresh la renueva. */
  tokenValid: boolean;
  /** Estado HTTP del refresh: 200 renueva; 401 lo rechaza; 500 es un fallo del servidor. */
  refreshStatus: number;
  refreshDelay: number;
  /** Retraso (ms) de la respuesta por ruta; el 401 se decide al LLEGAR la petición. */
  delays: Record<string, number>;
  log: string[];
  refreshCalls: number;
  unauthorized: number;
  refreshExpiration: string;
  refreshAccess: string;
};

const startBackend = async (initial: Partial<Backend>) => {
  const state: Backend = {
    tokenValid: false,
    refreshStatus: 200,
    refreshDelay: 0,
    delays: {},
    log: [],
    refreshCalls: 0,
    unauthorized: 0,
    refreshExpiration: iso(15 * 60_000),
    refreshAccess: "",
    ...initial,
  };
  const server = http.createServer((req, res) => {
    const url = req.url ?? "";
    state.log.push(url);
    res.setHeader("Content-Type", "application/json");
    if (url === "/auth/token/refresh/") {
      state.refreshCalls += 1;
      setTimeout(() => {
        res.statusCode = state.refreshStatus;
        if (state.refreshStatus !== 200) {
          return res.end(JSON.stringify({ detail: "refresh no válido" }));
        }
        state.tokenValid = true;
        res.end(JSON.stringify({ access: state.refreshAccess, access_expiration: state.refreshExpiration }));
      }, state.refreshDelay);
      return;
    }
    const valid = state.tokenValid;
    setTimeout(() => {
      if (!valid) {
        state.unauthorized += 1;
        res.statusCode = 401;
        return res.end(JSON.stringify({ detail: "token expirado" }));
      }
      res.end(JSON.stringify({ ok: true }));
    }, state.delays[url] ?? 0);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const baseURL = `http://127.0.0.1:${port}`;

  const previousApi = { baseURL: api.defaults.baseURL, adapter: api.defaults.adapter, timeout: api.defaults.timeout };
  const previousV1 = { baseURL: v1_api.defaults.baseURL, adapter: v1_api.defaults.adapter };
  Object.assign(api.defaults, { baseURL, adapter: "http", timeout: 2_000 });
  Object.assign(v1_api.defaults, { baseURL, adapter: "http" });

  const stop = async () => {
    Object.assign(api.defaults, previousApi);
    Object.assign(v1_api.defaults, previousV1);
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  return { state, stop };
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const previousWindow = globals.window;

test.beforeEach(() => {
  resetRefreshStateForTests();
  resetSignOutPageState();
  setProactiveRefreshWaitMsForTests();
});

test.afterEach(() => {
  globals.window = previousWindow;
  resetRefreshStateForTests();
  resetSignOutPageState();
  setProactiveRefreshWaitMsForTests();
});

for (const [label, offset] of [
  ["vencido", -60_000],
  ["a menos de 30 s de vencer", 10_000],
] as const) {
  test(`token ${label}: un solo refresh antes de las peticiones concurrentes y ningún 401`, async () => {
    const { items } = installWindow();
    items.set(ACCESS_EXPIRATION_STORAGE_KEY, iso(offset));
    const { state, stop } = await startBackend({ tokenValid: false });
    try {
      const results = await Promise.all([
        v1_api.get("/uno/"),
        v1_api.get("/dos/"),
        v1_api.get("/tres/"),
      ]);
      expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
      expect(state.refreshCalls).toBe(1);
      expect(state.unauthorized).toBe(0);
      expect(state.log[0]).toBe("/auth/token/refresh/");
      // Sin JWT legible en la respuesta, queda la fecha del servidor (el reloj local la ve vigente).
      expect(readAccessExpiration()).toBe(Date.parse(state.refreshExpiration));
    } finally {
      await stop();
    }
  });
}

test("token vigente: ninguna llamada a refresh", async () => {
  const { items } = installWindow();
  items.set(ACCESS_EXPIRATION_STORAGE_KEY, iso(10 * 60_000));
  const { state, stop } = await startBackend({ tokenValid: true });
  try {
    await Promise.all([v1_api.get("/uno/"), v1_api.get("/dos/")]);
    expect(state.refreshCalls).toBe(0);
    expect(state.log).toEqual(expect.arrayContaining(["/uno/", "/dos/"]));
  } finally {
    await stop();
  }
});

for (const [label, stored] of [
  ["sin vencimiento guardado", undefined],
  ["con un vencimiento ilegible", "no-es-una-fecha"],
] as const) {
  test(`${label}: se comporta como antes (401, un refresh y reintento)`, async () => {
    const { items } = installWindow();
    if (stored !== undefined) items.set(ACCESS_EXPIRATION_STORAGE_KEY, stored);
    expect(isAccessTokenExpiring()).toBe(false);
    const { state, stop } = await startBackend({ tokenValid: false });
    try {
      const results = await Promise.all([v1_api.get("/uno/"), v1_api.get("/dos/"), v1_api.get("/tres/")]);
      expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
      expect(state.unauthorized).toBe(3);
      expect(state.refreshCalls).toBe(1);
    } finally {
      await stop();
    }
  });
}

test.describe("vencimiento en hora local con el reloj adelantado 1 h", () => {
  const HOUR = 60 * 60_000;
  const LIFETIME_S = 15 * 60;

  test("con el JWT en la respuesta: recepción local + (exp - iat)", () => {
    const serverNowS = Math.floor(Date.now() / 1000);
    const localNow = Date.now() + HOUR;
    const expiration = localAccessExpiration(
      { access: fakeJwt(serverNowS, serverNowS + LIFETIME_S), access_expiration: iso(LIFETIME_S * 1000) },
      localNow
    );
    expect(expiration).toBe(localNow + LIFETIME_S * 1000);
  });

  test("sin JWT legible: descarta una fecha que el reloj local ya da por vencida", () => {
    const localNow = Date.now() + HOUR;
    expect(localAccessExpiration({ access: "", access_expiration: iso(LIFETIME_S * 1000) }, localNow)).toBeNull();
    expect(localAccessExpiration({ access: "no.es-jwt", access_expiration: "basura" }, localNow)).toBeNull();
  });

  test("tras un refresh queda un vencimiento local y la siguiente petición no vuelve a renovar", async () => {
    const { items } = installWindow();
    items.set(ACCESS_EXPIRATION_STORAGE_KEY, iso(-60_000));
    const serverNowS = Math.floor(Date.now() / 1000) - HOUR / 1000; // el servidor va 1 h "atrás"
    const { state, stop } = await startBackend({
      tokenValid: false,
      refreshAccess: fakeJwt(serverNowS, serverNowS + LIFETIME_S),
      refreshExpiration: new Date((serverNowS + LIFETIME_S) * 1000).toISOString(),
    });
    try {
      const before = Date.now();
      await v1_api.get("/uno/");
      const stored = readAccessExpiration() ?? 0;
      expect(stored).toBeGreaterThanOrEqual(before + LIFETIME_S * 1000);
      await v1_api.get("/dos/");
      expect(state.refreshCalls).toBe(1);
    } finally {
      await stop();
    }
  });
});

test("una petición lanzada con el refresh en curso lo espera: un refresh y ningún 401", async () => {
  const { items } = installWindow();
  items.set(ACCESS_EXPIRATION_STORAGE_KEY, iso(-60_000));
  const { state, stop } = await startBackend({ tokenValid: false, refreshDelay: 300 });
  try {
    const first = v1_api.get("/primera/");
    await sleep(100); // el refresh previo ya está en vuelo
    const late = await v1_api.get("/tarde/");
    expect(late.status).toBe(200);
    expect((await first).status).toBe(200);
    expect(state.refreshCalls).toBe(1);
    expect(state.unauthorized).toBe(0);
  } finally {
    await stop();
  }
});

test("un 401 con otro refresh en curso se une a él", async () => {
  installWindow();
  // `/rapida/` recibe su 401 y lanza un refresh lento; el 401 de `/lenta/`
  // llega mientras ese refresh sigue en curso.
  const { state, stop } = await startBackend({ tokenValid: false, refreshDelay: 300, delays: { "/lenta/": 100 } });
  try {
    const results = await Promise.all([v1_api.get("/rapida/"), v1_api.get("/lenta/")]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(state.unauthorized).toBe(2);
    expect(state.refreshCalls).toBe(1);
  } finally {
    await stop();
  }
});

test("el 401 de una petición enviada antes del último refresh se reintenta sin otro refresh", async () => {
  installWindow();
  // `/lenta/` sale con el token viejo, pero su 401 llega cuando el refresh que
  // lanzó `/rapida/` ya terminó.
  const { state, stop } = await startBackend({ tokenValid: false, delays: { "/lenta/": 300 } });
  try {
    const results = await Promise.all([v1_api.get("/lenta/"), v1_api.get("/rapida/")]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(state.unauthorized).toBe(2);
    expect(state.refreshCalls).toBe(1);
  } finally {
    await stop();
  }
});

test.describe("tope de espera del refresh previo", () => {
  test("pasado el tope, la petición sale sin abortar el refresh", async () => {
    const { items } = installWindow();
    items.set(ACCESS_EXPIRATION_STORAGE_KEY, iso(-60_000));
    setProactiveRefreshWaitMsForTests(100);
    // El token todavía servía: la petición no tiene por qué esperar al refresh colgado.
    const { state, stop } = await startBackend({ tokenValid: true, refreshDelay: 600 });
    try {
      const started = Date.now();
      const response = await v1_api.get("/uno/");
      expect(response.status).toBe(200);
      expect(Date.now() - started).toBeLessThan(500);
      expect(state.refreshCalls).toBe(1);
      await sleep(700); // el refresh terminó solo y dejó el vencimiento nuevo
      expect(readAccessExpiration()).toBe(Date.parse(state.refreshExpiration));
    } finally {
      await stop();
    }
  });

  test("si esa petición recibe 401, se une al mismo refresh", async () => {
    const { items } = installWindow();
    items.set(ACCESS_EXPIRATION_STORAGE_KEY, iso(-60_000));
    setProactiveRefreshWaitMsForTests(100);
    const { state, stop } = await startBackend({ tokenValid: false, refreshDelay: 400 });
    try {
      const response = await v1_api.get("/uno/");
      expect(response.status).toBe(200);
      expect(state.unauthorized).toBe(1);
      expect(state.refreshCalls).toBe(1);
    } finally {
      await stop();
    }
  });
});

test("el backend rechaza el refresh previo: cierra la sesión sin enviar las peticiones", async () => {
  const { items, location } = installWindow();
  items.set(ACCESS_EXPIRATION_STORAGE_KEY, iso(-60_000));
  const { state, stop } = await startBackend({ tokenValid: false, refreshStatus: 401 });
  try {
    const results = await Promise.allSettled([v1_api.get("/uno/"), v1_api.get("/dos/")]);
    for (const result of results) {
      expect(result.status).toBe("rejected");
      expect((result as PromiseRejectedResult).reason).toBeInstanceOf(CanceledError);
    }
    expect(state.refreshCalls).toBe(1);
    expect(state.log).toEqual(["/auth/token/refresh/"]);
    expect(location.href).toBe(SERVER_LOGOUT_PATH);
    expect(items.has(ACCESS_EXPIRATION_STORAGE_KEY)).toBe(false);
  } finally {
    await stop();
  }
});

test("el refresh previo falla por el servidor: borra el vencimiento y las peticiones salen", async () => {
  const { items, location } = installWindow();
  items.set(ACCESS_EXPIRATION_STORAGE_KEY, iso(-60_000));
  const { state, stop } = await startBackend({ tokenValid: true, refreshStatus: 500 });
  try {
    const results = await Promise.all([v1_api.get("/uno/"), v1_api.get("/dos/")]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(state.refreshCalls).toBe(1);
    expect(items.has(ACCESS_EXPIRATION_STORAGE_KEY)).toBe(false);
    expect(location.href).toBe("");
  } finally {
    await stop();
  }
});

test("un refresh fallido en el camino del 401 sigue cerrando la sesión", async () => {
  const { location } = installWindow();
  const { state, stop } = await startBackend({ tokenValid: false, refreshStatus: 401 });
  try {
    const results = await Promise.allSettled([v1_api.get("/uno/"), v1_api.get("/dos/")]);
    for (const result of results) {
      expect(result.status).toBe("rejected");
      expect(((result as PromiseRejectedResult).reason as AxiosError).response?.status).toBe(401);
    }
    expect(state.refreshCalls).toBe(1);
    expect(location.href).toBe(SERVER_LOGOUT_PATH);
  } finally {
    await stop();
  }
});

test("con un cierre de sesión en marcha tras esperar el refresh, la petición no sale a la red", async () => {
  installWindow();
  // `/primera/` recibe 401 y lanza un refresh lento que el backend rechaza;
  // `/segunda/` sale mientras tanto, lo espera y encuentra el cierre en marcha.
  const { state, stop } = await startBackend({ tokenValid: false, refreshStatus: 401, refreshDelay: 300 });
  try {
    const first = v1_api.get("/primera/").catch((error: unknown) => error);
    await sleep(100);
    const second = await v1_api.get("/segunda/").catch((error: unknown) => error);
    expect(second).toBeInstanceOf(CanceledError);
    expect(((await first) as AxiosError).response?.status).toBe(401);
    expect(state.log).not.toContain("/segunda/");
  } finally {
    await stop();
  }
});

test("el vencimiento se borra al cerrar sesión y se vuelve a guardar al entrar", () => {
  const { items, location } = installWindow();
  items.set(ACCESS_EXPIRATION_STORAGE_KEY, iso(5 * 60_000));

  signOutToLogin();
  expect(location.href).toBe(SERVER_LOGOUT_PATH);
  expect(items.has(ACCESS_EXPIRATION_STORAGE_KEY)).toBe(false);

  const loginExpiration = Date.now() + 15 * 60_000;
  enterNewSession(loginExpiration);
  expect(readAccessExpiration()).toBe(loginExpiration);

  // Un login sin vencimiento fiable no deja el de la sesión anterior.
  enterNewSession(null);
  expect(items.has(ACCESS_EXPIRATION_STORAGE_KEY)).toBe(false);
});
