"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useCurrencies } from "../hooks/useCurrencies";
import { DataTable } from "@/src/components/DataTable";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { getCurrencyColumns } from "./CurrencyColumns";
import { MainDialog } from "@/src/components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { Button } from "@/src/components/Button";
import { PlusIcon } from "@/src/components/Icons";
import { useSession } from "next-auth/react";
import { hasPermission } from "@/src/utils/permissions";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { Currency } from "../interfaces/currency.interface";
import CurrencyForm from "./CurrencyForm";

export default function CurrencyList() {
  const { data: currencies, isLoading, isInitialError, error } = useCurrencies();
  // Alta y edición comparten diálogo. Vive aquí y no en la celda, que se desmonta al
  // ordenar o paginar; cada apertura monta un formulario nuevo con la moneda como
  // estaba al abrir, aunque la lista se relea (EC-1174).
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedCurrency, setSelectedCurrency] = useState<Currency | null>(null);
  const formSession = useDialogSession(isDialogOpen, selectedCurrency);
  // Un guardado lento puede terminar con SU diálogo ya cerrado y otro registro abierto:
  // solo cierra la apertura que guardó. Se compara contra la vigente (ref), porque el
  // formulario desmontado conserva el callback de su último render (EC-1174).
  const currentSessionRef = useRef(formSession.id);
  useEffect(() => {
    currentSessionRef.current = formSession.id;
  }, [formSession.id]);
  const closeAfterSave = (sessionId: number) => {
    if (currentSessionRef.current === sessionId) setIsDialogOpen(false);
  };
  const { data: session } = useSession();

  // `hasPermission` ya cortocircuita para el rol admin, así que sustituye al
  // chequeo manual que vivía aquí. El alta usa su propio código
  // (C-CONFIGURACION), no el de edición.
  const canCreate = hasPermission("C-CONFIGURACION", session?.user);
  const canEdit = hasPermission("E-CONFIGURACION", session?.user);
  const canDelete = hasPermission("D-CONFIGURACION", session?.user);
  const columns = useMemo(
    () =>
      getCurrencyColumns({
        onEdit: (currency) => {
          setSelectedCurrency(currency);
          setIsDialogOpen(true);
        },
        canEdit,
        canDelete,
      }),
    [canEdit, canDelete]
  );

  return (
    <>
      <MainDialog
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        maxWidth="1000px"
        title={
          <DialogHeader
            title={formSession.snapshot ? "Editar Moneda" : "Nueva Moneda"}
            subtitle="Información General"
            statusColor={formSession.snapshot ? "sky" : "emerald"}
          />
        }
      >
        <CurrencyForm
          key={formSession.id}
          onSuccess={() => closeAfterSave(formSession.id)}
          currencyToEdit={formSession.snapshot}
        />
      </MainDialog>

      <DataTable
        columns={columns}
        data={currencies ?? []}
        searchPlaceholder="Buscar moneda..."
        isLoading={isLoading}
        isError={isInitialError}
        errorTitle="Error al cargar monedas"
        errorMessage={extractErrorMessage(error, "No se pudo cargar la información.")}
        loadingAriaLabel="Cargando monedas"
        actionButton={
          canCreate ? (
            <Button
              variant="primary"
              rounded="xl"
              onClick={() => {
                setSelectedCurrency(null);
                setIsDialogOpen(true);
              }}
              leftIcon={<PlusIcon className="w-5 h-5" />}
              className="font-medium! shadow-sm! shadow-sky-600/20!"
            >
              Nueva Moneda
            </Button>
          ) : null
        }
      />
    </>
  );
}
