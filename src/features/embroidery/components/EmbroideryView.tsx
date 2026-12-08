"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { hasProductionPermission } from "@/src/utils/productionPermissions";
import { WorkOrderServerList } from "@/src/features/work-order-avances/components/WorkOrderServerList";
import { EmbroideryOrderDetailDialog } from "./EmbroideryOrderDetailDialog";
import { EmbroideryOrderForm } from "./EmbroideryOrderForm";
import { EMBROIDERY_LIST_SCREEN } from "../constants/embroideryListScreen";
import { embroideryOrderDetailPath } from "@/src/constants/workOrderRoutes";

/**
 * Vista de Órdenes de Bordado en MODO SERVIDOR (EC-1047): KPIs y pestañas del
 * `resumen/` con los criterios de la tabla, y la lista ligera de
 * `GET /produccion/orden-bordado/` con filtros, búsqueda, orden y página en la
 * URL (`WorkOrderServerList`); la página la envuelve en `<Suspense>`. El alta
 * (`EmbroideryOrderForm`) va en el toolbar y "Ver Detalles" NAVEGA a la página
 * de la orden (`/manufacturing/embroidery/[id]`).
 *
 * El diálogo de detalle (`EmbroideryOrderDetailDialog`, que trae su propio
 * detalle por id) sigue montado AQUÍ: su único disparador es el 409 de
 * duplicado al crear una orden, que trae el id de una orden existente
 * (`orden_bordado_existente.id`) que puede no estar en la página a la vista.
 * `EmbroideryView` es el único dueño de `openOrderId`; el alta solo recibe el
 * setter (y `onCloseExistingOrder` para limpiarlo al cerrarse).
 */
export function EmbroideryView() {
  // Ver el listado exige `R-PRODUCCION-OB` (ver `routePermissions`); dar de alta
  // exige además `C-PRODUCCION-OB`. `hasPermission` ya cortocircuita para el rol
  // "admin".
  const { data: session } = useSession();
  const canCreate = hasProductionPermission(session?.user, "OB", "C");
  const [openOrderId, setOpenOrderId] = useState<number | null>(null);
  const router = useRouter();

  return (
    <div className="space-y-6">
      <WorkOrderServerList
        screen={EMBROIDERY_LIST_SCREEN}
        onViewDetails={(id) => router.push(embroideryOrderDetailPath(id))}
        actionButton={
          canCreate ? (
            <EmbroideryOrderForm
              onViewExistingOrder={setOpenOrderId}
              onCloseExistingOrder={() => setOpenOrderId(null)}
            />
          ) : undefined
        }
      />

      {/* Acoplado al alta a propósito: `openOrderId` SOLO lo fija el 409 de
          duplicado de `EmbroideryOrderForm` (la fila navega a la página de
          detalle). Sin `canCreate` el formulario no se monta, así que este
          diálogo nunca podría abrirse — la condición lo deja explícito. */}
      {canCreate && openOrderId !== null && (
        <EmbroideryOrderDetailDialog
          // El diálogo trae TODO su detalle por id, cobertura incluida: desde
          // que `list` y `retrieve` dejaron de compartir serializer, la fila
          // del listado ya no es el detalle (le faltan la parcialidad por
          // línea, las ubicaciones y las órdenes hermanas), y desde que
          // `OrdenBordadoRetrieveSerializer` pasó a heredar de
          // `OrdenBordadoListSerializer` en el backend, el `retrieve` también
          // declara `cobertura_completa`/`cantidad_cubierta`/
          // `cantidad_contratada` — ya no hace falta sacarlos de la fila que
          // abrió el diálogo. Ver `useEmbroideryOrderDetail`.
          orderId={openOrderId}
          open={true}
          onOpenChange={(open) => {
            if (!open) setOpenOrderId(null);
          }}
        />
      )}
    </div>
  );
}
