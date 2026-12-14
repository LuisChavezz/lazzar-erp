import { expect, test } from "@playwright/test";
import { createElement, type ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import { ServerSearchPickerDialogContent } from "@/src/components/ServerSearchPickerDialogContent";
import {
  onboardingPedidoSelectionError,
  resolveOnboardingPedidoSelection,
} from "@/src/features/orders/utils/onboardingPedidoSelection";
import { toReactElement } from "./support/pwJsx";

/**
 * EC-1095: selector de pedidos de los onboardings de Surtido, OB, OR y OCM.
 *
 * - Lo que se puede elegir lo decide `elegible` (de `ids`), nunca el saldo.
 * - El pedido fijado que dejó de ser elegible muestra el motivo, se puede
 *   quitar y bloquea "Confirmar selección".
 */

interface Row {
  id: number;
  folio: string | null;
  cliente: number | null;
  cliente_nombre: string | null;
  sucursal: number | null;
  sucursal_nombre: string | null;
  elegible: boolean;
}

const row = (id: number, elegible = true): Row => ({
  id,
  folio: `P-${id}`,
  cliente: 1,
  cliente_nombre: "Cliente",
  sucursal: 1,
  sucursal_nombre: "Matriz",
  elegible,
});

test.describe("resolveOnboardingPedidoSelection", () => {
  const resolve = (params: Partial<Parameters<typeof resolveOnboardingPedidoSelection<Row>>[0]>) =>
    resolveOnboardingPedidoSelection<Row>({
      pedidoId: 0,
      itemsById: new Map(),
      isResolved: false,
      confirmed: null,
      ...params,
    });

  test("sin pedido no hay nada que resolver", () => {
    expect(resolve({}).status).toBe("none");
  });

  test("manda la respuesta de ids: elegible o no", () => {
    expect(resolve({ pedidoId: 5, itemsById: new Map([[5, row(5)]]), isResolved: true }).status).toBe("ok");
    const ineligible = resolve({ pedidoId: 5, itemsById: new Map([[5, row(5, false)]]), isResolved: true });
    expect(ineligible.status).toBe("ineligible");
    expect(ineligible.row?.id).toBe(5);
  });

  test("ids respondió sin el pedido: ya no está disponible", () => {
    expect(resolve({ pedidoId: 5, isResolved: true, confirmed: row(5) }).status).toBe("missing");
  });

  test("mientras ids responde sirve lo confirmado; sin eso, cargando", () => {
    expect(resolve({ pedidoId: 5, confirmed: row(5) }).status).toBe("ok");
    expect(resolve({ pedidoId: 5, confirmed: row(6) }).status).toBe("loading");
  });

  test("mensaje del campo solo para lo que ya no sirve", () => {
    expect(onboardingPedidoSelectionError("ineligible", "MOTIVO")).toBe("MOTIVO");
    expect(onboardingPedidoSelectionError("missing", "MOTIVO")).toContain("ya no está disponible");
    expect(onboardingPedidoSelectionError("ok", "MOTIVO")).toBeNull();
    expect(onboardingPedidoSelectionError("loading", "MOTIVO")).toBeNull();
  });
});

test.describe("ServerSearchPickerDialogContent — getItemDisabledReason", () => {
  type Props = ComponentProps<typeof ServerSearchPickerDialogContent<Row>>;

  const render = (overrides: Partial<Props>) => {
    const props: Props = {
      title: "Seleccionar pedido",
      subtitle: "Sub",
      query: {
        search: "",
        setSearch: () => {},
        results: [],
        total: 0,
        hasResults: true,
        isInitialError: false,
        isSearching: false,
        refetch: () => {},
      },
      searchPlaceholder: "Buscar...",
      initialSelected: null,
      getKey: (r) => r.id,
      renderContent: (r) => createElement("span", { "data-row": r.id }, r.folio),
      emptyMessage: "VACIO",
      noResultsMessage: "SIN",
      errorMessage: "ERROR",
      onConfirm: () => {},
      onCancel: () => {},
      ...overrides,
    };
    return renderToString(toReactElement(createElement(ServerSearchPickerDialogContent<Row>, props)));
  };

  /** ¿El `<button>` de "Confirmar selección" lleva el atributo `disabled`? */
  const confirmDisabled = (html: string) => {
    const at = html.indexOf("Confirmar selección");
    const start = html.lastIndexOf("<button", at);
    const tag = html.slice(start, html.indexOf(">", start) + 1);
    return /\sdisabled(=""|\s|>)/.test(tag);
  };

  const reason = (r: Row) => (r.elegible ? null : "MOTIVO-INELEGIBLE");

  test("una selección fijada no elegible muestra el motivo y bloquea confirmar", () => {
    const html = render({ initialSelected: row(5, false), getItemDisabledReason: reason });
    expect(html).toContain("MOTIVO-INELEGIBLE");
    expect(confirmDisabled(html)).toBe(true);
  });

  test("una selección elegible se puede confirmar", () => {
    const html = render({ initialSelected: row(5), getItemDisabledReason: reason });
    expect(html).not.toContain("MOTIVO-INELEGIBLE");
    expect(confirmDisabled(html)).toBe(false);
  });

  test("sin la prop todo sigue igual: la fijada no muestra motivo y se confirma", () => {
    const html = render({ initialSelected: row(5, false) });
    expect(html).not.toContain("MOTIVO-INELEGIBLE");
    expect(confirmDisabled(html)).toBe(false);
  });
});
