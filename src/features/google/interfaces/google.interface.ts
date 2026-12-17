
export interface GoogleConnectResponse {
  ok: boolean;
  provider: string;
  auth_url: string;
  redirect_uri: string;
  scope: string;
}

export interface GoogleStatusResponse {
  ok: boolean;
  connected: boolean;
  provider: string;
  account_email?: string;
  token_expires_at?: number;
  has_refresh_token?: boolean;
  scope?: string;
}

export interface GoogleSendEmailResponse {
  ok: boolean;
  message: {
    id: string;
    threadId: string;
  };
}

export interface GoogleEmailAttachment {
  filename: string;
  mimeType: string;
  /**
   * Contenido base64, actualmente enviado CON el prefijo `data:<mime>;base64,`
   * (ver `blobToBase64`). No confirmado contra el backend si acepta el prefijo
   * o requiere base64 puro — pendiente de verificar con el equipo de backend
   * antes de asumir cualquiera de los dos formatos.
   */
  content: string;
}

/** Documentos del ERP que `POST /ai/google/gmail/send/` sabe validar (nucleo-erp#1915). */
export type GoogleEmailDocumentoTipo = "factura" | "cotizacion" | "orden_compra";

/**
 * Documento que manda el correo: los dos campos o ninguno. Con ellos el backend
 * exige el permiso de su módulo (403) y que el documento esté en el alcance del
 * usuario (404) antes de enviar; `documento_id` es la pk del documento. Sin
 * ellos (la redacción libre) solo exige sesión.
 */
export type GoogleEmailDocumento =
  | { documento_tipo: GoogleEmailDocumentoTipo; documento_id: number }
  | { documento_tipo?: never; documento_id?: never };

export type GoogleEmailPayload = {
  to: string;
  subject: string;
  body: string;
  html?: string;
  attachments?: GoogleEmailAttachment[];
} & GoogleEmailDocumento;

/**
 * Un mensaje del listado de Gmail tal como puede llegar del backend. Cuando
 * falla la lectura de los metadatos de un mensaje, `/ai/google/gmail/messages/`
 * lo devuelve solo con su id (`items.append({"id": msg_id})`), sin asunto,
 * remitente ni fecha. Lo completa `normalizeGmailMessages`.
 */
export type RawGoogleEmailMessage = Pick<GoogleEmailMessage, "id"> &
  Partial<Record<Exclude<keyof GoogleEmailMessage, "id">, string | null>>;

/** Respuesta CRUDA del listado (ver `RawGoogleEmailMessage`). */
export interface GoogleEmailMessagesApiResponse
  extends Omit<GoogleEmailMessagesResponse, "messages"> {
  messages: Array<RawGoogleEmailMessage> | null;
}

/** El listado ya normalizado: cada mensaje con todos sus campos. */
export interface GoogleEmailMessagesResponse {
  ok: boolean;
  messages: Array<GoogleEmailMessage>;
  nextPageToken?: string;
  resultSizeEstimate: number;
}

export interface GoogleEmailMessage {
  id: string;
  threadId: string;
  snippet: string;
  subject: string;
  from: string;
  from_full: string;
  to: string;
  date: string;
}

export interface GoogleEmailMessageDetailResponse {
  ok: boolean;
  email: GoogleEmailMessageDetail;
}

export interface GoogleEmailMessageDetail extends GoogleEmailMessage {
  labelIds: string[];
  body_text: string;
  body_html: string;
}

export interface GoogleEventsResponse {
  ok: boolean;
  events: GoogleCalendarEvent[];
  nextPageToken?: string;
}

export interface GoogleCalendarEvent {
  id: string;
  summary: string;
  description: string;
  htmlLink: string;
  start: string; // ISO string
  /** Ver `GOOGLE_EVENT_STATUSES`; `null` si Google no lo envía. */
  status: string | null;
  creator: string;
  end: string;   // ISO string
  updated: string; // ISO string
  location: string;
}

export interface GoogleCalendarEventCreate {
  summary: string;
  start_date: string;
  description?: string;
  start_time?: string;
  end_time?: string;
  end_date?: string;
}