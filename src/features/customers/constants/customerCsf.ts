/**
 * Tope del PDF de la constancia en el navegador. El backend acepta hasta 5 MB,
 * pero corre en Vercel, que corta el cuerpo de una Function en ~4.5 MB antes de
 * que llegue a Django y sin cabeceras CORS (el navegador solo vería un error de
 * red). Mismo criterio que `MAX_SUPPLIER_INVOICE_PDF_BYTES`, declarado aparte:
 * son cargas distintas. Una constancia digital del SAT pesa decenas de KB.
 */
export const MAX_CUSTOMER_CSF_BYTES = 4 * 1024 * 1024;

export const MAX_CUSTOMER_CSF_LABEL = "4 MB";

/** `accept` del selector de archivo. La extensión cubre sistemas que no reportan el MIME. */
export const CUSTOMER_CSF_ACCEPT = "application/pdf,.pdf";

/**
 * Motivo para no enviar el archivo, o `null`. Solo el tamaño: si no es un PDF,
 * el backend lo rechaza con su propio mensaje y ese es el que se muestra.
 */
export const validateCustomerCsfFile = (file: Pick<File, "size">): string | null =>
  file.size > MAX_CUSTOMER_CSF_BYTES
    ? `El archivo excede ${MAX_CUSTOMER_CSF_LABEL}. Usa la constancia digital que descargas del SAT.`
    : null;
