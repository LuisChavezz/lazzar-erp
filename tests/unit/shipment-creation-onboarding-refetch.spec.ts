import { expect, test } from "@playwright/test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { DEFAULT_PACKING_SELECTOR_KEY } from "@/src/features/shipping/hooks/usePackingSelector";
import { invalidateAfterShipmentCreation } from "@/src/features/shipping/utils/invalidateAfterShipmentCreation";

/**
 * EC-1087: registrar un envío NO relee el onboarding del embarque recién
 * enviado (sin nada por enviar, el backend responde 400 `packing`), pero sí la
 * búsqueda con que abre el selector de "Nuevo envío", aunque no esté montada.
 */

const SCOPED = ["shipping-onboarding", 54] as const;

test("el onboarding montado queda viejo sin releerse; el selector por defecto se relee", async () => {
  const qc = new QueryClient();
  const requests = { selector: 0, scoped: 0 };
  await qc.prefetchQuery({
    queryKey: DEFAULT_PACKING_SELECTOR_KEY,
    queryFn: () => ({ n: (requests.selector += 1) }),
  });
  const observer = new QueryObserver(qc, {
    queryKey: SCOPED,
    queryFn: () => ({ n: (requests.scoped += 1) }),
  });
  const close = observer.subscribe(() => {});
  await expect.poll(() => requests.scoped).toBe(1);

  await invalidateAfterShipmentCreation(qc);

  expect(requests).toEqual({ selector: 2, scoped: 1 });
  expect(qc.getQueryState(SCOPED)?.isInvalidated).toBe(true);
  close();
});
