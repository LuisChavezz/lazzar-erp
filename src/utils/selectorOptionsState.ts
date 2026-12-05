/** Estado de carga de una consulta, tal como lo expone `useGuardedQuery`. */
interface QueryLoadState {
  isLoading: boolean;
  isInitialError: boolean;
}

/**
 * Estado de las opciones de un `<select>` armado con la página de ACTIVOS de un
 * selector y, si hay valores guardados, su consulta por `?ids=`. Espera a las
 * dos y falla si la de activos nunca cargó, o si la de `?ids=` falló y algún
 * guardado NO está en la página de activos: ese guardado no se disfraza de
 * `Empleado #N` / `Puesto #N` sin aviso. Si todos los guardados ya vienen en la
 * página de activos (`savedMissingFromActive` falso), el fallo de `?ids=` no
 * importa: el `<select>` los pinta bien.
 */
export const mergeSelectorOptionsState = (
  active: QueryLoadState,
  saved: QueryLoadState,
  hasSaved: boolean,
  savedMissingFromActive: boolean,
): QueryLoadState => ({
  isLoading: active.isLoading || (hasSaved && saved.isLoading),
  isInitialError: active.isInitialError || (savedMissingFromActive && saved.isInitialError),
});
