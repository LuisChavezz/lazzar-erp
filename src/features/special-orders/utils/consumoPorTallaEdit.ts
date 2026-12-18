import { AxiosError } from "axios";
import { firstDrfMessage } from "@/src/utils/firstDrfMessage";
import { readDrfLineErrors } from "@/src/utils/drfLineErrors";
import { materialVariantKey } from "@/src/utils/materialVariant";
import type {
  ConsumoPorTalla,
  ConsumoPorTallaMaterial,
  ConsumoPorTallaPatchPayload,
  ConsumoPorTallaTalla,
} from "../interfaces/special-order.interface";
import { SAMPLE_SKU_ONBOARDING_FORBIDDEN_MESSAGE } from "./parseSampleSkuOnboardingError";

/**
 * Edición de la matriz material × talla de una línea con SKU (nucleo-erp#1894).
 *
 * El borrador guarda SOLO lo que el usuario tecleó, por material + color
 * (`consumoMaterialKey`) y `tallas[].id` (texto, como se captura); lo demás se lee de la matriz del
 * servidor. Así, un refetch mientras se edita no borra lo capturado y el
 * cambio siempre se mide contra el valor vigente.
 */
export type ConsumoDraft = Record<string, Record<string, string>>;

/** `cantidad` del BOM: 12 dígitos con 2 decimales (mismo tope que el alta). */
const MAX_CANTIDAD = 9_999_999_999.99;

const parseDecimal = (value: string | undefined): number | null => {
  const trimmed = value?.trim() ?? "";
  if (trimmed === "" || trimmed === ".") return null;
  const parsed = Number(trimmed.startsWith(".") ? `0${trimmed}` : trimmed);
  return Number.isFinite(parsed) ? parsed : null;
};

/**
 * Llave de una fila de la matriz: material + color. Dos colores del mismo
 * `componente` y su fila sin color se editan y reciben errores por separado.
 */
export const consumoMaterialKey = (
  material: Pick<ConsumoPorTallaMaterial, "componente"> & { componente_variante?: number | null },
): string => materialVariantKey(material.componente, material.componente_variante);

const draftOf = (draft: ConsumoDraft, material: ConsumoPorTallaMaterial, tallaId: number) =>
  draft[consumoMaterialKey(material)]?.[String(tallaId)];

/** La talla tiene BOM: el material trae su consumo (aunque sea `"0.00"`). */
export const hasBom = (material: ConsumoPorTallaMaterial, tallaId: number): boolean =>
  String(tallaId) in material.cantidad_por_talla;

/** Texto de la celda: lo tecleado o el valor del servidor. */
export const cellText = (
  draft: ConsumoDraft,
  material: ConsumoPorTallaMaterial,
  tallaId: number,
): string => draftOf(draft, material, tallaId) ?? material.cantidad_por_talla[String(tallaId)] ?? "";

/** Consumo por pieza vigente de la celda; un tecleo vacío vale lo del servidor. */
export const cellValue = (
  draft: ConsumoDraft,
  material: ConsumoPorTallaMaterial,
  tallaId: number,
): number | null => {
  const typed = draftOf(draft, material, tallaId);
  return parseDecimal(typed?.trim() ? typed : material.cantidad_por_talla[String(tallaId)]);
};

/** La celda cambió respecto al servidor (se resalta y se envía). */
export const isChangedCell = (
  draft: ConsumoDraft,
  material: ConsumoPorTallaMaterial,
  talla: Pick<ConsumoPorTallaTalla, "id" | "editable">,
): boolean => {
  if (!talla.editable) return false;
  const typed = parseDecimal(draftOf(draft, material, talla.id));
  return typed !== null && typed !== parseDecimal(material.cantidad_por_talla[String(talla.id)]);
};

/** Mensaje de una celda inválida, o `null`. El saneo de la captura ya impide formato y signo. */
export const cellError = (
  draft: ConsumoDraft,
  material: ConsumoPorTallaMaterial,
  tallaId: number,
): string | null => {
  const value = cellValue(draft, material, tallaId);
  return value !== null && value > MAX_CANTIDAD ? "La cantidad es demasiado grande" : null;
};

/** Cambios pendientes de guardar. */
export const countChanges = (data: ConsumoPorTalla, draft: ConsumoDraft): number =>
  data.materia_prima_detalle.reduce(
    (sum, material) => sum + data.tallas.filter((talla) => isChangedCell(draft, material, talla)).length,
    0,
  );

/**
 * Cuerpo del `PATCH`: por material, solo las tallas editables que cambian,
 * con 2 decimales; los materiales sin cambios no viajan. `null` sin cambios.
 * `componente_variante` elige la fila de ese color; la fila sin color no lo
 * lleva (el backend lo toma como `null`).
 */
