/**
 * ¿El foco sale del campo hacia un botón que NO envía el formulario (el
 * «Cerrar» o la X del diálogo, «Limpiar»)? (EC-1011)
 *
 * Validar en ese blur pinta «requerido» bajo el campo justo entre el
 * `mousedown` y el `mouseup`: el botón se desplaza, el clic cae fuera y el
 * diálogo no se cierra al primer intento. En ese caso el formulario omite la
 * validación del blur; la del envío no cambia. Un blur hacia otro campo, hacia
 * fuera de la página (`relatedTarget` nulo) o hacia el botón de enviar valida
 * como siempre.
 */
export const isBlurTowardDismiss = (event: { relatedTarget: EventTarget | null }): boolean => {
  const target = event.relatedTarget as { tagName?: unknown; type?: unknown } | null;
  return (
    typeof target?.tagName === "string" &&
    target.tagName.toUpperCase() === "BUTTON" &&
    target.type !== "submit"
  );
};
