"use client";

import { Fragment } from "react";
import { FolioLink } from "@/src/components/FolioLink";
import { productionOrderDetailPath } from "@/src/constants/workOrderRoutes";
import type { BomOpenOps } from "../utils/openOps";

const CONSEQUENCE = "mostrará el color nuevo junto a lo que ya se consumió con el anterior.";

/** Separador de una lista en prosa: "a, b y c". */
const separator = (index: number, total: number) =>
  index === 0 ? "" : index === total - 1 ? " y " : ", ";

/**
 * Aviso antes de cambiar un color en una BOM con OP abiertas. Cada folio enlaza a
 * su OP solo si el usuario puede abrirla (`FolioLink`), en otra pestaña para no
 * perder lo que está editando. Las OP de otras sucursales solo se cuentan.
 */
export function OpenOpsNotice({ openOps }: { openOps: BomOpenOps }) {
  if (!openOps) {
    return <>No se pudo revisar si este BOM tiene OP abiertas. Si las tiene, su detalle {CONSEQUENCE}</>;
  }
  const { visible, otherBranches } = openOps;
  const others =
    otherBranches === 0
      ? null
      : otherBranches === 1
        ? "1 OP en otra sucursal"
        : `${otherBranches} OP en otras sucursales`;
  const total = visible.length + (others ? 1 : 0);
  const isPlural = visible.length > 1 || (visible.length === 0 && otherBranches > 1);

  return (
    <>
      Este BOM tiene {isPlural ? "abiertas" : "abierta"}{" "}
      {visible.length > 0 && (visible.length > 1 ? "las OP " : "la OP ")}
      {visible.map((op, index) => (
        <Fragment key={op.op_id}>
          {separator(index, total)}
          <FolioLink
            href={productionOrderDetailPath(op.op_id)}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold"
            title="Ver detalle"
          >
            {op.folio_op}
          </FolioLink>
        </Fragment>
      ))}
      {others && (
        <>
          {separator(visible.length, total)}
          {others}
        </>
      )}
      . Su detalle {CONSEQUENCE}
    </>
  );
}
