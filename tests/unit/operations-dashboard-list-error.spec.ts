import { expect, test } from "@playwright/test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders, type AxiosResponse } from "axios";
import { SessionProvider } from "next-auth/react";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PendingApprovalQueue } from "@/src/features/operations/components/PendingApprovalQueue";
import { RecentActivityFeed } from "@/src/features/operations/components/RecentActivityFeed";
import { OperationsQuotesStatusBreakdown } from "@/src/features/operations/components/OperationsQuotesStatusBreakdown";
import { operationsQuotesQueryKey } from "@/src/features/operations/hooks/useOperationsQuotes";
import { operationsQuoteKpisQueryKey } from "@/src/features/operations/hooks/useOperationsQuoteKpis";
import { toReactElement } from "./support/pwJsx";

/**
 * EC-1043: si `GET /ventas/mesa-control/` falla en su PRIMERA carga, la cola de
 * autorización y la actividad reciente muestran "No se pudieron cargar las
 * cotizaciones" con "Reintentar", no su estado vacío ("Todo al día", tabla sin
 * filas), que se leería como una bandeja sin pendientes. Con el listado cargado
 * y vacío, el estado vacío sigue igual.
 */

const UNAVAILABLE = "No se pudieron cargar las cotizaciones.";

const session = {
  expires: "2099-01-01T00:00:00.000Z",
  user: { id: "1", role: "user", permissions: ["R-MESACONTROL-COTI"] },
};

const serverError = (): AxiosError => {
  const config = { headers: new AxiosHeaders() };
  const response = { status: 500, statusText: "", headers: {}, config, data: "<html>" } as AxiosResponse;
  return new AxiosError("Request failed", "ERR_BAD_RESPONSE", config, undefined, response);
};

/** Listado que nunca cargó: error sin datos (sin `retryOnMount`, ver `document-timeline-hook.spec.ts`). */
const failedClient = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
  client.getQueryCache().build(client, { queryKey: operationsQuotesQueryKey }).setState({
    status: "error",
    error: serverError(),
    errorUpdatedAt: Date.now(),
    fetchStatus: "idle",
  });
  return client;
};

/** Listado cargado y vacío. */
const emptyClient = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(operationsQuotesQueryKey, []);
  return client;
};

const render = (client: QueryClient, component: ComponentType) =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        SessionProvider,
        { session } as Parameters<typeof SessionProvider>[0],
        toReactElement(createElement(component)),
      ),
    ),
  );

test.describe("cola de autorización", () => {
  test("error inicial: no disponible con Reintentar, nunca \"Todo al día\"", () => {
    const html = render(failedClient(), PendingApprovalQueue);
    expect(html).toContain(UNAVAILABLE);
    expect(html).toContain("Reintentar");
    expect(html).not.toContain("Todo al día");
    expect(html).not.toContain("todo al día");
  });

  test("listado cargado y vacío: \"Todo al día\" como siempre", () => {
    const html = render(emptyClient(), PendingApprovalQueue);
    expect(html).toContain("Todo al día");
    expect(html).toContain("Sin pendientes · todo al día");
    expect(html).not.toContain(UNAVAILABLE);
  });
});

test.describe("actividad reciente", () => {
  test("error inicial: no disponible con Reintentar, sin la tabla", () => {
    const html = render(failedClient(), RecentActivityFeed);
    expect(html).toContain(UNAVAILABLE);
    expect(html).toContain("Reintentar");
    expect(html).not.toContain("<table");
  });

  test("listado cargado y vacío: la tabla vacía como siempre", () => {
    const html = render(emptyClient(), RecentActivityFeed);
    expect(html).toContain("<table");
    expect(html).not.toContain(UNAVAILABLE);
  });
});

test.describe("distribución por estatus (`mesa-control/kpis/`)", () => {
  const BREAKDOWN_UNAVAILABLE = "No se pudo cargar la distribución por estatus.";

  const kpisErrorClient = (status: number) => {
    const config = { headers: new AxiosHeaders() };
    const response = { status, statusText: "", headers: {}, config, data: {} } as AxiosResponse;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
    client.getQueryCache().build(client, { queryKey: operationsQuoteKpisQueryKey }).setState({
      status: "error",
      error: new AxiosError("Request failed", "ERR_BAD_RESPONSE", config, undefined, response),
      errorUpdatedAt: Date.now(),
      fetchStatus: "idle",
    });
    return client;
  };

  test("error inicial: el aviso compartido (`SectionErrorNotice` inline) con Reintentar", () => {
    const html = render(kpisErrorClient(500), OperationsQuotesStatusBreakdown);
    expect(html).toContain('role="alert"');
    expect(html).toContain(BREAKDOWN_UNAVAILABLE);
    expect(html).toContain("Reintentar");
    expect(html).not.toContain("Total cotizaciones");
  });

  test("403: sin permiso y sin Reintentar", () => {
    const html = render(kpisErrorClient(403), OperationsQuotesStatusBreakdown);
    expect(html).toContain("No tienes permiso para ver la distribución por estatus.");
    expect(html).not.toContain("Reintentar");
    expect(html).not.toContain(BREAKDOWN_UNAVAILABLE);
  });

  test("KPIs cargados: las filas y el total, sin aviso", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(operationsQuoteKpisQueryKey, {
      generado_en: "2026-12-07T18:59:46Z",
      total: 1,
      por_estatus: [{ estatus: 2, estatus_label: "EN REVISION", total: 1, por_moneda: [{ moneda: "MXN", total: 1, gran_total: "11.60" }] }],
      por_moneda: [{ moneda: "MXN", total: 1, gran_total: "11.60" }],
    });
    const html = render(client, OperationsQuotesStatusBreakdown);
    expect(html).toContain("Total cotizaciones");
    expect(html).not.toContain(BREAKDOWN_UNAVAILABLE);
    expect(html).not.toContain('role="alert"');
  });
});
