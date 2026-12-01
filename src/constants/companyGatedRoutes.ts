import { matchesRoutePrefix } from "../utils/matchesRoutePrefix";

/**
 * Rutas que dependen de la empresa de la sesión (EC-842), evaluadas por
 * `CompanyGate` en el layout de (Main).
 *
 * Desde EC-798 el backend acota ventas, finanzas, terceros y compras SOLO por
 * `user.empresa`: sin empresa asignada esas pantallas saldrían vacías sin
 * explicar por qué. El gate no las monta (ni dispara sus consultas) hasta
 * confirmar la empresa, y si el usuario no tiene muestra el aviso.
 *
 * ORDEN SIGNIFICATIVO, igual que `routePermissions`: se toma la PRIMERA regla
 * cuyo prefijo coincide (`matchesRoutePrefix`),
 * así que las excepciones (`gated: false`) van ANTES que la regla más general
 * que las contiene. Una ruta que no coincide con ninguna regla no se bloquea.
 *
 * Compras conserva su propio aviso en los KPIs (`kpiSinEmpresa`); de su módulo
 * solo pasa por aquí la sección de proveedores (terceros).
 */
export const companyGatedRoutes: ReadonlyArray<{ prefix: string; gated: boolean }> = [
  // ── Ruta neutra de detalle de pedido ──────────────────────────────────────
  // `/orders/[id]` y su edición desde Mesa de Control: sin empresa el backend
  // respondería 404 y la vista diría "no disponible" sin explicar por qué.
  { prefix: "/orders", gated: true },

  // ── Ventas ────────────────────────────────────────────────────────────────
  // Calendario y correos son de la cuenta de Google del usuario, no de la empresa.
  { prefix: "/sales/calendar", gated: false },
  { prefix: "/sales/emails", gated: false },
  { prefix: "/sales", gated: true },

  // ── Finanzas ──────────────────────────────────────────────────────────────
  { prefix: "/finance", gated: true },

  // ── Terceros: proveedores ─────────────────────────────────────────────────
  { prefix: "/procurement/suppliers", gated: true },

  // ── Mesa de Control ───────────────────────────────────────────────────────
  // Solo sus secciones de ventas y terceros, y el pipeline de inventario (no
  // entra en EC-798, pero sin empresa su consulta nunca corre). La portada,
  // calendario, correos y muestras no dependen de la empresa.
  { prefix: "/operations/customers", gated: true },
  { prefix: "/operations/orders", gated: true },
  { prefix: "/operations/scheduled-orders", gated: true },
  { prefix: "/operations/quotes", gated: true },
  { prefix: "/operations/dashboard", gated: true },
  { prefix: "/operations/inventory-pipeline", gated: true },
  // Stock digital (EC-977): el backend acota a la empresa activa; sin ella la
  // lista saldría vacía, que se leería como "no hay SKUs". En Ventas lo cubre
  // la regla general de `/sales`.
  { prefix: "/operations/digital-stock", gated: true },

  // ── Panel de Control ──────────────────────────────────────────────────────
  // La bitácora de documentos es de la empresa activa: sin empresa el backend
  // devuelve la lista vacía, que se leería como "no hay eventos". Los reportes
  // de inventario y la portada no pasan por aquí.
  { prefix: "/system/document-audit", gated: true },

  // ── WMS: avance de surtido por pedido (EC-913) ────────────────────────────
  // `documentos_wms_visibles` acota a la empresa activa (superusuario incluido):
  // sin empresa la lista sale vacía, que se leería como "no hay pedidos".
  { prefix: "/wms/order-fulfillment", gated: true },

  // ── WMS: Scanner RFID (#506) ──────────────────────────────────────────────
  // Desde EC-884 las lecturas, `scanner-stats` y la purga se acotan a la
  // empresa activa: a un superusuario sin empresa le llegan vacías, que se
  // leería como "el lector no ha leído nada".
  { prefix: "/wms/rfid-scanner", gated: true },
  { prefix: "/wms/rfid-readers", gated: true },

  // ── WMS: Encuadres RFID de recepción (EC-961) ─────────────────────────────
  // El listado se acota a la empresa activa (superusuario incluido): sin
  // empresa responde `[]`, que se leería como "no hay encuadres".
  { prefix: "/wms/rfid-reconciliations", gated: true },

  // ── WMS: Recepciones (EC-991) ─────────────────────────────────────────────
  // La lista, `filtros/` y `resumen/` se acotan a `user.empresa` (superusuario
  // incluido): sin empresa salen vacíos, que se leería como "no hay recepciones".
  { prefix: "/wms/receipts", gated: true },

  // ── WMS: Calidad y devoluciones a proveedor (EC-951) ──────────────────────
  // Son datos de compras: `calidad-inspecciones/` y `devoluciones-proveedor/`
  // se acotan por `user.empresa` (sin empresa, el listado sale vacío y el
  // onboarding de calidad responde 400 "El usuario no tiene empresa asignada").
  { prefix: "/wms/quality-inspections", gated: true },
  { prefix: "/wms/supplier-returns", gated: true },

  // ── Producción: Planeación ────────────────────────────────────────────────
  // El tablero de rotación se calcula sobre `user.empresa`: sin empresa el
  // backend responde 400 ("Tu usuario no tiene una empresa activa.").
  { prefix: "/manufacturing/planning", gated: true },
];

/** `true` si la ruta depende de la empresa de la sesión. */
export const isCompanyGatedPath = (pathname: string): boolean =>
  companyGatedRoutes.find((rule) => matchesRoutePrefix(pathname, rule.prefix))?.gated ?? false;
