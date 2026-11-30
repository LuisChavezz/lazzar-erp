import { expect, test } from "@playwright/test";
import { Theme } from "@radix-ui/themes";
import { SessionProvider } from "next-auth/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DocumentosBlocks } from "@/src/features/orders/components/OrderDocumentsSheet";
import type {
  PedidoDocumentoSalidaMaquila,
  PedidoDocumentos,
} from "@/src/features/orders/interfaces/pedido-documentos.interface";
import { documentosSubtitle, patchDocumentosDespacho } from "@/src/features/orders/utils/pedidoDocumentos";
import { toReactElement } from "./support/pwJsx";

/**
 * EC-923 y EC-1001: `documentos/` manda en `null` las secciones que el usuario
 * no puede leer (hoy, hasta cinco; nucleo-erp #1304 y #1322). La hoja no
 * revienta con NINGUNA de las 15 en `null` (ni ausente): oculta su bloque, sin
 * mostrarlo como "Sin registros", y la sección que se queda sin bloques.
 *
 * El JSX del componente lo compila el runner a su propio formato:
 * `toReactElement` lo devuelve a elementos de React. Los enlaces de la hoja
 * leen la sesión, así que va dentro de un `SessionProvider` sin sesión (y de
 * `Theme`, por los badges). Corren con `npm run test:unit`.
 */

const docs = (overrides: Partial<PedidoDocumentos> = {}): PedidoDocumentos => ({
  cotizaciones: [],
  ordenes_compra: [],
  pre_ordenes: [],
  ordenes_produccion: [],
  ordenes_bordado: [],
  ordenes_reflejante: [],
  ordenes_corte_manga: [],
  salidas_maquila: [],
  pickings: [],
  packings: [],
  despachos: [],
  envios: [],
  movimientos_inventario: [],
  facturas: [],
  cobros: [],
  ...overrides,
});

const render = (data: PedidoDocumentos) =>
  renderToStaticMarkup(
    createElement(
      Theme,
      null,
      createElement(
        SessionProvider,
        { session: null } as Parameters<typeof SessionProvider>[0],
        toReactElement(
          createElement(DocumentosBlocks, {
            pedidoId: 2129,
            docs: data,
            canOpen: () => false,
            onOpenDoc: () => {},
          }),
        ),
      ),
    ),
  );

/** Títulos de los bloques (`<h3>` de `DocBlock`, sin su contador). */
const blockTitles = (html: string) =>
  [...html.matchAll(/<h3[^>]*>([^<]*)<span/g)].map((m) => m[1].trim());
