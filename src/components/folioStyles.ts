/**
 * Color, hover y subrayado de TODO texto accionable (EC-1071): el folio o el
 * nombre que abre un detalle (ruta), un diálogo o el menú de acciones de la
 * fila. Siempre en azul, no solo al pasar el cursor; al pasar el cursor (o con
 * el foco del teclado) se oscurece y se subraya.
 *
 * Solo color e interacción: la tipografía (mono, tamaño, peso, truncado) la
 * pone cada contexto. El proyecto no tiene tailwind-merge, así que quien use
 * esta clase no debe sumarle otro `text-<color>` ni `hover:text-*`: competirían.
 *
 * El azul queda reservado para esto: los badges de estatus no usan sky/blue.
 * Sin acceso al destino el texto se pinta plano, sin esta clase
 * (`FolioLink`, `PedidoFolioLink`).
 */
export const ACTIONABLE_TEXT_CLASS =
  "text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 hover:underline focus-visible:underline cursor-pointer transition-colors";
