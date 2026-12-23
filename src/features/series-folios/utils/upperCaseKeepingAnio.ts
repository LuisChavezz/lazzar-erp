/**
 * Mayúsculas para prefijo y sufijo, salvo el marcador `{anio}`: el backend lo
 * cambia por el año en curso solo si está escrito así, en minúsculas (EC-1170).
 */
export const upperCaseKeepingAnio = (value: string): string =>
  value.toUpperCase().replaceAll("{ANIO}", "{anio}");
