import { changedValues } from "@/src/utils/changedValues";
import { RFC_GENERICO_EXTRANJERO } from "@/src/utils/codigoPostal";
import type { Supplier, SupplierUpdate } from "../interfaces/supplier.interface";
import type { SupplierFormValues } from "../schemas/supplier.schema";

/** Valores del alta. `moneda`: la preseleccionada (EC-1069), o `0`. */
export const emptySupplierValues = (moneda = 0): SupplierFormValues => ({
  nombre: "",
  razon_social: "",
  rfc: "",
  email: "",
  telefono: "",
  contacto_principal: "",
  dias_credito: 0,
  limite_credito: "0.00",
  es_proveedor_mp: false,
  es_proveedor_pt: false,
  es_bordador: false,
  es_maquilero: false,
  es_internacional: false,
  internacional_telas: false,
  internacional_avios: false,
  internacional_prendas: false,
  pais: "",
  tax_id: "",
  // `0` = "Seleccionar...": el alta obliga a elegir los catálogos.
  sat_regimen_fiscal: 0,
  sat_forma_pago: 0,
  sat_metodo_pago: 0,
  moneda,
});

/**
 * Valores con que arranca la EDICIÓN: los guardados, tal cual. No dependen de
 * los catálogos: uno que ya no trae el valor guardado lo vacía el formulario,
 * solo en ese campo (`useCatalogFieldValue`, EC-1165).
 */
export const supplierEditValues = (supplier: Supplier): SupplierFormValues => ({
  nombre: supplier.nombre,
  razon_social: supplier.razon_social,
  rfc: supplier.rfc,
  email: supplier.email,
  telefono: supplier.telefono,
  contacto_principal: supplier.contacto_principal,
  dias_credito: supplier.dias_credito,
  limite_credito: supplier.limite_credito,
  es_proveedor_mp: supplier.es_proveedor_mp,
  es_proveedor_pt: supplier.es_proveedor_pt,
  es_bordador: supplier.es_bordador,
  es_maquilero: supplier.es_maquilero,
  es_internacional: supplier.es_internacional,
  internacional_telas: supplier.internacional_telas,
  internacional_avios: supplier.internacional_avios,
  internacional_prendas: supplier.internacional_prendas,
  pais: supplier.pais,
  tax_id: supplier.tax_id,
  sat_regimen_fiscal: supplier.sat_regimen_fiscal,
  sat_forma_pago: supplier.sat_forma_pago,
  sat_metodo_pago: supplier.sat_metodo_pago,
  moneda: supplier.moneda,
});

/**
 * Valores del formulario en la forma en que se envían y se comparan: textos sin
 * espacios sobrantes (vacío = `""`, nunca `null`) y, sin "Internacional", las
 * tres casillas apagadas y `pais` y `tax_id` vacíos. El formulario conserva lo
 * escrito hasta guardar; aquí es donde se descarta.
 */
export const toSupplierWriteFields = (values: SupplierFormValues): SupplierFormValues => ({
  ...values,
  nombre: values.nombre.trim(),
  razon_social: values.razon_social.trim(),
  rfc: values.rfc.trim(),
  email: values.email.trim(),
  telefono: values.telefono.trim(),
  contacto_principal: values.contacto_principal.trim(),
  ...(values.es_internacional
    ? { pais: values.pais.trim(), tax_id: values.tax_id.trim() }
    : {
        internacional_telas: false,
        internacional_avios: false,
        internacional_prendas: false,
        pais: "",
        tax_id: "",
      }),
});

/**
 * Cuerpo del `PATCH`: solo lo que cambió desde que se abrió el formulario, para
 * no pisar lo que otra persona guardó mientras tanto. Sin cambios es `{}`.
 */
export const buildSupplierUpdatePayload = (
  initial: SupplierFormValues,
  values: SupplierFormValues,
): SupplierUpdate => changedValues(toSupplierWriteFields(initial), toSupplierWriteFields(values));

/**
 * RFC que debe quedar al marcar o desmarcar "Internacional", o `null` si no
 * cambia: al marcar, el genérico de extranjero si no hay ninguno escrito; al
 * desmarcar, vacío si sigue siendo el genérico, para capturar el real.
 */
export const rfcOnInternationalChange = (rfc: string, isInternational: boolean): string | null => {
  const current = rfc.trim().toUpperCase();
  if (isInternational) return current === "" ? RFC_GENERICO_EXTRANJERO : null;
  return current === RFC_GENERICO_EXTRANJERO ? "" : null;
};
