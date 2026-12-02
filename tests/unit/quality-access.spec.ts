import { expect, test } from "@playwright/test";
import { getSidebarItems } from "@/src/utils/getSidebarItems";
import { canAccessRoute } from "@/src/utils/routeAccess";

/** EC-995: Calidad se abre con el código que el backend exige para leerla. */

const QUALITY_PATH = "/wms/quality-inspections";
const user = (...permissions: string[]) => ({ role: "user", permissions });
const sidebarHrefs = (profile: ReturnType<typeof user>) =>
  getSidebarItems(profile, QUALITY_PATH).flatMap((section) => section.items.map((item) => item.href));

test("Calidad se abre con R-WMS-RECEPCIONES y sale en el sidebar", () => {
  expect(canAccessRoute(QUALITY_PATH, user("R-WMS-RECEPCIONES"))).toBe(true);
  expect(sidebarHrefs(user("R-WMS-RECEPCIONES"))).toContain(QUALITY_PATH);
});

test("ni R-WMS-CALIDAD, ni el módulo, ni C-WMS-RECEPCIONES la abren", () => {
  for (const code of ["R-WMS-CALIDAD", "R-WMS", "C-WMS-RECEPCIONES"]) {
    expect(canAccessRoute(QUALITY_PATH, user(code)), code).toBe(false);
    expect(sidebarHrefs(user(code)), code).not.toContain(QUALITY_PATH);
  }
});
