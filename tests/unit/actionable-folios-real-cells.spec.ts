import { expect, test } from "@playwright/test";
import type { ColumnDef } from "@tanstack/react-table";
import { Theme } from "@radix-ui/themes";
import { SessionProvider } from "next-auth/react";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CustomerResumenPedidos } from "@/src/features/customers/components/CustomerResumenPedidos";
import type { ResumenComercial } from "@/src/features/customers/interfaces/customer.interface";
import { SalidaMaquilaOrigenLink } from "@/src/features/maquila-outputs/components/SalidaMaquilaOrigenLink";
import type { SalidaMaquilaListItem } from "@/src/features/maquila-outputs/interfaces/salida-maquila.interface";
import { PurchaseNeedOcLink, PurchaseNeedPreOrdenLink } from "@/src/features/purchase-needs/components/PurchaseNeedsView";
import type { PurchaseNeed } from "@/src/features/pre-orders/interfaces/pre-order.interface";
import { purchaseOrderReceiptColumns } from "@/src/features/purchase-order-receipts/components/PurchaseOrderReceiptColumns";
import type { PurchaseOrderReceipt } from "@/src/features/purchase-order-receipts/interfaces/purchase-order-receipt.interface";
import { PurchaseOrderPreOrdenLinks } from "@/src/features/purchase-orders/components/PurchaseOrderPageContent";
import { getReceiptColumns } from "@/src/features/receipts/components/ReceiptColumns";
import { getSupplierPurchaseOrderHistoryColumns } from "@/src/features/suppliers/components/SupplierPurchaseOrderHistoryColumns";
import { toReactElement } from "./support/pwJsx";
import { session } from "./support/session";

/**
 * EC-1071: las celdas REALES de los siete enlaces que cruzan módulos. Con el
 * permiso que abre la pantalla de origen (y no el del destino) el folio es
 * texto, sin `<a>`; con el permiso del destino, enlace. Así, si una celda
 * vuelve a un `next/link` sin revisar acceso, esta prueba falla.
 */

const render = (permissions: string[], node: unknown) =>
  renderToStaticMarkup(
    createElement(
      Theme,
      null,
      createElement(
        SearchParamsContext.Provider,
        { value: new URLSearchParams() },
        createElement(
          SessionProvider,
          { session: session(permissions) } as Parameters<typeof SessionProvider>[0],
          toReactElement(node) as ReactNode,
        ),
      ),
    ),
  );

const cellOf = <T,>(columns: ColumnDef<T, unknown>[], id: string, row: T) => {
  const column = columns.find((c) => c.id === id || ("accessorKey" in c && c.accessorKey === id));
  if (!column) throw new Error(`Sin columna ${id}`);
  const cell = column.cell as (context: unknown) => ReactNode;
  return cell({ row: { original: row }, getValue: () => "F-1" });
};

