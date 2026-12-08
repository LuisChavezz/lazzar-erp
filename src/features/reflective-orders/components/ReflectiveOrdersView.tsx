"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { hasProductionPermission } from "@/src/utils/productionPermissions";
import { WorkOrderServerList } from "@/src/features/work-order-avances/components/WorkOrderServerList";
import { ReflectiveOrderDetailDialog } from "./ReflectiveOrderDetailDialog";
import { ReflectiveOrderForm } from "./ReflectiveOrderForm";
import { REFLECTIVE_LIST_SCREEN } from "../constants/reflectiveListScreen";
import { reflectiveOrderDetailPath } from "@/src/constants/workOrderRoutes";

/**
 * Vista de Órdenes de Reflejante en MODO SERVIDOR (EC-1047): KPIs y pestañas
 * del `resumen/` con los criterios de la tabla, y la lista ligera con filtros,
 * búsqueda, orden y página en la URL (`WorkOrderServerList`); la página la
 * envuelve en `<Suspense>`. "Ver Detalles" navega a la página de la orden; el
 * diálogo de abajo solo lo abre el 409 de duplicado del alta.
 */
export function ReflectiveOrdersView() {
  const { data: session } = useSession();
  const canCreate = hasProductionPermission(session?.user, "OR", "C");
  const [openOrderId, setOpenOrderId] = useState<number | null>(null);
  const router = useRouter();

  return (
    <div className="space-y-6">
      <WorkOrderServerList
        screen={REFLECTIVE_LIST_SCREEN}
        onViewDetails={(id) => router.push(reflectiveOrderDetailPath(id))}
        actionButton={
          canCreate ? (
            <ReflectiveOrderForm
              onViewExistingOrder={setOpenOrderId}
              onCloseExistingOrder={() => setOpenOrderId(null)}
            />
          ) : undefined
        }
      />

      {/* `openOrderId` SOLO lo fija el 409 de duplicado del alta (la fila
          navega a la página de detalle). Sin `canCreate` el formulario no se
          monta, así que este diálogo nunca podría abrirse. */}
      {canCreate && openOrderId !== null && (
        <ReflectiveOrderDetailDialog
          // Trae su propio detalle por id: la orden del 409 puede no estar en
          // la página a la vista.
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
