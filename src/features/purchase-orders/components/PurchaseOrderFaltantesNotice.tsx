import { WarningFilledIcon } from "@/src/components/Icons";
import {
  faltanteAutorizarLabels,
  type PurchaseOrderFaltantesSource,
} from "../constants/purchaseOrderFaltantes";

interface PurchaseOrderFaltantesNoticeProps {
  /** La orden del detalle: su estatus y su `faltantes_autorizar`. */
  order: PurchaseOrderFaltantesSource;
  /** Id del aviso: "Confirmar" lo referencia con `aria-describedby`. */
  id: string;
  /** El usuario puede editar la orden (`E-COMPRAS-OC`, estatus editable y sin recepciones). */
  canEdit: boolean;
}

/**
 * Aviso del detalle de la OC con lo que le falta para confirmarse
 * (`faltantes_autorizar`, EC-1137). Solo con faltantes y en Borrador o
 * Pendiente (`pendingAuthorizationItems`): `[]`, `null`, el campo ausente o una
 * orden ya cancelada o autorizada no pintan nada. Mismo recuadro ámbar que
 * los avisos de CxC y CxP.
 */
export function PurchaseOrderFaltantesNotice({
  order,
  id,
  canEdit,
}: PurchaseOrderFaltantesNoticeProps) {
  const labels = faltanteAutorizarLabels(order);
  if (!labels.length) return null;

  return (
    <div
      id={id}
      role="status"
      className="flex items-start gap-3 rounded-xl border border-amber-200 dark:border-amber-800/50 bg-amber-50 dark:bg-amber-900/20 px-4 py-3"
    >
      <WarningFilledIcon className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
      <div className="flex-1 text-sm">
        <p className="font-semibold text-amber-800 dark:text-amber-300">
          Falta información para confirmar la orden
        </p>
        <ul className="mt-1 list-disc pl-5 text-amber-700 dark:text-amber-400">
          {labels.map((label) => (
            <li key={label}>{label.charAt(0).toUpperCase() + label.slice(1)}</li>
          ))}
        </ul>
        {canEdit && (
          <p className="mt-1 text-amber-700 dark:text-amber-400">
            Complétala con &ldquo;Editar&rdquo;; después podrás confirmarla.
          </p>
        )}
      </div>
    </div>
  );
}
