"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { parseUrlListTab, urlListTabQuery } from "@/src/utils/urlListTab";

/**
 * Pestaña de una lista guardada en la URL (`?tab=`; la pestaña por defecto =
 * sin parámetro). Cambiar de pestaña vuelve a la página 1 y quita `resetKeys`
 * en la misma escritura (`history.replaceState`, como `useServerTable`). La
 * página que la monta debe envolverla en `<Suspense>` (`useSearchParams`).
 */
export function useUrlListTab<const T extends string>({
  tabs,
  defaultTab,
  param = "tab",
  resetKeys,
}: {
  tabs: readonly T[];
  defaultTab: T;
  param?: string;
  resetKeys?: readonly string[];
}): [T, (next: T) => void] {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const tab = parseUrlListTab(tabs, searchParams.get(param), defaultTab);

  const setTab = (next: T) => {
    const query = urlListTabQuery(new URLSearchParams(window.location.search), next, {
      param,
      defaultTab,
      resetKeys,
    });
    if (query === null) return;
    const qs = query.toString();
    window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
  };

  return [tab, setTab];
}
