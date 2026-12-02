// Días respecto al vencimiento de un documento (CxC, CxP). Operan sobre
// fechas-calendario "YYYY-MM-DD" y NO consultan la hora por su cuenta: reciben
// `today`, el día del backend en `America/Mexico_City` (`useBackendToday`), el
// mismo con el que el backend resuelve `?vencidas=` (`timezone.localdate()`).

const DIA_MS = 86_400_000;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Días con signo desde `today` hasta el vencimiento: `> 0` faltan por vencer,
 * `= 0` vence hoy, `< 0` ya venció. Las dos son fechas-calendario `YYYY-MM-DD`
 * que `Date.parse` lee como medianoche UTC, así que la resta es un entero exacto
 * sin importar la zona del navegador. `null` ante una fecha ausente o inválida.
 */
export const daysUntilDue = (fechaVencimiento: string | null, today: string): number | null => {
  if (fechaVencimiento === null || !ISO_DATE_RE.test(fechaVencimiento)) return null;
  const venc = Date.parse(fechaVencimiento);
  const hoy = Date.parse(today);
  if (Number.isNaN(venc) || Number.isNaN(hoy)) return null;
  return Math.round((venc - hoy) / DIA_MS);
};

/** Días de atraso (`hoy − vencimiento`), acotado a 0 cuando aún no vence o no hay fecha. */
export const diasVencido = (fechaVencimiento: string | null, today: string): number =>
  Math.max(0, -(daysUntilDue(fechaVencimiento, today) ?? 0));
