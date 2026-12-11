import { expect, test } from "@playwright/test";
import { MENU_ITEM_HIGHLIGHT_CLASS, menuItemClassName } from "@/src/components/menuItemStyles";

test.describe("menuItemClassName (EC-1083)", () => {
  test("por defecto: resaltado tenue con `!`, gris en reposo y texto xs", () => {
    const className = menuItemClassName();
    expect(className).toContain(MENU_ITEM_HIGHLIGHT_CLASS);
    expect(className).toContain("text-slate-600! dark:text-slate-300!");
    expect(className).toContain("text-xs");
    expect(className).not.toContain("h-auto!");
    expect(className).toContain("data-disabled:cursor-not-allowed!");
  });

  test("`selected` deja el texto en sky también en reposo, sin el gris", () => {
    const className = menuItemClassName({ selected: true });
    expect(className).toContain("text-sky-700! dark:text-sky-400!");
    expect(className).not.toContain("text-slate-600!");
    // Resaltado propio, distinto del slate de los demás items.
    expect(className).toContain("data-highlighted:bg-sky-100!");
    expect(className).not.toContain(MENU_ITEM_HIGHLIGHT_CLASS);
  });

  test("`destructive` manda sobre `selected` y `tone`: rojo de Radix, sin otro resaltado", () => {
    const className = menuItemClassName({ destructive: true, selected: true, tone: "warning" });
    expect(className).toContain("text-(--red-11)!");
    expect(className).not.toContain("sky-");
    expect(className).not.toContain("amber");
  });

  test("`size: \"sm\"` y `multiline` cambian solo el tamaño y el alto", () => {
    const className = menuItemClassName({ size: "sm", multiline: true });
    expect(className).toContain("text-sm");
    expect(className).not.toContain("text-xs");
    expect(className).toContain("h-auto! min-h-8 py-1.5!");
  });
});
