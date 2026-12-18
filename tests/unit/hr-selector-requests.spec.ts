import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1147: qué piden los selectores de RH. Se montan en Chromium los hooks
 * REALES del pase de lista, de los formularios y del puesto, y el `PayrollForm`
 * REAL; solo se sustituyen `v1_api` (datos fijos, anota cada petición en
 * `window.__requests`) y la empresa de la sesión. El backend simulado imita el
 * contrato de nucleo-erp#1924: sin `sucursal` devuelve a toda la empresa.
 */

const STUBS = {
  "next/link": `exports.__esModule = true; exports.default = "a";`,
  "@/src/api/v1.api": `
    var EMPLEADOS = [
      { id: 1, nombre: "ANA", apellido_paterno: "PEREZ", activo: true, sucursal: 1 },
      { id: 2, nombre: "BETO", apellido_paterno: "RUIZ", activo: false, sucursal: 3 },
      { id: 3, nombre: "CARLA", apellido_paterno: "SOTO", activo: true, sucursal: 9 },
    ].map(function (e) {
      return Object.assign({ numero_empleado: "E-" + e.id, apellido_materno: "", departamento: 1, puesto: 1,
        turno: null, nombre_completo: e.nombre + " " + e.apellido_paterno }, e);
    });
    var PUESTOS = [
      { id: 1, nombre: "COSTURERA", area: null, area_nombre: null, activo: true },
      { id: 5, nombre: "PLANCHADOR", area: null, area_nombre: null, activo: false },
    ];
    window.__requests = [];
    var has = function (list, id) { return String(list).split(",").indexOf(String(id)) >= 0; };
    exports.v1_api = {
      get: function (url, config) {
        var params = (config && config.params) || {};
        if (url.indexOf("/nucleo/mis-sucursales/") === 0) {
          return new Promise(function (resolve) {
            window.__releaseBranches = function () { resolve({ data: window.__branches }); };
          });
        }
        if (url.indexOf("/selector/") < 0) return Promise.resolve({ data: [] });
        window.__requests.push([url, params]);
        var rows = (url === "/hr/empleados/selector/" ? EMPLEADOS : PUESTOS).filter(function (row) {
          if (params.ids) return has(params.ids, row.id);
          if (params.activo !== "todos" && !row.activo) return false;
          return !params.sucursal || has(params.sucursal, row.sucursal);
        });
        return Promise.resolve({ data: { count: rows.length, next: null, previous: null, results: rows } });
      },
    };
  `,
  "@/src/features/workspace/hooks/useSessionCompanyDetails": `
    exports.useSessionCompanyDetails = function () {
      return { sessionCompany: { status: "ready", companyId: 1 }, name: "EMPRESA" };
    };
  `,
};

const HARNESS = `
  var React = window.__modules[0];
  var RQ = window.__modules[2];
  var Theme = window.__modules[3].Theme;
  var employees = window.__modules[4];
  var positions = window.__modules[5];
  var PayrollForm = window.__modules[6].default;
  var h = React.createElement;
  var VIEWS = {
    rollCall: function () {
      return employees.useAllEmployeesSelector({ activo: "true" }).employees.map(function (e) { return e.id; });
    },
    employeeForm: function () {
      var o = employees.useActiveEmployeeOptions([2]);
      var saved = o.employeeById.get(2);
      return [o.activeEmployees.length, saved ? saved.nombre_completo + "|" + saved.activo : null];
    },
    positionForm: function () {
      var o = positions.useActivePositionOptions(5);
      var saved = o.positionById.get(5);
      return [o.activePositions.length, saved ? saved.nombre + "|" + saved.activo : null];
    },
  };
  window.__mount = function (view, cacheWholeCompany) {
    var client = new RQ.QueryClient({ defaultOptions: { queries: { retry: false } } });
    if (cacheWholeCompany) {
      client.setQueryData(employees.allEmployeesSelectorQueryKey({ activo: "todos" }), {
        count: 1, next: null, previous: null,
        results: [{ id: 99, nombre: "AJENO", apellido_paterno: "X", apellido_materno: "", activo: true, sucursal: 9 }],
      });
    }
    function Probe() { return h("output", null, JSON.stringify(VIEWS[view]())); }
    var body = view === "payroll"
      ? h(PayrollForm, { onSuccess: function () {}, defaultQuincena: { year: 2026, month: 12, half: 1 } })
      : h(Probe);
    window.__modules[1].createRoot(document.getElementById("root")).render(
      h(RQ.QueryClientProvider, { client: client }, h(Theme, null, body))
    );
  };
`;

