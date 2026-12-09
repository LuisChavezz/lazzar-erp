import { expect, test } from "@playwright/test";
import type { ActionMenuItem } from "@/src/components/ActionMenu";
import {
  actionMenuItemClassName,
  getVisibleActionItems,
  hasSeparatorBefore,
} from "@/src/utils/actionMenuVisibility";

/**
 * Pruebas unitarias de EC-635: la regla de visibilidad de `ActionMenu`. Si no
 * deja ningún item, el menú cae a su `renderWhenEmpty` (el nombre de la fila
 * como texto plano en el modo nombre de `FolioActionMenu`).
 */

const Icon = () => null;
const item = (label: string, extra: Partial<ActionMenuItem> = {}): ActionMenuItem => ({ label, icon: Icon, ...extra });

const rh = { role: "user", permissions: ["R-RH", "E-RH"] };

test.describe("getVisibleActionItems", () => {
  test("sin `visible` ni `permission` el item se ve; `visible: false` lo oculta", () => {
    const visible = getVisibleActionItems([item("Editar"), item("Desactivar", { visible: false })], rh);
    expect(visible.map((i) => i.label)).toEqual(["Editar"]);
  });

  test("con `permission`, solo si el usuario la tiene (o es admin)", () => {
    const items = [item("Editar", { permission: "E-RH" }), item("Borrar", { permission: "D-RH" })];
    expect(getVisibleActionItems(items, rh).map((i) => i.label)).toEqual(["Editar"]);
    expect(getVisibleActionItems(items, { role: "admin", permissions: [] })).toHaveLength(2);
    expect(getVisibleActionItems(items, null)).toEqual([]);
  });

  test("usuario de solo lectura en un catálogo sin \"Ver detalle\": no queda ningún item", () => {
    const items = [
      item("Editar", { visible: false }),
      item("Desactivar", { visible: false }),
      item("Reactivar", { permission: "D-RH" }),
    ];
    expect(getVisibleActionItems(items, rh)).toEqual([]);
  });

  test("sin items no hay nada visible", () => {
    expect(getVisibleActionItems([], rh)).toEqual([]);
  });
});

test.describe("separador y acción destructiva (EC-1079)", () => {
  const separatorsOf = (items: ActionMenuItem[]) => {
    const visible = getVisibleActionItems(items, rh);
    return visible.map((visibleItem, index) => [visibleItem.label, hasSeparatorBefore(visible, index)]);
  };

  test("con un item visible antes, el separador se pinta", () => {
    expect(
      separatorsOf([item("Retener"), item("Cancelar pedido", { separatorBefore: true })]),
    ).toEqual([
      ["Retener", false],
      ["Cancelar pedido", true],
    ]);
  });

  test("si el item anterior está oculto, no queda una raya al inicio del menú", () => {
    expect(
      separatorsOf([
        item("Ver stock digital", { visible: false }),
        item("Retener", { permission: "D-RH" }),
        item("Cancelar pedido", { separatorBefore: true }),
      ]),
    ).toEqual([["Cancelar pedido", false]]);
  });

  test("destructiva manda sobre `tone`: rojo de Radix, sin el tinte del tono", () => {
    const className = actionMenuItemClassName(
      item("Cancelar pedido", { destructive: true, tone: "warning" }),
    );
    expect(className).toContain("text-(--red-11)!");
    expect(className).not.toContain("amber");
    expect(className).not.toContain("sky-600");
  });

  test("con `tone` va solo su resaltado; sin él, el de siempre (ambos con `!`)", () => {
    const toned = actionMenuItemClassName(item("Cancelar", { tone: "danger" }));
    expect(toned).toContain("data-highlighted:bg-rose-50!");
    expect(toned).not.toContain("data-highlighted:bg-slate-50!");
    expect(actionMenuItemClassName(item("Editar"))).toContain("data-highlighted:bg-slate-50!");
    // El color en reposo gana a Radix en ambos temas; la destructiva usa el suyo.
    expect(actionMenuItemClassName(item("Editar"))).toContain("text-slate-600! dark:text-slate-300!");
    expect(actionMenuItemClassName(item("Cancelar pedido", { destructive: true }))).not.toContain("text-slate-600");
  });
});
