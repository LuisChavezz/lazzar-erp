import { expect, test } from "@playwright/test";
import type { CobroPosibleDuplicado } from "@/src/features/collections/interfaces/collection.interface";
import { cobroDuplicatesNotice } from "@/src/features/collections/utils/cobroDuplicates";

/** EC-1162: aviso del alta de un cobro que se parece a otros (`posibles_duplicados`). */

const duplicate = (id: number, folio: string | null): CobroPosibleDuplicado => ({
  id,
  folio,
  fecha_cobro: "2026-12-22",
  estatus: folio ? "Aplicado" : "Borrador",
});

const MATCH = "Coinciden la cuenta, la referencia y el importe.";

test("sin parecidos (o con un backend que no los manda) no hay aviso", () => {
  expect(cobroDuplicatesNotice([])).toBeNull();
  expect(cobroDuplicatesNotice(undefined)).toBeNull();
});

test("uno: su folio o, en un borrador, #id", () => {
  expect(cobroDuplicatesNotice([duplicate(12, "COB-00123")])).toBe(
    `Este cobro se parece al COB-00123. ${MATCH}`,
  );
  expect(cobroDuplicatesNotice([duplicate(12, null)])).toBe(`Este cobro se parece al #12. ${MATCH}`);
});

test("varios: un solo aviso que los enumera", () => {
  expect(
    cobroDuplicatesNotice([duplicate(1, "COB-00001"), duplicate(12, null), duplicate(3, "COB-00003")]),
  ).toBe(`Este cobro se parece a otros: COB-00001, #12 y COB-00003. ${MATCH}`);
});
