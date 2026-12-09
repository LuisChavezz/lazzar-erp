import { expect, test } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { toReactElement } from "./support/pwJsx";

/**
 * EC-1002: `disabled` en `ListExportButtons` es opcional: sin él, los dos
 * botones siguen activos.
 */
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
