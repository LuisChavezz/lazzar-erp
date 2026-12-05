import type { EstadoAusencia, TipoAusencia } from "../constants/absenceChoices";

/**
 * Permiso, incapacidad o falta injustificada de un empleado.
 *
 * Listado, detalle y respuestas de acción comparten la MISMA forma
 * (`fields = '__all__'`), arreglo plano sin paginación ordenado por
 * `-fecha_solicitud`. Los FK llegan como ID crudo, acompañados de sus nombres
 * de solo lectura (EC-1036): el front no cruza catálogos para pintarlos.
 *
 * Sin `empresa` ni `activo`: el tenant sale de `empleado` y el DELETE borra
 * físicamente en cualquier estado.
 */
export interface Absence {
  id: number;
  /** FK REQUERIDO a `hr.Empleado`. */
  empleado: number;
  /** SOLO LECTURA (EC-1036): `Empleado.nombre_completo`. */
  empleado_nombre: string;
  /** SOLO LECTURA (EC-1036): ¿el empleado sigue activo? */
  empleado_activo: boolean;
  tipo: TipoAusencia;
  /** DateField `"YYYY-MM-DD"`. */
  fecha_inicio: string;
  /** DateField `"YYYY-MM-DD"`, nunca anterior a `fecha_inicio`. */
  fecha_fin: string;
  con_goce_sueldo: boolean;
  /** `blank=True` SIN `null=True`: vacío es `""`, nunca `null`. */
  motivo: string;
  estado: EstadoAusencia;

  // ── Trazabilidad: SOLO LECTURA, las fija el servidor ─────────────────────
  solicitado_por: number | null;
  fecha_solicitud: string;
  autorizado_por: number | null;
  fecha_aprobacion: string | null;
  rechazado_por: number | null;
  fecha_rechazo: string | null;
  /**
   * Nombres de los tres usuarios (EC-1036): nombre completo o, si no tiene,
   * su correo; `null` cuando el FK es `null`.
   */
  solicitado_por_nombre: string | null;
  autorizado_por_nombre: string | null;
  rechazado_por_nombre: string | null;
  /** Solo lo escribe `rechazar/`. Puede llegar como `""` en vez de `null`. */
  motivo_rechazo: string | null;
}

/**
 * Cuerpo real del alta y de la edición (PATCH). Campo por campo: NUNCA lleva
 * `estado`, `motivo_rechazo` ni la trazabilidad. En la edición las dos fechas
 * viajan juntas: el backend solo compara las que recibe.
 */
export interface AbsenceWrite {
  empleado: number;
  tipo: TipoAusencia;
  fecha_inicio: string;
  fecha_fin: string;
  con_goce_sueldo: boolean;
  /** `""` cuando no se captura: el campo no admite `null`. */
  motivo: string;
}

export interface AbsenceUpdateVariables extends AbsenceWrite {
  id: number;
}

/** Cuerpo de `POST /hr/permisos-ausencias/{id}/rechazar/`. */
export interface AbsenceRejectBody {
  motivo_rechazo: string;
}

export interface AbsenceRejectVariables extends AbsenceRejectBody {
  id: number;
}
