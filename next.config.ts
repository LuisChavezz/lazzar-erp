import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactCompiler: true,
  compiler: {
    removeConsole: process.env.NODE_ENV === "production",
  },
  // Sin esta cabecera aplica el default del navegador
  // (`strict-origin-when-cross-origin`): las subpeticiones al mismo origen
  // (`/_next/*`, `/api/auth/*`) llevaban la URL completa, query incluida, en el
  // Referer. `strict-origin` deja solo el origen en todas partes; hacia otros
  // orígenes (backend, Zebra, ngrok) se envía exactamente lo mismo que antes.
  // No `no-referrer`: pondría `Origin: null` en los POST al mismo origen y
  // rompería cualquier Server Action. En Vercel la llevan todas las respuestas,
  // también los 307 del proxy, `/auth/logout` y los 308 de `redirects()`
  // (verificado en producción con `/wms/dispatch`); bajo `next start` los de
  // `redirects()` no la llevan (EC-864).
  //
  // EC-1138: la app nunca se enmarca a sí misma (los PDF se descargan y
  // `window.open` solo abre imágenes), así que `DENY`; el iframe `srcdoc` de los
  // correos no se ve afectado. `nosniff`: todo se sirve ya con su Content-Type.
  // `Permissions-Policy` cierra las capacidades que nadie usa y deja abiertas
  // `clipboard-write` (botones de copiar) y el acceso a la red local (Zebra
  // Browser Print llama a 127.0.0.1:9100/9101): `local-network-access`, que
  // Chrome 156 ya divide en `local-network` y `loopback-network`. Sin CSP ni `frame-ancestors`
  // aquí: una CSP en `/:path*` pisaría la que Next pone en `/_next/image`
  // (pendiente en el issue #453).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Referrer-Policy", value: "strict-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          {
            key: "Permissions-Policy",
            value:
              "camera=(), microphone=(), geolocation=(), usb=(), serial=(), hid=(), bluetooth=(), payment=(), display-capture=(), fullscreen=(), browsing-topics=()",
          },
        ],
      },
    ];
  },
  // El módulo de Envío vivía en /wms/dispatch antes del rename a /wms/shipping.
  // El redirect mantiene vivos los bookmarks y enlaces compartidos previos.
  async redirects() {
    return [
      {
        source: "/wms/dispatch",
        destination: "/wms/shipping",
        permanent: true,
      },
      // El menú de reportes se volvió el landing del módulo (cada reporte
      // tiene su ruta). No permanente: un 308 queda en la caché del navegador
      // y `/system/reports` podría volver a ser una página.
      {
        source: "/system/reports",
        destination: "/system",
        permanent: false,
      },
    ];
  },
  images: {
    qualities: [75, 80, 90],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'raw.githubusercontent.com',
      },
      {
        protocol: 'https',
        hostname: 'dl.dropboxusercontent.com',
      },
    ],
  },
};

export default nextConfig;
