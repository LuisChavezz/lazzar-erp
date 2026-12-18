import { expect, test } from "@playwright/test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { SessionProvider, type SessionProviderProps } from "next-auth/react";
import type { Session } from "next-auth";
import { ProductionOrderConsumptionSection } from "@/src/features/production-order-consumption/components/ProductionOrderConsumptionSection";
import {
  RecalculateConsumptionDialog,
  RecalculateConsumptionResult,
  RecalculationMaterialOption,
} from "@/src/features/production-order-consumption/components/RecalculateConsumptionDialog";
import {
  recalculationMaterials,
  type RecalculationMaterial,
} from "@/src/features/production-order-consumption/utils/consumptionRecords";
import { ProductionOrderPageContent } from "@/src/features/production-orders/components/ProductionOrderPageContent";
import { productionOrderOnboardingKey } from "@/src/features/production-orders/hooks/useProductionOrderOnboarding";
import type {
  ProductionOrderConsumoResumen,
  ProductionOrderOnboarding,
} from "@/src/features/production-orders/interfaces/production-order.interface";
import { isPwElement, toReactElement } from "./support/pwJsx";
import type { PermissionGate } from "@/src/utils/permissionGate";

/**
 * "Recalcular consumos" en la página de la OP (EC-857): la página le pasa al
 * diálogo los materiales que el backend acepta recalcular (planeado ≠ 0), uno por
 * producto con sus colores, y bloqueados los que tienen un color sin planeado (EC-1151),
 * y el botón de la sección se apaga con su motivo cuando ninguno lo es.
 *
 * La página corre de verdad: su función se llama dentro del render de una
 * sonda (sus hooks son los de la sonda, con un `QueryClient` que ya trae la
 * OP), y se recorre el árbol que devuelve para leer las props con que monta
 * el diálogo y la sección. La sección se renderiza con `react-dom/server`.
 */

const OP_ID = 52;

const resumen = (overrides: Partial<ProductionOrderConsumoResumen>): ProductionOrderConsumoResumen => ({
  producto: 1,
  producto_nombre: "GABARDINA",
  producto_variante: null,
  producto_variante_sku: null,
  unidad: "M",
  planeado: "120.0000",
  ajustes: "20.0000",
  actual: "140.0000",
  ...overrides,
});

const op = (consumosResumen: ProductionOrderConsumoResumen[]): ProductionOrderOnboarding => ({
  op_id: OP_ID,
  folio_op: "2026-OP-00022",
  estatus_op: 2,
  estatus_op_display: "Preparacion",
  fecha_inicio: "2026-10-15T08:46:15-06:00",
  fecha_fin: null,
  observaciones: null,
  cerrar_orden: false,
  activo: true,
  empresa: 1,
  empresa_nombre: "LAZZAR",
  sucursal: 1,
  sucursal_nombre: "Toneles",
  pedido: null,
  pedido_folio: null,
  ruta_produccion: null,
  usuario_asignado: 4,
  usuario_nombre: "Operador",
  pedidos: [],
  op_info: "2026-OP-00022",
  productos: [],
  consumos: [
    { consumo_produccion_id: 22, detalles: [{ producto: 1, producto_nombre: "GABARDINA", producto_variante: null, producto_variante_sku: null, cantidad: "120.0000" }] },
  ],
  consumos_resumen: consumosResumen,
});

/** `createElement` pasa los hijos aparte; el tipo de `SessionProvider` los exige como prop. */
const SessionProviderWithChildren = SessionProvider as ComponentType<Omit<SessionProviderProps, "children">>;

type TreeNode = { type: unknown; props: Record<string, unknown> };

/** Elementos del árbol (JSX del runner o de React), sin renderizar. */
const elementsOf = (node: unknown): TreeNode[] => {
  if (Array.isArray(node)) return node.flatMap(elementsOf);
  if (typeof node !== "object" || node === null || !("props" in node) || !("type" in node)) return [];
  const element = node as TreeNode;
  if (!isPwElement(node) && typeof element.props !== "object") return [];
  return [element, ...elementsOf(element.props?.children)];
};