/** Títulos de las secciones (`<h2>` de `SheetSection`). */
const sectionTitles = (html: string) =>
  [...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((m) => m[1].trim());
/** Subtítulo de la sección con ese título. */
const sectionSubtitle = (html: string, title: string) =>
  html.match(new RegExp(`<h2[^>]*>${title}</h2>.*?<p[^>]*>([^<]*)</p>`))?.[1];

const SM: PedidoDocumentoSalidaMaquila = {
  id: 7,
  folio: "SM-00007",
  estatus: "ENVIADA",
  fecha_envio: "2026-11-20",
  fecha_recepcion: null,
  total_piezas: 10,
  total: null,
  centro_confeccion_nombre: "Maquila Norte",
  op_folio: "OP-1",
  ob_folio: null,
  or_folio: null,
};

test("con todas las secciones en lista se pintan todos los bloques", () => {
  const html = render(docs());
  expect(blockTitles(html)).toEqual(
    expect.arrayContaining(["Pre-órdenes", "Salidas a maquila", "Surtidos", "Facturas", "Cobros"]),
  );
  expect(sectionTitles(html)).toContain("Facturación y cobranza");
  expect(sectionSubtitle(html, "Producción")).toBe("Pre-órdenes, órdenes de trabajo y salidas a maquila.");
});

test("salidas_maquila en null oculta su bloque y su mención en el subtítulo", () => {
  const html = render(docs({ salidas_maquila: null }));
  const blocks = blockTitles(html);
  expect(blocks).not.toContain("Salidas a maquila");
  expect(html).not.toContain("Total del documento SM");
  expect(blocks).toEqual(expect.arrayContaining(["Pre-órdenes", "Órdenes de producción", "Facturas", "Cobros"]));
  expect(sectionSubtitle(html, "Producción")).toBe("Pre-órdenes y órdenes de trabajo.");
});

test("sin salidas_maquila, facturas ni cobros no revienta y oculta los tres", () => {
  const html = render(docs({ salidas_maquila: null, facturas: null, cobros: null }));
  const blocks = blockTitles(html);
  for (const title of ["Salidas a maquila", "Facturas", "Cobros"]) expect(blocks).not.toContain(title);
  expect(sectionTitles(html)).not.toContain("Facturación y cobranza");
  expect(blocks).toContain("Surtidos");
});

test("el total de la SM sigue oculto sin R-PRODUCCION-COSTOS", () => {
  expect(render(docs({ salidas_maquila: [SM] }))).not.toContain("Total del documento SM");
  expect(render(docs({ salidas_maquila: [{ ...SM, total: 1500 }] }))).toContain("Total del documento SM");
});

/** Título del bloque de cada llave, en el orden en que se pintan. */
const BLOCK_TITLES: Record<keyof PedidoDocumentos, string> = {
  cotizaciones: "Cotización",
  ordenes_compra: "Órdenes de compra",
  pre_ordenes: "Pre-órdenes",
  ordenes_produccion: "Órdenes de producción",
  ordenes_bordado: "Órdenes de bordado",
  ordenes_reflejante: "Órdenes de reflejante",
  ordenes_corte_manga: "Órdenes de corte de manga",
  salidas_maquila: "Salidas a maquila",
  pickings: "Surtidos",
  packings: "Embarques",
  despachos: "Despachos",
  envios: "Envíos",
  movimientos_inventario: "Movimientos de inventario",
  facturas: "Facturas",
  cobros: "Cobros",
};
const KEYS = Object.keys(BLOCK_TITLES) as (keyof PedidoDocumentos)[];
const titlesWithout = (...hidden: (keyof PedidoDocumentos)[]) =>
  KEYS.filter((key) => !hidden.includes(key)).map((key) => BLOCK_TITLES[key]);
const without = (...keys: (keyof PedidoDocumentos)[]) =>
  docs(Object.fromEntries(keys.map((key) => [key, null])));

for (const key of KEYS) {
  for (const value of [null, undefined]) {
    test(`${key} en ${value}: se oculta su bloque y quedan los demás`, () => {
      // El tipo no admite `undefined` (el backend manda siempre las 15 llaves).
      const html = render({ ...docs(), [key]: value } as PedidoDocumentos);
      expect(blockTitles(html)).toEqual(titlesWithout(key));
      // Los 14 visibles siguen diciendo "Sin registros"; el oculto, no.
      expect(html.match(/Sin registros/g)).toHaveLength(KEYS.length - 1);
    });
  }
}

test("una lista vacía sigue siendo \"Sin registros\" en los 15 bloques", () => {
  const html = render(docs());
  expect(blockTitles(html)).toEqual(titlesWithout());
  expect(html.match(/Sin registros/g)).toHaveLength(KEYS.length);
});

test("un usuario de WMS (sin OP, SM, facturas ni cobros) ve el resto de la hoja", () => {
  const hidden = ["ordenes_produccion", "salidas_maquila", "facturas", "cobros"] as const;
  const html = render({
    ...without(...hidden),
    pickings: [{ id: 1, folio: "PICK-000029", estado: "Completado", almacen_actual: "APARTADOS" }],
  });
  expect(blockTitles(html)).toEqual(titlesWithout(...hidden));
  expect(sectionTitles(html)).toEqual(["Ventas y compras", "Producción", "Almacén y envíos"]);
  expect(sectionSubtitle(html, "Producción")).toBe("Pre-órdenes y órdenes de trabajo.");
  expect(html).toContain("PICK-000029");
});

const SECTIONS: { title: string; keys: (keyof PedidoDocumentos)[] }[] = [
  { title: "Ventas y compras", keys: ["cotizaciones", "ordenes_compra"] },
  {
    title: "Producción",
    keys: [
      "pre_ordenes",
      "ordenes_produccion",
      "ordenes_bordado",
      "ordenes_reflejante",
      "ordenes_corte_manga",
      "salidas_maquila",
    ],
  },
  {
    title: "Almacén y envíos",
    keys: ["pickings", "packings", "despachos", "envios", "movimientos_inventario"],
  },
  { title: "Facturación y cobranza", keys: ["facturas", "cobros"] },
];

for (const { title, keys } of SECTIONS) {
  test(`${title}: con todos sus bloques en null no se pinta la sección`, () => {
    const html = render(without(...keys));
    expect(sectionTitles(html)).toEqual(SECTIONS.map((section) => section.title).filter((other) => other !== title));
    expect(blockTitles(html)).toEqual(titlesWithout(...keys));
  });
}

const NO_ACCESS = "No tienes acceso a los documentos de este pedido.";

for (const [name, data] of [
  ["las 15 en null", without(...KEYS)],
  ["una respuesta sin llaves", {} as PedidoDocumentos],
] as const) {
  test(`con ${name} la hoja dice que no hay acceso, no queda en blanco`, () => {
    const html = render(data);
    expect(html).toContain(NO_ACCESS);
    expect(html).not.toContain("Sin registros");
    expect(sectionTitles(html)).toEqual([]);
  });
}

test("con una sola sección visible, aunque esté vacía, no sale el aviso de acceso", () => {
  const html = render(without(...KEYS.filter((key) => key !== "envios")));
  expect(html).not.toContain(NO_ACCESS);
  expect(blockTitles(html)).toEqual(["Envíos"]);
  expect(html).toContain("Sin registros");
});

test("los subtítulos completos nombran todos sus bloques", () => {
  const html = render(docs());
  expect(SECTIONS.map(({ title }) => sectionSubtitle(html, title))).toEqual([
    "Cotización de origen y órdenes de compra del pedido.",
    "Pre-órdenes, órdenes de trabajo y salidas a maquila.",
    "Surtidos, embarques, despachos, envíos y movimientos de inventario.",
    "Facturas del pedido y cobros aplicados a ellas.",
  ]);
});

const SUBTITLE_CASES: { section: string; hidden: (keyof PedidoDocumentos)[]; subtitle: string }[] = [
  { section: "Ventas y compras", hidden: ["cotizaciones"], subtitle: "Órdenes de compra del pedido." },
  { section: "Ventas y compras", hidden: ["ordenes_compra"], subtitle: "Cotización de origen." },
  // "Órdenes de trabajo" se queda mientras se vea alguna de las cuatro.
  {
    section: "Producción",
    hidden: ["ordenes_produccion", "ordenes_bordado", "ordenes_reflejante"],
    subtitle: "Pre-órdenes, órdenes de trabajo y salidas a maquila.",
  },
  {
    section: "Producción",
    hidden: ["ordenes_produccion", "ordenes_bordado", "ordenes_reflejante", "ordenes_corte_manga"],
    subtitle: "Pre-órdenes y salidas a maquila.",
  },
  {
    section: "Almacén y envíos",
    hidden: ["pickings", "envios"],
    subtitle: "Embarques, despachos y movimientos de inventario.",
  },
  { section: "Facturación y cobranza", hidden: ["cobros"], subtitle: "Facturas del pedido." },
  {
    section: "Facturación y cobranza",
    hidden: ["facturas"],
    subtitle: "Cobros aplicados a las facturas del pedido.",
  },
];

for (const { section, hidden, subtitle } of SUBTITLE_CASES) {
  test(`subtítulo de ${section} sin ${hidden.join(", ")}: solo nombra lo visible`, () => {
    expect(sectionSubtitle(render(without(...hidden)), section)).toBe(subtitle);
  });
}

test("documentosSubtitle sin bloques visibles es null", () => {
  expect(documentosSubtitle([false, false])).toBeNull();
});

test("patchDocumentosDespacho con despachos en null no escribe nada", () => {
  const before = without("despachos");
  expect(patchDocumentosDespacho(before, { id: 54, estado: "CANCELADO" })).toBe(before);
});
