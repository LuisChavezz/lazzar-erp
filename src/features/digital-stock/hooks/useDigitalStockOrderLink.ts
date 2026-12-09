import { useRouteAccess } from "@/src/hooks/useRouteAccess";
import type { DigitalStockModule } from "../constants/digitalStockTable";
import {
  resolveDigitalStockOrderAction,
  type DigitalStockOrderAction,
} from "../utils/digitalStockOrderLink";

export interface DigitalStockOrderLinkInput {
  /** Variantes de las tallas del pedido; `null` (muestras, sin SKU) se ignoran. */
  variantIds: readonly (number | null | undefined)[];
  /** Sucursal del pedido: la pantalla abre filtrada a ella. */
  sucursalId: number | null | undefined;
  /** Pantalla preferida (la del módulo desde el que se llegó); si no, la otra. */
  preferredModule: DigitalStockModule;
}

/**
 * Regla de "Ver stock digital" de un pedido (EC-1069) con el acceso del
 * usuario a las dos pantallas (`useRouteAccess`, la regla del proxy). `null`
 * mientras la sesión carga y cuando no se ofrece; ver
 * `resolveDigitalStockOrderAction`. La comparten el botón
 * (`DigitalStockOrderLink`) y el item del menú "Más acciones" del detalle de
 * pedido.
 */
export const useDigitalStockOrderLink = ({
  variantIds,
  sucursalId,
  preferredModule,
}: DigitalStockOrderLinkInput): DigitalStockOrderAction | null => {
  const { isPending, canOpen } = useRouteAccess();
  return resolveDigitalStockOrderAction({
    isPending,
    canOpen,
    preferredModule,
    variantIds,
    sucursalId,
  });
};
