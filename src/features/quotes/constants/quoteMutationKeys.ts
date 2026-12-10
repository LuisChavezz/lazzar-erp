/**
 * `mutationKey` de "Enviar a revisión" (`useSubmitQuoteForReview`).
 *
 * Vive en constantes y no junto al hook porque también lo lee
 * `notificationArrivals`, que se carga en todas las rutas de (Main) con la
 * campana del header: importarlo desde el hook arrastraba la mutación y sus
 * dependencias al shell (EC-1050).
 */
export const submitQuoteForReviewMutationKey = ["submit-quote-for-review"] as const;
