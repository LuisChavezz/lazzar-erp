"use client";

import { CancellationInfo } from "@/src/components/CancellationInfo";
import { MainDialog } from "@/src/components/MainDialog";
import { StatusBadge } from "@/src/components/StatusBadge";
import { DialogHeader } from "@/src/components/DialogHeader";
import {
  EmptyLines,
  InfoTile,
  InfoTileGrid,
  LineItemsTable,
  SectionTitle,
  textOrDash,
} from "@/src/components/DetailDialogPrimitives";
import { ContabilidadIcon } from "@/src/components/Icons";
import { formatMoneyValue, safeParseAmount } from "@/src/utils/formatCurrency";
import { formatShortCalendarDate } from "@/src/utils/formatDate";
import {
  POLIZA_CUADRE_CONFIG,
  POLIZA_ESTATUS_CONFIG,
  POLIZA_TIPO_CONFIG,
} from "../constants/polizaStatus";
import type { Branch } from "@/src/features/branches/interfaces/branch.interface";
import type { Poliza, PolizaDetalle } from "../interfaces/poliza.interface";
import type { CostCenter } from "@/src/features/cost-centers/interfaces/cost-center.interface";
import { getPolizaCuadre, getPolizaLabel, getResponsableLabel } from "../utils/polizaLabels";
import { PolizaOrigenLabel } from "./PolizaOrigenLabel";
import { PolizaPdfButton } from "./PolizaPdfButton";

