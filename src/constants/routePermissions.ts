import { FINANCE_READ_PERMISSION, financeSectionReadPermissions } from "./financePermissions";

/**
 * Mapa de ruta → permiso requerido, evaluado por `src/proxy.ts`.
 *
 * ORDEN SIGNIFICATIVO. El proxy resuelve la regla con `find()`, que devuelve la
 * PRIMERA coincidencia, y compara con `matchesRoutePrefix` (ruta exacta o
 * sub-ruta `prefix/...`). De ahí dos consecuencias:
 *
 *   1. Las reglas de SECCIÓN deben ir ANTES que la regla de MÓDULO. Si
 *      "/procurement" apareciera primero, ninguna de sus secciones se
 *      evaluaría nunca.
 *   2. Las rutas de detalle heredan la regla de su sección por el `startsWith`:
 *      `/procurement/purchase-orders/12` cae en "/procurement/purchase-orders"
 *      y exige `R-COMPRAS-OC`, no `R-COMPRAS`.
 *
 * El permiso de MÓDULO (`R-<MODULO>`) queda como la puerta del dashboard/landing
 * del módulo y NO concede acceso a sus secciones: cada sección exige su propio
 * código. Las rutas de un módulo sin código de sección propio en el catálogo
 * (p. ej. "/wms/locations") caen en la regla de módulo.
 *
 * EXCEPCIÓN: Finanzas. Ahí la lectura es jerárquica como en el backend
 * (EC-746): `R-CONTABILIDAD` abre también las secciones con código propio.
 *
 * `permission` acepta un código o un ARREGLO de códigos. Con arreglo la regla se
 * cumple teniendo CUALQUIERA de ellos (`hasAnyPermission`), para rutas neutras
 * alcanzables legítimamente desde varios módulos. Un código suelto se evalúa
 * exactamente igual que antes (`[code]` con `hasAnyPermission` ≡ `hasPermission`).
 */