/** Permiso del origen, permiso del destino y la celda real a pintar. */
const CASES: { name: string; origin: string; dest: string; node: () => unknown }[] = [
  {
    name: "Recepciones → pedido",
    origin: "R-WMS-RECEPCIONES",
    dest: "R-WMS-PEDIDOS",
    node: () =>
      cellOf(
        getReceiptColumns({ tab: "pendientes", onViewDetail: () => {} }) as ColumnDef<unknown, unknown>[],
        "pedido",
        { pedidos: [{ id: 10, folio: "P-00010" }] },
      ),
  },
  {
    name: "Recepciones → OC de origen (EC-1124)",
    origin: "R-WMS-RECEPCIONES",
    dest: "R-COMPRAS-OC",
    node: () =>
      cellOf(
        getReceiptColumns({ tab: "pendientes", onViewDetail: () => {} }) as ColumnDef<unknown, unknown>[],
        "origen",
        { tipo_origen: "OC", orden_compra: 7, orden_compra_folio: "OC-7", op: null, op_folio: null },
      ),
  },
  {
    name: "Recepciones → OP de origen (EC-1124)",
    origin: "R-WMS-RECEPCIONES",
    dest: "R-PRODUCCION-OP",
    node: () =>
      cellOf(
        getReceiptColumns({ tab: "pendientes", onViewDetail: () => {} }) as ColumnDef<unknown, unknown>[],
        "origen",
        { tipo_origen: "OP", orden_compra: null, orden_compra_folio: null, op: 9, op_folio: "OP-9" },
      ),
  },
  {
    name: "Cliente → pedido",
    origin: "R-CRM-CLIENTES",
    dest: "R-CRM-PEDIDOS",
    node: () =>
      createElement(CustomerResumenPedidos, {
        resumen: {
          pedidos_por_estatus: {},
          puede_ver_importes: false,
          pedidos_recientes: [{ id: 10, folio: "P-00010", fecha: "2026-12-01", estatus: 1, gran_total: null, moneda: "MXN" }],
        } as unknown as ResumenComercial,
      }),
  },
  {
    name: "Recepciones de OC → OC",
    origin: "R-COMPRAS-RECEP",
    dest: "R-COMPRAS-OC",
    node: () =>
      cellOf(purchaseOrderReceiptColumns, "orden_compra_folio", {
        orden_compra: 7,
        orden_compra_folio: "OC-7",
      } as PurchaseOrderReceipt),
  },
  {
    name: "Proveedor → OC",
    origin: "R-COMPRAS-PROV",
    dest: "R-COMPRAS-OC",
    node: () =>
      cellOf(
        getSupplierPurchaseOrderHistoryColumns(3, {} as never) as ColumnDef<unknown, unknown>[],
        "folio",
        { id: 7, folio: "OC-7" },
      ),
  },
  {
    name: "Necesidades de compra → OC",
    origin: "R-COMPRAS",
    dest: "R-COMPRAS-OC",
    node: () => createElement(PurchaseNeedOcLink, { need: { id: 1, orden_compra: 7, orden_compra_folio: "OC-7" } as PurchaseNeed }),
  },
  {
    name: "Necesidades de compra → pre-orden",
    origin: "R-COMPRAS",
    dest: "C-PRODUCCION-OP",
    node: () => createElement(PurchaseNeedPreOrdenLink, { need: { id: 1, pre_orden: 4, referencia: "Resurtido #4" } as PurchaseNeed }),
  },
  {
    name: "OC → pre-orden",
    origin: "R-COMPRAS-OC",
    dest: "C-PRODUCCION-OP",
    node: () => createElement(PurchaseOrderPreOrdenLinks, { ids: [4] }),
  },
  {
    name: "Salida a maquila → OB",
    origin: "R-PRODUCCION-OP",
    dest: "R-PRODUCCION-OB",
    node: () =>
      createElement(SalidaMaquilaOrigenLink, {
        salida: { origen: "OB", origen_id: 2, origen_folio: "OB-2" } as unknown as SalidaMaquilaListItem,
      }),
  },
  {
    name: "Salida a maquila → OR",
    origin: "R-PRODUCCION-OP",
    dest: "R-PRODUCCION-OR",
    node: () =>
      createElement(SalidaMaquilaOrigenLink, {
        salida: { origen: "OR", origen_id: 2, origen_folio: "OR-2" } as unknown as SalidaMaquilaListItem,
      }),
  },
];

test("Recepciones: el folio de una SM de OB/OR queda en texto aunque se pueda todo (EC-1124)", () => {
  const node = cellOf(
    getReceiptColumns({ tab: "pendientes", onViewDetail: () => {} }) as ColumnDef<unknown, unknown>[],
    "origen",
    {
      tipo_origen: "SM", orden_compra: null, orden_compra_folio: null, op: null, op_folio: null,
      salida_maquila: 3, salida_maquila_folio: "SM-3", salida_maquila_origen_folio: "OB-2",
    },
  );
  const html = render(["R-WMS-RECEPCIONES", "R-COMPRAS-OC", "R-PRODUCCION-OP", "R-PRODUCCION-OB"], node);
  expect(html).toContain("SM-3");
  expect(html).not.toContain("<a ");
});

test("Recepciones: el enlace de origen lleva ?from=receipts y la vista de la lista", () => {
  const node = cellOf(
    getReceiptColumns({ tab: "pendientes", onViewDetail: () => {} }) as ColumnDef<unknown, unknown>[],
    "origen",
    { tipo_origen: "OP", orden_compra: null, orden_compra_folio: null, op: 9, op_folio: "OP-9" },
  );
  const html = renderToStaticMarkup(
    createElement(
      Theme,
      null,
      createElement(
        SearchParamsContext.Provider,
        { value: new URLSearchParams("tab=completas&co_page=2") },
        createElement(
          SessionProvider,
          { session: session(["R-WMS-RECEPCIONES", "R-PRODUCCION-OP"]) } as Parameters<typeof SessionProvider>[0],
          toReactElement(node) as ReactNode,
        ),
      ),
    ),
  );
  expect(html).toContain(
    `href="/manufacturing/production-orders/9?from=receipts&amp;lista=${encodeURIComponent("tab=completas&co_page=2")}"`,
  );
});

test.describe("celdas reales que cruzan módulos", () => {
  for (const c of CASES) {
    test(`${c.name}: texto con el permiso del origen, enlace con el del destino`, () => {
      const plain = render([c.origin], c.node());
      expect(plain).not.toContain("<a ");
      expect(render([c.origin, c.dest], c.node())).toContain("<a ");
    });
  }
});
