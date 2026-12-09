import { MAX_VARIANTES_POR_PETICION, normalizeVariantIds } from "./digitalStockByVariants";
import type { DigitalStockModule } from "../constants/digitalStockTable";

/** Ruta de la pantalla de stock digital de cada módulo (EC-977). */
export const DIGITAL_STOCK_ROUTE: Record<DigitalStockModule, string> = {
  sales: "/sales/digital-stock",
  operations: "/operations/digital-stock",
};

/**
 * Pantalla de stock digital a la que se lleva al usuario desde un pedido: la
 * del módulo preferido si la puede abrir, si no la otra; `null` si no puede
 * abrir ninguna (sin acceso no se ofrece el enlace). `canOpen` es la regla del
 * proxy (`useRouteAccess`).
 */
export const pickDigitalStockRoute = (
  canOpen: (path: string) => boolean,
  preferred: DigitalStockModule,
): string | null => {
  const other: DigitalStockModule = preferred === "sales" ? "operations" : "sales";
  for (const candidate of [preferred, other]) {
    if (canOpen(DIGITAL_STOCK_ROUTE[candidate])) return DIGITAL_STOCK_ROUTE[candidate];
  }
  return null;
};

/**
 * "Ver stock digital" de un pedido (EC-1069): la pantalla filtrada a sus SKUs
 * (`?variantes=`) y a la sucursal del pedido (`?sucursal=`, que manda sobre la
 * preselección del workspace).
 *
 * - `none`: el pedido no tiene SKUs de catálogo (solo muestras o tallas sin
 *   variante): no hay nada que consultar.
 * - `over-limit`: más SKUs distintos de los que el backend acepta en una
 *   consulta (200; con más responde 400). No se recorta la lista: se vería un
 *   pedido a medias sin decirlo.
 * - `ok`: el enlace.
 */
export type DigitalStockOrderLink =
  | { kind: "none" }
  | { kind: "over-limit"; count: number }
  | { kind: "ok"; href: string; count: number };

export const buildDigitalStockOrderLink = ({
  route,
  variantIds,
  sucursalId,
}: {
  route: string;
  variantIds: readonly (number | null | undefined)[];
  sucursalId: number | null | undefined;
}): DigitalStockOrderLink => {
  const ids = normalizeVariantIds(variantIds);
  if (ids.length === 0) return { kind: "none" };
  if (ids.length > MAX_VARIANTES_POR_PETICION) return { kind: "over-limit", count: ids.length };
  // Las comas van tal cual (no `%2C`): es la URL que el usuario ve y comparte.
  const sucursal =
    Number.isInteger(sucursalId) && (sucursalId as number) > 0 ? `&sucursal=${sucursalId}` : "";
  return { kind: "ok", href: `${route}?variantes=${ids.join(",")}${sucursal}`, count: ids.length };
};

/**
 * Qué abre "Ver stock digital" (el `title` del enlace), igual en el botón y en
 * el item del menú del detalle de pedido.
 */
export const DIGITAL_STOCK_ORDER_LINK_TITLE =
  "Existencias, comprometido y entradas de los SKUs de este pedido en su sucursal";

/**
 * Motivo, en texto visible, de "Ver stock digital" deshabilitado con más SKUs
 * de los que acepta una consulta.
 */
export const digitalStockOverLimitReason = (count: number): string =>
  `${count.toLocaleString("es-MX")} SKUs: el stock digital consulta hasta ${MAX_VARIANTES_POR_PETICION} a la vez.`;

/**
 * Qué hacer con "Ver stock digital" de un pedido, sea un botón
 * (`DigitalStockOrderLink`) o un item de menú (la cabecera del detalle):
 *
 * - `null`: no se ofrece (la sesión carga, sin acceso a ninguna de las dos
 *   pantallas, o el pedido no tiene SKUs de catálogo).
 * - `over-limit`: deshabilitado, con su motivo (`reason`) en texto visible.
 * - `ok`: el enlace.
 */
export type DigitalStockOrderAction =
  | { kind: "over-limit"; count: number; reason: string }
  | { kind: "ok"; href: string };

export const resolveDigitalStockOrderAction = ({
  isPending,
  canOpen,
  preferredModule,
  variantIds,
  sucursalId,
}: {
  isPending: boolean;
  canOpen: (path: string) => boolean;
  preferredModule: DigitalStockModule;
  variantIds: readonly (number | null | undefined)[];
  sucursalId: number | null | undefined;
}): DigitalStockOrderAction | null => {
  if (isPending) return null;
  const route = pickDigitalStockRoute(canOpen, preferredModule);
  if (route === null) return null;
  const link = buildDigitalStockOrderLink({ route, variantIds, sucursalId });
  if (link.kind === "none") return null;
  if (link.kind === "over-limit") {
    return { kind: "over-limit", count: link.count, reason: digitalStockOverLimitReason(link.count) };
  }
  return { kind: "ok", href: link.href };
};

/** Orígenes del detalle de pedido (`?from=`) que son de Ventas. */
const SALES_ORIGINS: ReadonlySet<string> = new Set([
  "sales",
  "sales-digital-stock",
  "customers",
  "opportunities",
]);

/**
 * Pantalla preferida desde el detalle de un pedido: la de Ventas si se llegó
 * desde Ventas; si no, la de Mesa de Control. Solo decide cuando el usuario
 * puede abrir las dos (`pickDigitalStockRoute`).
 */
export const digitalStockModuleForOrigin = (from: string | undefined): DigitalStockModule =>
  from !== undefined && SALES_ORIGINS.has(from) ? "sales" : "operations";

/**
 * ¿Hay "Ver stock digital" que pintar para un pedido? Para pasar la acción a
 * una cabecera SOLO cuando se va a ver (`MainDialog` cambia de disposición con
 * cualquier `headerAction`, aunque pinte nada): con acceso confirmado
 * (`canSee`, ya resuelta la sesión), la sucursal del pedido conocida y algún
 * SKU de catálogo. Con más de 200 SKUs también hay algo que pintar: el botón
 * deshabilitado con su motivo.
 */
export const orderDigitalStockLinkProps = ({
  canSee,
  sucursalId,
  variantIds,
}: {
  canSee: boolean;
  sucursalId: number | null | undefined;
  variantIds: readonly (number | null | undefined)[];
}): { variantIds: number[]; sucursalId: number } | null => {
  if (!canSee || !Number.isInteger(sucursalId) || (sucursalId as number) <= 0) return null;
  const ids = normalizeVariantIds(variantIds);
  return ids.length > 0 ? { variantIds: ids, sucursalId: sucursalId as number } : null;
};