interface PolizaDetailDialogProps {
  /** Abre con la fila y después es el detalle recién leído (`useDialogRecord`). */
  poliza: Poliza;
  /**
   * Catálogos ya cargados por el listado, para poner NOMBRE a los ids que el
   * backend no resuelve: el centro de costo y la sucursal (las cuentas sí traen
   * su código y su nombre). Llegan por props —no por hooks propios— para no
   * duplicar las consultas que la vista ya hizo.
   *
   * Mientras un catálogo no ha llegado (o si el id no está en él) se muestra el
   * id en crudo: es un estado momentáneo y el número sigue identificando la fila.
   */
  centrosCosto: CostCenter[];
  branches: Branch[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Importe SIN símbolo de moneda: `Poliza` no declara ninguna y no hay de dónde
 * derivarla (ver el encabezado de `poliza.interface.ts`).
 */
const importe = (value: string): string => formatMoneyValue(value, null);

/**
 * Cuenta de un movimiento, con el código y el nombre que trae la línea (EC-904):
 * el catálogo solo tiene las cuentas activas que aceptan movimientos, y una
 * póliza puede apuntar a otra. «—» si la línea perdió su cuenta.
 */
function CuentaContable({ linea }: { linea: PolizaDetalle }) {
  const { cuenta_contable, cuenta_contable_codigo, cuenta_contable_nombre } = linea;
  if (cuenta_contable === null) return <span className="font-mono text-xs">—</span>;
  if (!cuenta_contable_codigo && !cuenta_contable_nombre) {
    return <span className="font-mono text-xs">{`Cuenta #${cuenta_contable}`}</span>;
  }
  return (
    <>
      <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
        {cuenta_contable_codigo}
      </span>
      <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
      {cuenta_contable_nombre}
    </>
  );
}

export function PolizaDetailDialog({
  poliza,
  centrosCosto,
  branches,
  open,
  onOpenChange,
}: PolizaDetailDialogProps) {
  const centroDe = (id: number | null) =>
    id === null ? undefined : centrosCosto.find((c) => c.id === id);

  const nombreCentro = (id: number | null): string => {
    if (id === null) return "—";
    const centro = centroDe(id);
    return centro ? `${centro.codigo} - ${centro.nombre}` : `#${id}`;
  };

  // `branches` es `mis-sucursales`: una póliza de otra sucursal de la empresa
  // (las automáticas usan la del documento) puede no estar ahí. Se cae a
  // `Sucursal #N`.
  const nombreSucursal = (): string => {
    const branch = branches.find((b) => b.id === poliza.sucursal);
    return branch ? `${branch.codigo} - ${branch.nombre}` : `Sucursal #${poliza.sucursal}`;
  };

  // Los movimientos se ordenan por `orden` sobre una COPIA: `sort` muta en sitio
  // y el arreglo viene de la caché de TanStack Query, que es de solo lectura. El
  // orden no es cosmético en contabilidad (el cargo antecede a su abono) y es lo
  // que `AccountsReceivablePolizasSection` ya usa. `orden` es nullable: los nulos
  // se mandan al final en vez de colapsar en 0 y adelantarse a todo.
  const movimientos = [...poliza.poliza_detalles].sort(
    (a, b) => (a.orden ?? Number.MAX_SAFE_INTEGER) - (b.orden ?? Number.MAX_SAFE_INTEGER),
  );

  return (
    <MainDialog
      open={open}
      onOpenChange={onOpenChange}
      maxWidth="960px"
      showCloseButton={true}
      title={
        <DialogHeader
          title="Detalle de la Póliza"
          subtitle={getPolizaLabel(poliza)}
          statusColor="indigo"
          icon={ContabilidadIcon}
        />
      }
      headerAction={<PolizaPdfButton poliza={poliza} />}
    >
      <div className="space-y-5">
        {poliza.estatus === "Cancelada" && (
          <CancellationInfo
            title="Póliza cancelada"
            motivo={poliza.motivo_cancelacion}
            fecha={poliza.fecha_cancelacion}
            canceladoPor={poliza.cancelado_por_nombre}
          />
        )}
        <InfoTileGrid>
          <InfoTile label="Estatus">
            <StatusBadge status={poliza.estatus} config={POLIZA_ESTATUS_CONFIG} />
          </InfoTile>
          <InfoTile label="Tipo">
            <StatusBadge status={poliza.tipo} config={POLIZA_TIPO_CONFIG} />
          </InfoTile>
          <InfoTile label="Fecha contable">
            {/* El alta no la envía: la pone el backend. Nullable en el modelo. */}
            {formatShortCalendarDate(poliza.fecha)}
          </InfoTile>
          <InfoTile label="Origen">
            <PolizaOrigenLabel poliza={poliza} withType />
          </InfoTile>
          <InfoTile label="Responsable">{getResponsableLabel(poliza) || "—"}</InfoTile>
          <InfoTile label="Sucursal">{nombreSucursal()}</InfoTile>
          <InfoTile label="Centro de costo">{nombreCentro(poliza.centro_costo)}</InfoTile>
          <InfoTile label="Consecutivo">
            {/* Solo lo asigna el backend cuando ÉL genera la póliza; una póliza
                capturada a mano lo deja nulo. */}
            {poliza.folio_consecutivo !== null ? (
              <span className="tabular-nums">{poliza.folio_consecutivo}</span>
            ) : (
              "—"
            )}
          </InfoTile>
          <InfoTile label="Total cargos">
            <span className="tabular-nums">{importe(poliza.total_cargos)}</span>
          </InfoTile>
          <InfoTile label="Total abonos">
            <span className="tabular-nums">{importe(poliza.total_abonos)}</span>
          </InfoTile>
          <InfoTile label="Cuadre">
            <StatusBadge status={getPolizaCuadre(poliza)} config={POLIZA_CUADRE_CONFIG} />
          </InfoTile>
        </InfoTileGrid>

        {/* El concepto va aparte: es texto libre largo y un mosaico lo truncaría. */}
        <div>
          <SectionTitle>Concepto</SectionTitle>
          <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-line">
            {textOrDash(poliza.concepto)}
          </p>
        </div>

        {/* Qué significa el estatus, que es lo que el usuario necesita saber al
            abrir el documento. */}
        <p className="text-xs text-slate-500 dark:text-slate-400 px-1">
          {poliza.estatus === "Contabilizada"
            ? "Esta póliza está contabilizada: su asiento forma parte de la contabilidad y ya no puede eliminarse. Cancelarla genera una contrapóliza que la revierte."
            : poliza.estatus === "Borrador"
              ? "Este borrador todavía no forma parte de la contabilidad. Para contabilizarlo, los cargos deben igualar a los abonos."
              : "Esta póliza está cancelada. Si estaba contabilizada, su cancelación generó una contrapóliza que revierte el asiento."}
        </p>

        {/* Los importes no llevan símbolo: la póliza no declara moneda ni tiene
            desde dónde derivarla. Se dice, en vez de dejar números pelones sin
            explicación. */}
        <p className="text-xs text-slate-400 dark:text-slate-500 px-1">
          Importes sin símbolo: el documento de póliza no registra moneda.
        </p>

        {/* ── Movimientos ─────────────────────────────────────────────── */}
        <div>
          <SectionTitle>Movimientos</SectionTitle>
          {movimientos.length === 0 ? (
            <EmptyLines>Esta póliza no tiene movimientos registrados.</EmptyLines>
          ) : (
            <LineItemsTable
              head={
                <>
                  <th className="px-3 py-2 font-medium">Cuenta contable</th>
                  <th className="px-3 py-2 font-medium">Centro de costo</th>
                  <th className="px-3 py-2 font-medium text-right">Cargo</th>
                  <th className="px-3 py-2 font-medium text-right">Abono</th>
                  <th className="px-3 py-2 font-medium">
                    Referencia / Observaciones
                  </th>
                </>
              }
            >
              {movimientos.map((mov) => {
                // `safeParseAmount` (la misma coerción del formateo) y NO
                // `Number()` crudo: un importe no numérico debe leerse como cero
                // en el ESTILO igual que en el TEXTO — con `Number()` daría `NaN`,
                // la celda no se atenuaría y el texto seguiría mostrando "0.00".
                const sinCargo = safeParseAmount(mov.cargo) === 0;
                const sinAbono = safeParseAmount(mov.abono) === 0;
                const observaciones = textOrDash(mov.observaciones);

                return (
                  <tr
                    key={mov.id}
                    className="hover:bg-slate-50 dark:hover:bg-white/5 transition-colors align-top"
                  >
                    <td className="px-3 py-2 text-slate-700 dark:text-slate-200">
                      <CuentaContable linea={mov} />
                    </td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                      {nombreCentro(mov.centro_costo)}
                    </td>
                    <td
                      className={`px-3 py-2 text-right tabular-nums ${
                        sinCargo
                          ? "text-slate-300 dark:text-slate-600"
                          : "font-semibold text-slate-800 dark:text-white"
                      }`}
                    >
                      {importe(mov.cargo)}
                    </td>
                    <td
                      className={`px-3 py-2 text-right tabular-nums ${
                        sinAbono
                          ? "text-slate-300 dark:text-slate-600"
                          : "font-semibold text-slate-800 dark:text-white"
                      }`}
                    >
                      {importe(mov.abono)}
                    </td>
                    {/* Referencia y observaciones se colapsan en una columna: son
                        los dos textos largos del renglón y por separado desbordan
                        el diálogo. El texto íntegro queda en `title`. */}
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                      <div className="max-w-56">
                        <p
                          className="font-mono text-xs truncate"
                          title={mov.referencia || undefined}
                        >
                          {textOrDash(mov.referencia)}
                        </p>
                        {observaciones !== "—" && (
                          <p
                            className="text-xs text-slate-400 dark:text-slate-500 truncate mt-0.5"
                            title={mov.observaciones ?? undefined}
                          >
                            {observaciones}
                          </p>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </LineItemsTable>
          )}
        </div>
      </div>
    </MainDialog>
  );
}