/** Corre la página con la OP en caché y devuelve las props de sus hijos clave. */
function pagePropsFor(detail: ProductionOrderOnboarding, permissions: string[] = ["R-PRODUCCION-OP", "E-PRODUCCION-OP"]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(productionOrderOnboardingKey(OP_ID), detail);
  let tree: unknown;
  const Probe = ({ onTree }: { onTree: (value: unknown) => void }) => {
    onTree(ProductionOrderPageContent({ orderId: String(OP_ID) }));
    return null;
  };
  // La página lee los permisos de la sesión (EC-895): se le da una ya resuelta.
  const session = { user: { role: "user", permissions }, expires: "2999-01-01T00:00:00.000Z" } as unknown as Session;
  renderToString(
    createElement(
      SessionProviderWithChildren,
      { session, refetchOnWindowFocus: false },
      createElement(QueryClientProvider, { client }, createElement(Probe, { onTree: (value) => (tree = value) })),
    ),
  );
  const elements = elementsOf(tree);
  const propsOf = (type: unknown) => {
    const element = elements.find((candidate) => candidate.type === type);
    if (!element) throw new Error("La página no montó el componente esperado");
    return element.props;
  };
  return {
    dialog: propsOf(RecalculateConsumptionDialog) as { materials: RecalculationMaterial[] },
    section: propsOf(ProductionOrderConsumptionSection) as {
      products: ProductionOrderConsumoResumen[];
      recalculableCount: number;
      recalculateAccess: string;
    },
  };
}

test.describe("Recalcular consumos en la página de la OP", () => {
  const conPlaneado = resumen({ producto: 1 });
  const soloEnAjuste = resumen({
    producto: 2,
    producto_nombre: "BOTON",
    planeado: "0.0000",
    ajustes: "5.0000",
    actual: "5.0000",
  });

  test("el diálogo recibe solo los materiales con planeado; la tabla, todos", () => {
    const { dialog, section } = pagePropsFor(op([conPlaneado, soloEnAjuste]));
    expect(dialog.materials.map((material) => material.producto)).toEqual([1]);
    expect(section.products.map((row) => row.producto)).toEqual([1, 2]);
    expect(section.recalculableCount).toBe(1);
  });

  test("sin materiales con planeado, el botón se apaga y dice por qué", () => {
    const { dialog, section } = pagePropsFor(op([soloEnAjuste]));
    expect(dialog.materials).toEqual([]);
    expect(section.recalculableCount).toBe(0);

    const html = renderToString(
      toReactElement(
        createElement(ProductionOrderConsumptionSection, {
          consumos: op([soloEnAjuste]).consumos,
          products: section.products,
          recalculableCount: section.recalculableCount,
          isClosed: false,
          recalculateAccess: "allowed",
          onRecalculate: () => {},
        }),
      ),
    );
    const button = /<span title="([^"]*)"><button[^>]*?(disabled="")?[^>]*>Recalcular consumos<\/button>/.exec(html);
    expect(button, "la sección no pintó el botón").not.toBeNull();
    expect(button?.[1]).toBe("Ningún material tiene consumo planeado: no hay nada que recalcular.");
    expect(button?.[0]).toContain('disabled=""');
  });

  test("sin E-PRODUCCION-OP, el botón se apaga con el motivo de permiso (EC-895)", () => {
    expect(pagePropsFor(op([conPlaneado]), ["R-PRODUCCION-OP"]).section.recalculateAccess).toBe("denied");
    expect(pagePropsFor(op([conPlaneado]), ["R-PRODUCCION-OP", "C-PRODUCCION-OP"]).section.recalculateAccess).toBe("denied");
    const { section } = pagePropsFor(op([conPlaneado]));
    expect(section.recalculateAccess).toBe("allowed");
    const render = (recalculateAccess: PermissionGate) =>
      renderToString(
        toReactElement(
          createElement(ProductionOrderConsumptionSection, {
            consumos: op([conPlaneado]).consumos,
            products: section.products,
            recalculableCount: section.recalculableCount,
            isClosed: false,
            recalculateAccess,
            onRecalculate: () => {},
          }),
        ),
      );
    const re = /<span(?: title="([^"]*)")?><button[^>]*?(disabled="")?[^>]*>Recalcular consumos<\/button>/;
    const sin = re.exec(render("denied"));
    expect(sin?.[1]).toBe(
      "No tienes permiso para editar órdenes de producción: no puedes recalcular sus consumos.",
    );
    expect(sin?.[0]).toContain('disabled=""');
    // Pendiente (la sesión carga o se recupera): deshabilitado, SIN afirmar que falte el permiso.
    const pendiente = re.exec(render("pending"));
    expect(pendiente?.[1]).toBe("Comprobando tus permisos…");
    expect(pendiente?.[0]).toContain('disabled=""');
    const con = re.exec(render("allowed"));
    expect(con, "la sección no pintó el botón").not.toBeNull();
    expect(con?.[0]).not.toContain('disabled=""');
  });
});

