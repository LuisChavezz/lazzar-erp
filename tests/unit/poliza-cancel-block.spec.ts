import { expect, test, type Page } from "@playwright/test";
import { QueryClient } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { polizaCancelDialogContent } from "@/src/features/polizas/utils/polizaCancelAction";
import {
  CONTRAPOLIZA_CANCEL_BLOCK_REASON,
  getPolizaCancelBlockReason,
  getPolizaEstatusNote,
} from "@/src/features/polizas/utils/polizaCancelBlock";
import { polizaRow } from "./support/polizaFixture";
import { chooseAction, dialogs, menu, open } from "./support/polizaListHarness";

/**
 * EC-1162: la póliza que generó un documento se cancela con él (nucleo-erp#1942
 * responde 400 en `estatus`), así que «Cancelar póliza» sale deshabilitada.
 */

const MANUAL = { origen_tipo: null, origen_id: null, origen_folio: null };
const DOCUMENT_REASON =
  "La generó un documento (Factura F-00012): para cancelarla, cancela ese documento.";
const REVERSES = "Cancelarla genera una contrapóliza";

test.describe("regla", () => {
  test("sin origen se puede cancelar, también la contrapóliza de una manual", () => {
    expect(getPolizaCancelBlockReason(polizaRow(MANUAL))).toBeNull();
    expect(getPolizaCancelBlockReason(polizaRow({ ...MANUAL, origen_tipo: "" }))).toBeNull();
    expect(getPolizaCancelBlockReason(polizaRow({ ...MANUAL, poliza_reversa_de: 5 }))).toBeNull();
  });

  test("con origen, el motivo nombra el documento aunque no tenga folio", () => {
    expect(getPolizaCancelBlockReason(polizaRow())).toBe(DOCUMENT_REASON);
    expect(getPolizaCancelBlockReason(polizaRow({ origen_tipo: "Pago", origen_folio: null }))).toBe(
      "La generó un documento (Pago sin referencia): para cancelarla, cancela ese documento.",
    );
  });

  test("la contrapóliza de un documento lleva su propio motivo", () => {
    expect(getPolizaCancelBlockReason(polizaRow({ poliza_reversa_de: 5 }))).toBe(
      CONTRAPOLIZA_CANCEL_BLOCK_REASON,
    );
  });

  test("la nota del detalle solo promete la contrapóliza si se puede cancelar", () => {
    expect(getPolizaEstatusNote(polizaRow(MANUAL))).toContain(REVERSES);
    for (const poliza of [polizaRow(), polizaRow({ poliza_reversa_de: 5 })]) {
      expect(getPolizaEstatusNote(poliza)).not.toContain(REVERSES);
      expect(getPolizaEstatusNote(poliza)).toContain(getPolizaCancelBlockReason(poliza));
    }
  });
});

test("si el 400 llega de todos modos, se muestra el texto del backend tal cual", () => {
  const message = "Esta póliza la generó la factura F-00012: se cancela cancelando ese documento, que genera su contrapóliza.";
  const config = { headers: new AxiosHeaders() };
  const error = new AxiosError("400", "ERR_BAD_REQUEST", config, undefined, {
    status: 400, statusText: "", headers: {}, config, data: { estatus: message },
  });
  const { action } = polizaCancelDialogContent(new QueryClient(), polizaRow(), "POL-000001");
  expect(action.classifyError(error).message).toBe(message);
});

test.describe("en el listado y el detalle", () => {
  const extra = [
    { id: 11, folio: "POL-DOC", estatus: "Contabilizada", origen_tipo: "Factura", origen_id: 75, origen_folio: "F-00012" },
    {
      id: 12, folio: "POL-REV", estatus: "Contabilizada", origen_tipo: "Factura", origen_id: 75,
      origen_folio: "F-00012", poliza_reversa_de: 11,
    },
  ];
  const cancelItem = (page: Page) => page.getByRole("menuitem", { name: "Cancelar póliza" });

  for (const [folio, reason] of [["POL-DOC", DOCUMENT_REASON], ["POL-REV", CONTRAPOLIZA_CANCEL_BLOCK_REASON]]) {
    test(`${folio}: deshabilitada con su motivo, y el detalle no promete otra contrapóliza`, async ({ page }) => {
      await open(page, { extra });
      await menu(page, folio).click();
      await expect(cancelItem(page)).toHaveAttribute("aria-disabled", "true");
      await expect(cancelItem(page)).toContainText(reason);
      await page.keyboard.press("Escape");
      await chooseAction(page, folio, "Ver detalle");
      await expect(dialogs(page)).toContainText(reason);
      await expect(dialogs(page)).not.toContainText(REVERSES);
    });
  }

  test("una manual contabilizada la sigue ofreciendo", async ({ page }) => {
    await open(page);
    await menu(page, "POL-000002").click();
    await expect(cancelItem(page)).not.toHaveAttribute("aria-disabled", "true");
    await cancelItem(page).click();
    await expect(dialogs(page)).toContainText("se generará una contrapóliza");
  });
});
