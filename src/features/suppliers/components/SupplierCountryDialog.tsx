"use client";

import { MainDialog } from "@/src/components/MainDialog";
import { SingleSelectPickerDialogContent } from "@/src/components/SingleSelectPickerDialogContent";
import { countryOptions, matchesCountry } from "../constants/supplierCountries";

interface SupplierCountryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** País elegido en el formulario (`""` = ninguno), esté o no en la lista. */
  selected: string;
  onSelect: (country: string) => void;
}

/** Selector del país de un proveedor internacional, apilado sobre su formulario. */
export function SupplierCountryDialog({ open, onOpenChange, selected, onSelect }: SupplierCountryDialogProps) {
  return (
    <MainDialog open={open} onOpenChange={onOpenChange} title="" maxWidth="480px" showCloseButton={false}>
      {/* Se monta solo abierto: la selección tentativa arranca en la vigente. */}
      {open && (
        <SingleSelectPickerDialogContent<string>
          title="Seleccionar País"
          subtitle="País del proveedor internacional"
          items={[...countryOptions(selected)]}
          searchPlaceholder="Buscar país..."
          filterPredicate={matchesCountry}
          getKey={(country) => country}
          selectedKey={selected || null}
          emptyMessage="No hay países disponibles."
          noResultsMessage="No se encontraron países"
          renderContent={(country) => (
            <p className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">{country}</p>
          )}
          onConfirm={(country) => {
            onSelect(country);
            onOpenChange(false);
          }}
          onCancel={() => onOpenChange(false)}
        />
      )}
    </MainDialog>
  );
}