export const routePermissions: Array<{
  prefix: string;
  permission: string | string[];
}> = [
  { prefix: "/config", permission: "R-CONFIGURACION" },

  // ── Ruta neutra de detalle de pedido ──────────────────────────────────────
  // `/orders/[id]` no cuelga de ningún módulo: se alcanza desde Ventas, Mesa de
  // Control, WMS, Compras y Producción vía `?from=`. Por eso NO exige un código
  // concreto sino CUALQUIERA de los que dan acceso legítimo al pedido o a los
  // documentos que cuelgan de él (las cotizaciones, órdenes y pickings de
  // la hoja "Documentos" se consultan desde aquí con las
  // credenciales reales del usuario y el backend no filtra ese detalle por
  // permiso: esta regla es el único control de acceso).
  // Va arriba, antes que cualquier prefijo de módulo, para que ninguna regla
  // más genérica pueda capturarla si se añaden reglas nuevas.
  {
    prefix: "/orders",
    permission: [
      "R-CRM-PEDIDOS",
      "R-WMS-PEDIDOS",
      "R-COMPRAS-PEDIDOS",
      "R-MESACONTROL-PEDIDOS",
      "R-PRODUCCION-OB",
      "R-PRODUCCION-OR",
      "R-PRODUCCION-CM",
      "R-PRODUCCION-OP",
      "R-COMPRAS-OC",
      "R-WMS-PICKING",
      "R-WMS-PACKING",
      "R-WMS-ENVIO",
    ],
  },

  // ── Panel de Control ──────────────────────────────────────────────────────
  // Cubre por prefijo las tres rutas de reporte (`/system/reports/existencias`,
  // `/movimientos`, `/auxiliar`). `/system/reports` en sí redirige a `/system`
  // (`next.config.ts`).
  { prefix: "/system/reports", permission: "R-CORE-REPORTES" },
  // La portada acepta cualquiera de los códigos del grupo
  // (`getGroupAccessPermissions`), los mismos que muestran su tarjeta en Inicio
  // y su item en el sidebar: quien solo tiene Reportes llega al índice, que ya
  // le lista únicamente lo que puede abrir. La portada no consulta el backend.
  { prefix: "/system", permission: ["R-CORE", "R-CORE-REPORTES"] },

  // ── CRM y Ventas ──────────────────────────────────────────────────────────
  { prefix: "/sales/customers", permission: "R-CRM-CLIENTES" },
  // El ALTA exige su propio código, no el de lectura de la sección: sin esta
  // regla —que DEBE ir antes de "/sales/quotes"— la pantalla sería alcanzable
  // escribiendo la URL por quien solo puede consultar cotizaciones, pese a que
  // el botón "+ Nueva cotización" ya se oculta con el mismo permiso
  // (`QuoteList`/`QuoteKanbanBoard`).
  { prefix: "/sales/quotes/new", permission: "C-CRM-COTIZACIONES" },
  // Cubre también /sales/quotes/[id]/edit por el `startsWith`: al llevar un
  // segmento dinámico en medio no puede expresarse como prefijo, así que la
  // edición se controla con E-CRM-COTIZACIONES en la acción "Editar".
  { prefix: "/sales/quotes", permission: "R-CRM-COTIZACIONES" },
  { prefix: "/sales/orders", permission: "R-CRM-PEDIDOS" },
  { prefix: "/sales/emails", permission: "R-CRM-CORREOS" },
  { prefix: "/sales/calendar", permission: "R-CRM-CALENDAR" },
  // Stock digital (EC-977): solo los códigos de CRM que acepta el backend
  // (`CODIGOS_STOCK_DIGITAL`). Los de Mesa de Control van en la regla de
  // `/operations/digital-stock`: si se mezclaran aquí, `getGroupAccessPermissions`
  // mostraría el módulo de Ventas a quien solo tiene Mesa de Control.
  { prefix: "/sales/digital-stock", permission: ["R-CRM", "R-CRM-COTIZACIONES", "R-CRM-PEDIDOS"] },
  { prefix: "/sales", permission: "R-CRM" },

  // ── Mesa de Control ───────────────────────────────────────────────────────
  { prefix: "/operations/quotes", permission: "R-MESACONTROL-COTI" },
  // El panel solo muestra cotizaciones en revisión: mismo código que la lista
  // de Cotizaciones. Sin esta regla caería en `/operations` (R-MESACONTROL).
  { prefix: "/operations/dashboard", permission: "R-MESACONTROL-COTI" },
  { prefix: "/operations/orders", permission: "R-MESACONTROL-PEDIDOS" },
  // Hermana de `/operations/orders` (no anidada, ver `appRoutes`): sin su
  // propia regla caería en `/operations` y exigiría R-MESACONTROL en su lugar.
  { prefix: "/operations/scheduled-orders", permission: "R-MESACONTROL-PEDIDOS" },
  { prefix: "/operations/customers", permission: "R-MESACONTROL-CLIENTES" },
  // Código de MÓDULO a propósito: muestran la cuenta de Google del propio usuario, no datos del módulo.
  { prefix: "/operations/emails", permission: "R-MESACONTROL" },
  { prefix: "/operations/calendar", permission: "R-MESACONTROL" },
  // Código de MÓDULO a propósito: el reporte no tiene código de sección propio.
  { prefix: "/operations/inventory-pipeline", permission: "R-MESACONTROL" },
  // Stock digital (EC-977): los códigos de Mesa de Control de
  // `CODIGOS_STOCK_DIGITAL`; los de CRM van en `/sales/digital-stock`.
  {
    prefix: "/operations/digital-stock",
    permission: ["R-MESACONTROL", "R-MESACONTROL-COTI", "R-MESACONTROL-PEDIDOS"],
  },
  { prefix: "/operations", permission: "R-MESACONTROL" },

  // ── Operaciones de Almacén (WMS) ──────────────────────────────────────────
  { prefix: "/wms/orders", permission: "R-WMS-PEDIDOS" },
  { prefix: "/wms/stock", permission: "R-WMS-EXISTENCIAS" },
  { prefix: "/wms/receipts", permission: "R-WMS-RECEPCIONES" },
  // Calidad usa el código de Recepciones: el backend lo exige para leer las
  // inspecciones (EC-990). Registrar exige además `C-WMS-RECEPCIONES` (en la
  // vista), que el backend también valida (EC-947).
  { prefix: "/wms/quality-inspections", permission: "R-WMS-RECEPCIONES" },
  // Devoluciones a proveedor (EC-951): el backend exige `R-WMS-RECEPCIONES` para
  // leer y `C-WMS-RECEPCIONES` para crear o cancelar (en la vista).
  { prefix: "/wms/supplier-returns", permission: "R-WMS-RECEPCIONES" },
  { prefix: "/wms/picking", permission: "R-WMS-PICKING" },
  // Avance de surtido por pedido (EC-913): vista de Surtido, mismo código.
  { prefix: "/wms/order-fulfillment", permission: "R-WMS-PICKING" },
  { prefix: "/wms/packing", permission: "R-WMS-PACKING" },
  { prefix: "/wms/shipping", permission: "R-WMS-ENVIO" },
  { prefix: "/wms/rfid-labels", permission: "R-WMS-ETIQUETAS" },
  { prefix: "/wms/rfid-scanner", permission: "R-WMS-SCANNER" },
  { prefix: "/wms/rfid-readers", permission: "R-WMS-SCANNER" },
  // Encuadres RFID de recepción (EC-961): la regla de Recepciones. El backend
  // exige `C-WMS-RECEPCIONES` para crear, escanear, aceptar y cancelar (en la
  // vista), y `R-WMS-RECEPCIONES` para leerlos (nucleo-erp#1439).
  { prefix: "/wms/rfid-reconciliations", permission: "R-WMS-RECEPCIONES" },
  { prefix: "/wms", permission: "R-WMS" },

  // ── Compras y SCM ─────────────────────────────────────────────────────────
  { prefix: "/procurement/orders", permission: "R-COMPRAS-PEDIDOS" },
  { prefix: "/procurement/purchase-orders", permission: "R-COMPRAS-OC" },
  { prefix: "/procurement/purchase-order-receipts", permission: "R-COMPRAS-RECEP" },
  { prefix: "/procurement/suppliers", permission: "R-COMPRAS-PROV" },
  { prefix: "/procurement", permission: "R-COMPRAS" },

  // ── Manufactura (Producción) ──────────────────────────────────────────────
  { prefix: "/manufacturing/production-orders", permission: "R-PRODUCCION-OP" },
  { prefix: "/manufacturing/embroidery", permission: "R-PRODUCCION-OB" },
  { prefix: "/manufacturing/reflective-orders", permission: "R-PRODUCCION-OR" },
  { prefix: "/manufacturing/corte-manga", permission: "R-PRODUCCION-CM" },
  // Salidas a maquila (SM): mismo código que su entrada en el sidebar, el de
  // las OP de las que salen (EC-868).
  { prefix: "/manufacturing/maquila-outputs", permission: "R-PRODUCCION-OP" },
  // Pre-órdenes y Fabricación Especial alimentan la creación de OP: solo las
  // ve quien puede crear una OP.
  { prefix: "/manufacturing/pre-orders", permission: "C-PRODUCCION-OP" },
  { prefix: "/manufacturing/special-orders", permission: "C-PRODUCCION-OP" },
  { prefix: "/manufacturing", permission: "R-PRODUCCION" },

  // ── Finanzas y Contabilidad ───────────────────────────────────────────────
  // Lectura JERÁRQUICA, igual que el backend (`PermisoFinanzas`, EC-746): cada
  // sección con código propio se abre con su subcódigo O con `R-CONTABILIDAD`,
  // que lee todo Finanzas. Es la excepción a la regla general de arriba ("el
  // permiso de módulo no concede sus secciones"). El resto de Finanzas cae en
  // la regla de módulo.
  { prefix: "/finance/invoicing", permission: financeSectionReadPermissions("invoicing") },
  { prefix: "/finance/accounts-receivable", permission: financeSectionReadPermissions("receivables") },
  { prefix: "/finance/collections", permission: financeSectionReadPermissions("receivables") },
  { prefix: "/finance/accounting-customers", permission: financeSectionReadPermissions("accountingCustomers") },
  { prefix: "/finance", permission: FINANCE_READ_PERMISSION },

  // ── Módulos sin secciones en el catálogo ──────────────────────────────────
  { prefix: "/hr", permission: "R-RH" },
];

/**
 * Mapa de redirección post-login ordenado por prioridad.
 *
 * Cuando un usuario inicia sesión, se evalúa este arreglo en orden:
 * el primer permiso que posea el usuario determina su ruta de redirección.
 *
 * Prioridad actual (de mayor a menor):
 *   1. R-CRM        → /sales       (CRM / Ventas)
 *   2. R-MESACONTROL → /operations  (Mesa de Control)
 *   3. R-WMS         → /wms         (WMS / Almacenes)
 *
 * Usa permisos de MÓDULO a propósito: destino es el landing de cada módulo, que
 * es justo lo que `R-<MODULO>` sigue autorizando.
 *
 * Si el usuario no tiene ninguno de estos permisos, se redirige a "/".
 * Los usuarios con rol "admin" siempre van a "/" independientemente de sus permisos.
 */
export const loginRedirects: Array<{ permission: string; path: string }> = [
  { permission: "R-CRM", path: "/sales" },
  { permission: "R-MESACONTROL", path: "/operations" },
  { permission: "R-WMS", path: "/wms" },
];
