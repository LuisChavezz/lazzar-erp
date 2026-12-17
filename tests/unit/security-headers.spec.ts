import { expect, test } from "@playwright/test";
import nextConfig from "@/next.config";

type HeaderRule = Awaited<ReturnType<NonNullable<typeof nextConfig.headers>>>[number];

async function loadRules(): Promise<HeaderRule[]> {
  expect(nextConfig.headers).toBeDefined();
  return nextConfig.headers!();
}

/** Cada aparición de la cabecera `key` en cualquier regla, con su source. */
function declarations(rules: HeaderRule[], key: string) {
  return rules.flatMap((rule) =>
    rule.headers
      .filter((header) => header.key.toLowerCase() === key.toLowerCase())
      .map((header) => ({ source: rule.source, value: header.value })),
  );
}

const PERMISSIONS_POLICY =
  "camera=(), microphone=(), geolocation=(), usb=(), serial=(), hid=(), bluetooth=(), payment=(), display-capture=(), fullscreen=(), browsing-topics=()";

/**
 * EC-864 y EC-1138: las cabeceras de seguridad se declaran una sola vez en
 * `headers()` con el source global. Falla si otra entrada las quita, las
 * cambia o las duplica.
 */
const EXPECTED_HEADERS: Record<string, string> = {
  "Referrer-Policy": "strict-origin",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Permissions-Policy": PERMISSIONS_POLICY,
};

for (const [key, value] of Object.entries(EXPECTED_HEADERS)) {
  test(`headers() declara ${key}: ${value.includes(",") ? `${value.split(",")[0]}…` : value} una sola vez para /:path*`, async () => {
    const rules = await loadRules();
    expect(declarations(rules, key)).toEqual([{ source: "/:path*", value }]);
  });
}

/**
 * Zebra Browser Print llama a 127.0.0.1:9100/9101 y tres botones copian con
 * `navigator.clipboard` (`clipboard-write`): cerrarlas rompería la impresión
 * de etiquetas y el copiado sin ningún error visible. El acceso a la red local
 * se llamaba `local-network-access`; Chrome 156 ya lo divide en
 * `local-network` y `loopback-network` (127.0.0.1), así que se vigilan los tres.
 */
test("Permissions-Policy no restringe la red local ni clipboard-write", async () => {
  const rules = await loadRules();
  const directives = declarations(rules, "Permissions-Policy").flatMap(({ value }) =>
    value.split(",").map((directive) => directive.trim().split("=")[0]),
  );

  for (const open of ["local-network-access", "local-network", "loopback-network", "clipboard-write"]) {
    expect(directives).not.toContain(open);
  }
});

/**
 * Una CSP en `/:path*` pisaría la que Next pone en `/_next/image`; la CSP y
 * `frame-ancestors` quedan pendientes en el issue #453.
 */
test("headers() no declara Content-Security-Policy", async () => {
  const rules = await loadRules();
  expect(declarations(rules, "Content-Security-Policy")).toEqual([]);
  expect(declarations(rules, "Content-Security-Policy-Report-Only")).toEqual([]);
});
