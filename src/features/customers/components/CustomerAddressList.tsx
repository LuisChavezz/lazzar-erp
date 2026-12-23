"use client";

import { useState } from "react";
import { Loader } from "@/src/components/Loader";
import { MapPinIcon, PlusIcon } from "@/src/components/Icons";
import { Button } from "@/src/components/Button";
import { SearchInput } from "@/src/components/SearchInput";
import { useOpeningRead } from "@/src/hooks/useOpeningRead";
import { useCustomerAddresses } from "../hooks/useCustomerAddresses";
import { CustomerAddressItem } from "./CustomerAddressItem";
import { CustomerAddress } from "../interfaces/customer-address.interface";

interface CustomerAddressListProps {
  customerId: number;
  customerName: string;
  onAddAddress?: () => void;
  onEditAddress?: (address: CustomerAddress) => void;
}

const EDIT_WAITING_REASON = "Actualizando las direcciones; podrás editar al terminar.";
const EDIT_FAILED_REASON = "No se pudieron actualizar las direcciones; reintenta para poder editar.";

/**
 * Direcciones de envío de un cliente. Se releen en CADA apertura del diálogo; la
 * copia en caché se muestra enseguida, pero "Editar" espera a esa lectura
 * (EC-1168): el formulario solo envía lo que difiere de la fila con que se
 * abrió, así que con una fila vieja no se podría volver al valor anterior.
 * Quien la monta le da una `key` nueva por apertura.
 */
export function CustomerAddressList({
  customerId,
  customerName,
  onAddAddress,
  onEditAddress,
}: CustomerAddressListProps) {
  const read = useCustomerAddresses({ customerId, rereadOnMount: true });
  const { addresses, isLoading, isInitialError, isFetching, isFetchedAfterMount, refetch } = read;
  const isFresh = useOpeningRead(read).data !== undefined;
  // Sigue en `true` durante el reintento: el aviso no se quita hasta que se lea bien.
  const rereadFailed = !isFresh && isFetchedAfterMount;
  const editDisabledReason = isFresh
    ? null
    : rereadFailed && !isFetching
      ? EDIT_FAILED_REASON
      : EDIT_WAITING_REASON;
  const [search, setSearch] = useState("");

  if (isLoading) {
    return (
      <div className="py-6">
        <Loader
          title="Cargando direcciones"
          message={`Obteniendo direcciones de ${customerName}...`}
        />
      </div>
    );
  }

  if (isInitialError) {
    return (
      <div className="flex flex-col items-center justify-center py-10 gap-3">
        <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-500/10 flex items-center justify-center text-rose-400">
          <MapPinIcon className="w-6 h-6" />
        </div>
        <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
          No se pudieron cargar las direcciones
        </p>
        <Button onClick={() => void refetch()}>Reintentar</Button>
      </div>
    );
  }

  const rereadNotice = rereadFailed && (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 dark:border-rose-500/30 dark:bg-rose-500/10"
    >
      <p className="min-w-0 flex-1 basis-60 text-sm text-rose-700 dark:text-rose-300">
        No se pudieron actualizar las direcciones y se muestran los datos anteriores.
        {onEditAddress && " Reintenta para poder editar."}
      </p>
      <Button disabled={isFetching} onClick={() => void refetch()}>
        {isFetching ? "Reintentando…" : "Reintentar"}
      </Button>
    </div>
  );

  if (addresses.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-10 gap-3">
        {rereadNotice}
        <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-white/5 flex items-center justify-center text-slate-400 dark:text-slate-500">
          <MapPinIcon className="w-6 h-6" />
        </div>
        <div className="text-center">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            Sin direcciones registradas
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-500 mt-1">
            Este cliente aún no tiene direcciones de envío.
          </p>
        </div>
      </div>
    );
  }

  /* Filtrado por término de búsqueda (destinatario, dirección, ciudad, colonia) */
  const normalizar = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const termino = normalizar(search.trim());
  const filtered = termino
    ? addresses.filter((a) =>
        [a.destinatario, a.direccion_envio, a.ciudad_envio, a.colonia_envio, a.estado_envio]
          .some((campo) => normalizar(campo).includes(termino))
      )
    : addresses;

  return (
    <div className="flex flex-col gap-3">
      {/* Barra de herramientas: buscador + botón agregar */}
      <div className="flex items-center gap-2">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Buscar dirección..."
          className="flex-1"
        />
        {onAddAddress && (
          <Button
            variant="primary"
            size="md"
            leftIcon={<PlusIcon className="w-4 h-4" aria-hidden="true" />}
            onClick={onAddAddress}
          >
            Agregar
          </Button>
        )}
      </div>

      {rereadNotice}

      {/* Siempre ocupa su línea: así la lista no se mueve al terminar la lectura. */}
      <p role="status" className="text-xs text-slate-500 dark:text-slate-400">
        {!isFresh && isFetching
          ? "Actualizando las direcciones..."
          : `${addresses.length} ${addresses.length === 1 ? "dirección" : "direcciones"}`}
      </p>

      {/* Estado vacío tras búsqueda */}
      {filtered.length === 0 && (
        <div className="flex flex-col items-center justify-center py-8 gap-2">
          <MapPinIcon className="w-6 h-6 text-slate-300 dark:text-slate-600" />
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Sin resultados para &ldquo;{search}&rdquo;
          </p>
        </div>
      )}

      {/* Lista de ítems filtrados */}
      {filtered.map((address) => (
        <CustomerAddressItem
          key={address.id}
          address={address}
          onEdit={onEditAddress}
          editDisabledReason={editDisabledReason}
        />
      ))}
    </div>
  );
}
