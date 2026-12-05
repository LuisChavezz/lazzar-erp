/** Estado de carga de una consulta, tal como lo expone `useGuardedQuery`. */
interface QueryLoadState {
  isLoading: boolean;
  isInitialError: boolean;
}

/**
 * Estado de las opciones de un `<select>` armado con la página de ACTIVOS de un
 * selector y, si hay valores guardados, su consulta por `?ids=`. Espera a las
 * dos y falla si cualquiera de las dos nunca cargó: un guardado que no se pudo
 * resolver no se disfraza de `Empleado #N` / `Puesto #N` sin aviso.
 */
export const mergeSelectorOptionsState = (
  active: QueryLoadState,
  saved: QueryLoadState,
  hasSaved: boolean,
): QueryLoadState => ({
  isLoading: active.isLoading || (hasSaved && saved.isLoading),
  isInitialError: active.isInitialError || (hasSaved && saved.isInitialError),
});