export const buildConsumoPatch = (
  data: ConsumoPorTalla,
  draft: ConsumoDraft,
): ConsumoPorTallaPatchPayload | null => {
  const materiales = data.materia_prima_detalle.flatMap((material) => {
    const entries = data.tallas.flatMap((talla) =>
      isChangedCell(draft, material, talla)
        ? [[String(talla.id), (cellValue(draft, material, talla.id) ?? 0).toFixed(2)] as const]
        : [],
    );
    return entries.length > 0
      ? [
          {
            componente: material.componente,
            ...(material.componente_variante === null
              ? {}
              : { componente_variante: material.componente_variante }),
            cantidad_por_talla: Object.fromEntries(entries),
          },
        ]
      : [];
  });
  return materiales.length > 0
    ? { pedido_detalle_id: data.pedido_detalle_id, materia_prima_detalle: materiales }
    : null;
};

/** Redondeo a 4 decimales: la resolución con que el inventario mueve existencias. */
const round4 = (value: number): number => Math.round(value * 10_000) / 10_000;

/**
 * Consumo total del material, SIN desperdicio: Σ piezas × consumo por pieza de
 * cada talla con BOM. `null` si alguna celda no es un número.
 */
export const consumoMaterialTotal = (
  data: ConsumoPorTalla,
  draft: ConsumoDraft,
  material: ConsumoPorTallaMaterial,
): number | null => {
  let total = 0;
  for (const talla of data.tallas) {
    if (!hasBom(material, talla.id)) continue;
    const value = cellValue(draft, material, talla.id);
    if (value === null) return null;
    total = round4(total + Number(talla.cantidad) * value);
  }
  return total;
};

/**
 * Tallas editables que se quedarían sin materiales con lo capturado (todos sus
 * consumos en 0): el backend lo rechaza igual que en el alta.
 */
export const tallasSinMateriales = (
  data: ConsumoPorTalla,
  draft: ConsumoDraft,
): ConsumoPorTallaTalla[] =>
  data.materia_prima_detalle.length === 0
    ? []
    : data.tallas.filter(
        (talla) =>
          talla.editable &&
          data.materia_prima_detalle.some((material) => isChangedCell(draft, material, talla)) &&
          data.materia_prima_detalle.every((material) => (cellValue(draft, material, talla.id) ?? 0) === 0),
      );

export const CONSUMO_POR_TALLA_GENERIC_ERROR = "No se pudo guardar el consumo por talla.";

export interface ParsedConsumoPorTallaError {
  /** Aviso del diálogo: no pertenece a un material. */
  formError?: string;
  /** Todos los mensajes de cada fila, por material + color (`consumoMaterialKey`). */
  rowErrors: Record<string, string[]>;
  toastMessage: string;
}

/** Todos los textos de un error de DRF (string, lista o dict anidado), en orden. */
const allMessages = (value: unknown): string[] => {
  if (typeof value === "string") return value ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(allMessages);
  if (value && typeof value === "object") return Object.values(value).flatMap(allMessages);
  return [];
};

/**
 * Normaliza el error del `PATCH`. Los renglones de `materia_prima_detalle`
 * vienen por su posición EN LO ENVIADO (solo los materiales con cambios), así
 * que `filasEnviadas` (`consumoMaterialKey` de cada renglón) traduce la posición
 * a su fila. Una fila junta todos sus mensajes (`componente` y
 * `cantidad_por_talla`, ya con el nombre de la talla). La lista entera (una talla sin materiales) y lo demás van al aviso.
 */
export function parseConsumoPorTallaError(
  error: unknown,
  filasEnviadas: readonly string[],
): ParsedConsumoPorTallaError {
  const response = error instanceof AxiosError ? error.response : undefined;
  const data: unknown = response?.data;
  const rowErrors: Record<string, string[]> = {};
  const notices: string[] = [];

  const record =
    data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};

  if (response?.status === 403 || "permiso" in record) {
    notices.push(SAMPLE_SKU_ONBOARDING_FORBIDDEN_MESSAGE);
  } else if (Array.isArray(data)) {
    notices.push(...allMessages(data));
  } else {
    for (const [key, value] of Object.entries(record)) {
      if (key === "materia_prima_detalle") {
        const { lines, listMessages } = readDrfLineErrors(value);
        notices.push(...listMessages);
        for (const { index, error: lineError } of lines) {
          const fila = filasEnviadas[index];
          const messages = allMessages(lineError);
          if (fila === undefined) notices.push(...messages);
          else rowErrors[fila] = [...(rowErrors[fila] ?? []), ...messages];
        }
      } else {
        const message = firstDrfMessage(value);
        // `pedido` (cancelado) primero: lo demás de la línea ya no importa.
        if (message) notices[key === "pedido" ? "unshift" : "push"](message);
      }
    }
  }

  const formError =
    notices.length > 0
      ? notices.join(" ")
      : Object.keys(rowErrors).length === 0
        ? CONSUMO_POR_TALLA_GENERIC_ERROR
        : undefined;
  return {
    formError,
    rowErrors,
    toastMessage: notices[0] ?? (formError ? formError : "Revisa los materiales marcados."),
  };
}
