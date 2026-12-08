import { StockPage } from "@/src/features/stock/components/StockPage";

/**
 * Existencias desde Operaciones de Almacén (WMS). Abre en el almacén de la
 * sucursal del workspace si tiene uno solo (EC-1069).
 */
export default function WmsStockPage() {
  return <StockPage preselectBranchWarehouse />;
}
