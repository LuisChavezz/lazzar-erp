/**
 * Copia de los valores de un formulario con los textos sin espacios sobrantes;
 * lo demás (números, booleanos, `null`) queda igual. Para comparar con
 * `changedValues` lo guardado contra lo capturado cuando el esquema ya recorta lo
 * segundo: unos espacios guardados no cuentan como un cambio del usuario (EC-1174).
 */
export const trimTextValues = <T extends object>(values: T): T => {
  const trimmed = { ...values };
  for (const key of Object.keys(trimmed) as (keyof T)[]) {
    const value = trimmed[key];
    if (typeof value === "string") trimmed[key] = value.trim() as T[keyof T];
  }
  return trimmed;
};