test.describe("Recalcular consumos con colores del mismo material (EC-1151)", () => {
  const negro = resumen({ producto: 5, producto_nombre: "SHIFON - NEGRO", producto_variante: 700, producto_variante_sku: "1SF00-NEG", planeado: "6.0000" });
  const gris = resumen({ producto: 5, producto_nombre: "SHIFON - GRIS", producto_variante: 701, producto_variante_sku: "1SF00-GRI", planeado: "3.0000" });
  const sinColor = resumen({ producto: 5, producto_nombre: "SHIFON", planeado: "1.0000" });
  const boton = resumen({ producto: 2, producto_nombre: "BOTON" });
  const html = (element: unknown) => renderToString(toReactElement(element));
  const option = (material: RecalculationMaterial) =>
    html(
      createElement(RecalculationMaterialOption, {
        material,
        name: "productos",
        checked: false,
        onToggle: () => {},
        onBlur: () => {},
      }),
    );

  test("una casilla por material, con todos sus colores", () => {
    const { dialog, section } = pagePropsFor(op([negro, boton, gris, sinColor]));
    expect(dialog.materials.map((material) => [material.producto, material.rows.length])).toEqual([[5, 3], [2, 1]]);
    expect(section.recalculableCount).toBe(2);
    const casilla = option(dialog.materials[0]);
    expect(casilla.match(/type="checkbox"/g)).toHaveLength(1);
    for (const nombre of ["SHIFON - NEGRO", "SHIFON - GRIS", ">SHIFON<"]) expect(casilla).toContain(nombre);
    expect(casilla).not.toContain("disabled=");
    expect(casilla).not.toContain("No se puede recalcular");
  });

  test("con un color sin planeado, el material sigue a la vista, deshabilitado y con el motivo", () => {
    const { dialog, section } = pagePropsFor(op([negro, { ...gris, planeado: "0.0000" }, boton]));
    expect(dialog.materials.map((material) => material.producto)).toEqual([5, 2]);
    expect(section.recalculableCount).toBe(1);
    const casilla = option(dialog.materials[0]);
    expect(casilla).toContain('disabled=""');
    expect(casilla).toContain("No se puede recalcular: sin consumo planeado en SHIFON - GRIS.");
    const describedBy = /aria-describedby="([^"]+)"/.exec(casilla)?.[1];
    expect(casilla).toContain(`id="${describedBy}"`);
  });

  test("si ningún material se puede marcar, el botón de la sección dice que es por un color", () => {
    const rows = [negro, { ...gris, planeado: "0.0000" }];
    const { section } = pagePropsFor(op(rows));
    expect(section.recalculableCount).toBe(0);
    expect(
      html(
        createElement(ProductionOrderConsumptionSection, {
          consumos: op(rows).consumos,
          products: section.products,
          recalculableCount: 0,
          isClosed: false,
          recalculateAccess: "allowed",
          onRecalculate: () => {},
        }),
      ),
    ).toContain("alguno de sus colores no tiene consumo planeado");
  });

  test("el resultado nombra cada cambio por su color", () => {
    const cambio = { consumido_antes: "1.0000", consumido_despues: "2.0000", delta: "1.0000" };
    const resultado = html(
      createElement(RecalculateConsumptionResult, {
        result: {
          op: OP_ID,
          cantidad_real_corte: "4",
          consumo_produccion: 9,
          cambios: [
            { producto_id: 5, producto_variante_id: 701, ...cambio },
            { producto_id: 5, producto_variante_id: 700, ...cambio },
            { producto_id: 5, producto_variante_id: null, ...cambio },
          ],
        },
        materials: recalculationMaterials([negro, gris, sinColor]),
        onClose: () => {},
      }),
    );
    expect([...resultado.matchAll(/>(SHIFON[^<]*)</g)].map((match) => match[1])).toEqual([
      "SHIFON - GRIS",
      "SHIFON - NEGRO",
      "SHIFON",
    ]);
  });
});
