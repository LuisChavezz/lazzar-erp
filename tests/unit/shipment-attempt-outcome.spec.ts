import { expect, test } from "@playwright/test";
import {
  isStaleShipmentAttempt,
  shipmentAttemptOutcome,
  shipmentAttemptToast,
} from "@/src/features/shipping/utils/shipmentAttemptOutcome";

/**
 * EC-1087: tras un envío sin respuesta (el alta no lleva Idempotency-Key), se
 * relee el onboarding del embarque para saber si el envío se registró.
 */

const line = (packing_detalle: number, ya_despachado: boolean) => ({ packing_detalle, ya_despachado });

test("el embarque ya no es candidato (400 packing): no se puede confirmar", () => {
  expect(shipmentAttemptOutcome(null, [10, 11])).toBe("unconfirmed");
  expect(shipmentAttemptToast("unconfirmed", "PACK-000055")).toMatch(
    /^No se pudo confirmar el envío de PACK-000055: .*Revisa el listado de envíos\.$/,
  );
});

test("las líneas enviadas ya están despachadas: se registró", () => {
  expect(shipmentAttemptOutcome([line(10, true), line(11, true), line(12, false)], [10, 11])).toBe("registered");
});

test("solo ya_despachado confirma: una línea que ya no aparece no basta", () => {
  expect(shipmentAttemptOutcome([line(11, false)], [10, 11])).toBe("pending");
});

test("todas las líneas enviadas siguen pendientes: no se registró", () => {
  expect(shipmentAttemptOutcome([line(10, false), line(11, false), line(12, true)], [10, 11])).toBe("pending");
});

test("resultado tardío: se descarta si el formulario se cerró, cambió de embarque o hubo otro intento", () => {
  const attempt = { id: 3, packing: 128 };
  const base = { isMounted: true, attempt, currentAttemptId: 3, selectedPackingId: 128 };
  expect(isStaleShipmentAttempt(base)).toBe(false);
  expect(isStaleShipmentAttempt({ ...base, isMounted: false })).toBe(true);
  expect(isStaleShipmentAttempt({ ...base, selectedPackingId: 200 })).toBe(true);
  expect(isStaleShipmentAttempt({ ...base, currentAttemptId: 4 })).toBe(true);
  expect(isStaleShipmentAttempt({ ...base, currentAttemptId: undefined })).toBe(true);
});
