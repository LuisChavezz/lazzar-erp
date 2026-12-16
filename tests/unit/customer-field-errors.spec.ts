import { expect, test } from "@playwright/test";
import {
  customerFieldErrorMessage,
  type CustomerFieldErrorSources,
} from "@/src/features/customers/hooks/customerErrorMessages";

const MISMATCH = "El régimen 601 solo aplica a personas morales; el RFC es de persona física (13 caracteres).";
const BACKEND = "Régimen fiscal no encontrado";

// Lo que hace el formulario al editar el RFC (`clearRegimenRfcError`): solo el
// error de régimen vs. RFC se borra; los del servidor y de Zod se quedan.
const afterRfcEdit = (sources: CustomerFieldErrorSources): CustomerFieldErrorSources => ({
  ...sources,
  regimenRfc: null,
});

test.describe("customerFieldErrorMessage (EC-1119)", () => {
  test("un error del backend en sat_regimen_fiscal sobrevive a la edición del RFC", () => {
    const sources: CustomerFieldErrorSources = {
      server: { sat_regimen_fiscal: BACKEND },
      client: {},
      regimenRfc: MISMATCH,
    };
    expect(customerFieldErrorMessage(sources, "sat_regimen_fiscal")).toBe(BACKEND);
    expect(customerFieldErrorMessage(afterRfcEdit(sources), "sat_regimen_fiscal")).toBe(BACKEND);
  });

  test("el error de Zod del régimen también se queda", () => {
    const sources: CustomerFieldErrorSources = { server: {}, client: { sat_regimen_fiscal: "Requerido" }, regimenRfc: null };
    expect(customerFieldErrorMessage(afterRfcEdit(sources), "sat_regimen_fiscal")).toBe("Requerido");
  });

  test("el de régimen vs. RFC se ve solo en el régimen y se va al editar el RFC", () => {
    const sources: CustomerFieldErrorSources = { server: {}, client: {}, regimenRfc: MISMATCH };
    expect(customerFieldErrorMessage(sources, "sat_regimen_fiscal")).toBe(MISMATCH);
    expect(customerFieldErrorMessage(sources, "rfc")).toBeUndefined();
    expect(customerFieldErrorMessage(afterRfcEdit(sources), "sat_regimen_fiscal")).toBeUndefined();
  });

  test("el servidor gana sobre el cliente en cualquier campo", () => {
    const sources: CustomerFieldErrorSources = {
      server: { rfc: "RFC duplicado." },
      client: { rfc: "Requerido" },
      regimenRfc: null,
    };
    expect(customerFieldErrorMessage(sources, "rfc")).toBe("RFC duplicado.");
  });
});