const ORIGIN = "http://harness.test";
let script: string | undefined;

const mount = async (
  page: Page,
  view: string,
  { branches = [], cached = false }: { branches?: { id: number; nombre: string }[]; cached?: boolean } = {},
) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "@radix-ui/themes",
      "@/src/features/employees/hooks/useEmployeeSelector",
      "@/src/features/positions/hooks/usePositionSelector",
      "@/src/features/payroll/components/PayrollForm",
    ],
    { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(
    script,
  )}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  await page.goto(`${ORIGIN}/`);
  await page.evaluate(`window.__branches = ${JSON.stringify(branches)}`);
  await page.evaluate(`window.__mount(${JSON.stringify(view)}, ${cached})`);
};

const requests = (page: Page) => page.evaluate("window.__requests");
const releaseBranches = async (page: Page) => {
  await page.waitForFunction("!!window.__releaseBranches");
  await page.evaluate("window.__releaseBranches()");
};

const EMPLEADOS = "/hr/empleados/selector/";
const PUESTOS = "/hr/puestos/selector/";

test("pase de lista: una sola petición con limit=all y sin offset", async ({ page }) => {
  await mount(page, "rollCall");
  await expect(page.locator("output")).toHaveText("[1,3]");
  expect(await requests(page)).toEqual([[EMPLEADOS, { activo: "true", limit: "all" }]]);
});

test("formularios: los activos con limit=all y el empleado guardado, inactivo, por ids", async ({ page }) => {
  await mount(page, "employeeForm");
  await expect(page.locator("output")).toHaveText('[2,"BETO RUIZ|false"]');
  expect(await requests(page)).toEqual([
    [EMPLEADOS, { activo: "true", limit: "all" }],
    [EMPLEADOS, { ids: "2" }],
  ]);
});

test("puesto del empleado: los activos con limit=all y el guardado, inactivo, por ids", async ({ page }) => {
  await mount(page, "positionForm");
  await expect(page.locator("output")).toHaveText('[1,"PLANCHADOR|false"]');
  expect(await requests(page)).toEqual([
    [PUESTOS, { activo: "true", limit: "all" }],
    [PUESTOS, { ids: "5" }],
  ]);
});

test("nómina: espera a las sucursales y las manda separadas por comas", async ({ page }) => {
  await mount(page, "payroll", { branches: [{ id: 3, nombre: "GDL" }, { id: 1, nombre: "CDMX" }] });
  const select = page.locator('select[name="empleado"]');
  await expect(select).toContainText("Cargando empleados...");
  await page.waitForFunction("!!window.__releaseBranches");
  expect(await requests(page)).toEqual([]);

  await releaseBranches(page);
  await expect(select.locator("option")).toHaveText(["Seleccionar...", "ANA PEREZ", "BETO RUIZ (inactivo)"]);
  expect(await requests(page)).toEqual([[EMPLEADOS, { activo: "todos", sucursal: "1,3", limit: "all" }]]);
});

test("nómina sin sucursales: no consulta ni lee de la caché a toda la empresa", async ({ page }) => {
  await mount(page, "payroll", { cached: true });
  await releaseBranches(page);
  await expect(page.getByText("Ningún empleado pertenece a tus sucursales.")).toBeVisible();
  await expect(page.locator('select[name="empleado"] option')).toHaveText(["No hay empleados en tus sucursales"]);
  expect(await requests(page)).toEqual([]);
});
