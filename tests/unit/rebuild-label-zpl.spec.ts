import { expect, test } from "@playwright/test";
import type { EtiquetaRFIDDetalle } from "@/src/features/rfid-labels/interfaces/rfid-label.interface";
import {
  readZplEpc,
  rebuildLabelZpl,
  rebuildSelectedLabels,
} from "@/src/features/rfid-labels/utils/rebuildLabelZpl";
import { ZPL_FIXTURE, type ZplBatch } from "./support/rfidPrintHarness";

/** EC-1156: el ZPL de cada etiqueta del historial, contra el generador real. */

const labelsOf = (batch: ZplBatch): EtiquetaRFIDDetalle[] =>
  batch.etiquetas.map(({ n, epc, serial, barcode_value }) => ({
    id: n * 10, impresion: 1, epc, serial, barcode_value, estado: "IMPRESO", created_at: "", updated_at: "",
  }));

const lote = ZPL_FIXTURE.variante;
const etiquetas = labelsOf(lote);
const [zpl1, , zpl3] = lote.zpl_individual;
const [label1, , label3] = etiquetas;
const linea = (zpl: string, texto: string) => zpl.split("\n").find((item) => item.includes(texto))!;

for (const nombre of ["variante", "producto", "plantillaAntigua"] as const) {
  test(`${nombre}: cada etiqueta sale idéntica desde el ZPL de cualquier otra`, () => {
    const batch = ZPL_FIXTURE[nombre];
    const labels = labelsOf(batch);
    expect(new Set(batch.zpl_individual).size).toBe(batch.zpl_individual.length);
    for (const origen of batch.zpl_individual) {
      batch.zpl_individual.forEach((esperado, index) => {
        expect(rebuildLabelZpl(origen, labels, labels[index])).toEqual({ ok: true, zpl: esperado });
      });
    }
  });
}

test("LAB-000021 (texto sin puntos) se reenvía tal cual, pero no sirve para otra etiqueta", () => {
  const batch = ZPL_FIXTURE.textoSinPuntos;
  const labels = labelsOf(batch);
  expect(rebuildLabelZpl(batch.zpl_individual[0], labels, labels[0])).toEqual({ ok: true, zpl: batch.zpl_individual[0] });
  expect(rebuildLabelZpl(batch.zpl_individual[0], [...labels, label3], label3)).toEqual({
    ok: false, reason: "zpl-no-coincide",
  });
});

test("rechaza sin ZPL y sin etiquetas", () => {
  expect(rebuildLabelZpl(null, etiquetas, label1)).toEqual({ ok: false, reason: "sin-zpl" });
  expect(rebuildLabelZpl("", etiquetas, label1)).toEqual({ ok: false, reason: "sin-zpl" });
  expect(rebuildLabelZpl(zpl1, undefined, label1)).toEqual({ ok: false, reason: "sin-etiquetas" });
  expect(rebuildLabelZpl(zpl1, [], label1)).toEqual({ ok: false, reason: "sin-etiquetas" });
});

test("rechaza un ZPL cuyo EPC no es de la impresión, aunque se pida cualquiera", () => {
  const ajeno = ZPL_FIXTURE.producto.zpl_individual[0];
  for (const label of etiquetas) {
    expect(rebuildLabelZpl(ajeno, etiquetas, label)).toEqual({ ok: false, reason: "epc-de-otra-impresion" });
  }
});

test("rechaza un ZPL sin línea de grabado, o con dos EPC distintos", () => {
  const sinGrabado = zpl1.split("\n").filter((item) => !item.startsWith("^RFW")).join("\n");
  const dosEpc = zpl1.replace(linea(zpl1, "^RFW"), `${linea(zpl1, "^RFW")}\n${linea(zpl3, "^RFW")}`);
  for (const zpl of [sinGrabado, dosEpc, ZPL_FIXTURE.sinRfid.zpl_individual[0]]) {
    expect(readZplEpc(zpl)).toBeNull();
    expect(rebuildLabelZpl(zpl, etiquetas, label3)).toEqual({ ok: false, reason: "zpl-sin-epc" });
  }
});

test("rechaza líneas faltantes, duplicadas o el EPC de origen en otra parte", () => {
  const grabado = linea(zpl1, "^RFW");
  const texto = linea(zpl1, "^FDEPC:");
  const casos = {
    "sin texto visible": zpl1.replace(`${texto}\n`, ""),
    "grabado duplicado": zpl1.replace(grabado, `${grabado}\n${grabado}`),
    "texto duplicado": zpl1.replace(texto, `${texto}\n${texto}`),
    "texto de otra etiqueta": zpl1.replace(texto, linea(zpl3, "^FDEPC:")),
    "otro banco": zpl1.replace("^RFW,H,,,E", "^RFW,H,,,A"),
    "EPC en el código de barras": zpl1.replace("^XZ", `^FO1,1^BCN,90^FD${label1.epc}^FS\n^XZ`),
  };
  for (const [caso, zpl] of Object.entries(casos)) {
    expect(rebuildLabelZpl(zpl, etiquetas, label3), caso).toEqual({ ok: false, reason: "zpl-no-coincide" });
  }
});

test("rechaza un EPC de destino mal formado", () => {
  for (const epc of ["", "ABC", `${label3.epc}00`, label3.epc.toLowerCase(), `${label3.epc.slice(0, 23)}Z`, `${label3.epc}\n`]) {
    const target = { ...label3, epc };
    expect(rebuildLabelZpl(zpl1, [label1, target], target), JSON.stringify(epc)).toEqual({ ok: false, reason: "epc-invalido" });
  }
});

test("una cancelada no puede ser el destino, pero sí el origen", () => {
  const cancelada = { ...label1, estado: "CANCELADO" as const };
  const labels = [cancelada, ...etiquetas.slice(1)];
  expect(rebuildLabelZpl(zpl1, labels, cancelada)).toEqual({ ok: false, reason: "cancelada" });
  expect(rebuildLabelZpl(zpl1, labels, label3)).toEqual({ ok: true, zpl: zpl3 });
});

test("la selección sale en el orden del lote, sin importar el orden en que se eligió", () => {
  const result = rebuildSelectedLabels(zpl1, etiquetas, new Set([50, 10, 30]));
  expect(result.ok && result.labels.map(({ numero, zpl }) => [numero, zpl])).toEqual([
    [1, zpl1], [3, zpl3], [5, lote.zpl_individual[4]],
  ]);
});

test("si una de las elegidas se rechaza no devuelve ninguna y dice cuál", () => {
  const labels = etiquetas.map((label) => (label.id === 40 ? { ...label, epc: "MAL" } : label));
  const result = rebuildSelectedLabels(zpl1, labels, new Set([10, 40, 50]));
  expect(result).toEqual({ ok: false, label: { numero: 4, etiqueta: labels[3] }, reason: "epc-invalido" });
});
