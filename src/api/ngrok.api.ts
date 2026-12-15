import "server-only";
import axios from "axios";
import { DEFAULT_REQUEST_TIMEOUT_MS } from "@/src/constants/httpTimeouts";
import { assertJsonResponse } from "@/src/utils/assertJsonResponse";

/**
 * Cliente axios para el servidor de archivos interno expuesto vía túnel ngrok.
 *
 * SOLO-SERVIDOR (`import "server-only"`): el token es el secreto compartido de
 * ese servidor y autoriza tanto listar galerías como ESCRIBIR archivos en el
 * recurso compartido. Antes se leía de `NEXT_PUBLIC_NGROK_API_TOKEN`, lo que
 * lo incrustaba en el bundle del navegador y lo dejaba a la vista de cualquiera
 * con devtools; ahora vive en `NGROK_API_TOKEN` y solo lo usan los Route
 * Handlers de `/api/embroidery-images`.
 *
 * `NEXT_PUBLIC_NGROK_BASE_URL` sigue siendo pública a propósito: es un hostname,
 * no una credencial, y el cliente la necesita para construir y renderizar las
 * URLs absolutas de las imágenes ya almacenadas.
 *
 * ⚠️  Define en .env.local:
 *   NEXT_PUBLIC_NGROK_BASE_URL=https://<tu-subdominio>.ngrok-free.dev
 *   NGROK_API_TOKEN=<token>
 */
const getNgrokConfig = () => {
  const baseURL = process.env.NEXT_PUBLIC_NGROK_BASE_URL;
  const token = process.env.NGROK_API_TOKEN;

  if (!baseURL || !token) {
    throw new Error("Missing ngrok environment variables.");
  }

  return { baseURL, token };
};

/* Mismo tope que `v1_api` (EC-939, EC-1104): sin él, un túnel que acepta la
 * conexión y no responde dejaba al Route Handler esperando hasta el límite de
 * la función. La subida pasa `SLOW_REQUEST_TIMEOUT_MS` por llamada.
 * `clarifyTimeoutError` hace que el timeout llegue como `ETIMEDOUT`
 * (`isRequestTimeoutError`). */
const ngrok_api = axios.create({
  headers: {
    // Omite la pantalla de advertencia del free tier de ngrok.
    "ngrok-skip-browser-warning": "true",
  },
  proxy: false,
  timeout: DEFAULT_REQUEST_TIMEOUT_MS,
  transitional: { clarifyTimeoutError: true },
});

/* Configuración perezosa: resolver las variables por petición hace que una
 * variable faltante falle con un error claro, en vez de mandar silenciosamente
 * `Bearer undefined` al servidor de archivos y recibir un 401 difícil de
 * diagnosticar. */
ngrok_api.interceptors.request.use((config) => {
  const { baseURL, token } = getNgrokConfig();

  config.baseURL = config.baseURL ?? baseURL;
  config.headers.set("Authorization", `Bearer ${token}`);

  return config;
});

/* Las dos rutas del servidor de archivos responden JSON. Una página HTML del
 * túnel con 200 (la intersticial o una de error de ngrok) se rechaza como en
 * `v1_api` (EC-1104), y el Route Handler responde 502 en vez de reenviar un
 * string como si fuera la galería. */
ngrok_api.interceptors.response.use(assertJsonResponse);

export { ngrok_api };
