import { expect, test } from "@playwright/test";
import { Theme } from "@radix-ui/themes";
import { SessionProvider } from "next-auth/react";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { ViewIcon } from "@/src/components/Icons";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { toReactElement } from "./support/pwJsx";

/**
 * EC-1002: `accent` en el modo nombre de `FolioActionMenu` y `disabled` en
 * `ListExportButtons`. Ambos son opcionales: sin ellos el HTML es el de
 * siempre, para no cambiar a ninguno de los demás listados.
 */

const DEFAULT_NAME_CLASS =
  "group inline-flex items-center gap-1 min-w-0 font-medium text-slate-700 dark:text-slate-200 hover:text-sky-600 dark:hover:text-sky-400 hover:underline transition-colors cursor-pointer text-left";
const ACCENT_NAME_CLASS =
  "group inline-flex items-center gap-1 min-w-0 font-medium text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 hover:underline transition-colors cursor-pointer text-left";

const items = [{ label: "Editar", icon: ViewIcon, href: "/x" }];

const render = (props: ComponentProps<typeof FolioActionMenu>) =>
  renderToStaticMarkup(
    createElement(
      Theme,
      null,
      createElement(
        SessionProvider,
        { session: null } as Parameters<typeof SessionProvider>[0],
        toReactElement(createElement(FolioActionMenu, props)),
      ),
    ),
  );

test.describe("FolioActionMenu en modo nombre", () => {
  test("sin `accent` (o en false), las clases son las de siempre", () => {
    for (const props of [{}, { accent: false }]) {
      const html = render({ name: "ACME", items, ...props });
      expect(html).toContain(`class="${DEFAULT_NAME_CLASS}"`);
    }
  });

  test("con `accent`, el nombre va en azul", () => {
    const html = render({ name: "ACME", items, accent: true });
    expect(html).toContain(`class="${ACCENT_NAME_CLASS}"`);
    expect(html).not.toContain(DEFAULT_NAME_CLASS);
  });

  test("el color de un nombre derivado le gana al azul", () => {
    const html = render({ name: "ACME", items, accent: true, derivedNameHint: "Sin título" });
    expect(html).toContain('class="truncate italic text-slate-400 dark:text-slate-500"');
  });

  test("sin acciones es el mismo texto plano, con o sin `accent`", () => {
    const html = render({ name: "ACME", items: [], accent: true });
    expect(html).toBe(render({ name: "ACME", items: [] }));
    expect(html).not.toContain("<button");
    expect(html).not.toContain("text-sky");
  });
});

test.describe("ListExportButtons", () => {
  const props = { subject: "facturas", onExcel: () => {}, onPdf: () => {} };
  const html = (disabled?: boolean) =>
    renderToStaticMarkup(toReactElement(createElement(ListExportButtons, { ...props, disabled })));

  test("sin `disabled`, los dos botones siguen activos", () => {
    expect(html()).not.toContain('disabled=""');
    expect(html(false)).toBe(html());
  });

  test("con `disabled`, los dos se desactivan", () => {
    expect(html(true).match(/disabled=""/g)).toHaveLength(2);
  });
});
