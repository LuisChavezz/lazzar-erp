import "@tanstack/react-table";
import type { RowData } from "@tanstack/react-table";
import type { ColumnFilterOption } from "@/src/utils/columnFilterOptions";

/**
 * Claves de `meta` que `DataTable` lee en cada `ColumnDef`. Tiparlas aquí (en
 * vez de castear `columnDef.meta` dentro de `DataTable`) hace que los 69
 * archivos `*Columns.tsx` tengan autocompletado y que una clave mal escrita
 * falle en `typecheck`. Todas son opcionales: una columna sin `meta` sigue
 * siendo válida.
 */
declare module "@tanstack/react-table" {
  // Los parámetros de tipo son los que declara la interfaz original: una
  // augmentation debe repetirlos aunque no los use.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    /**
     * Etiqueta legible de la columna para el selector "Mostrar/Ocultar" y las
     * exportaciones. Necesaria cuando `header` es un componente (no un
     * string); si se omite, `DataTable` deriva la etiqueta del `header`
     * string o del `accessorKey`.
     */
    label?: string;
    /**
     * Oculta la columna por debajo de `md` (`hidden md:table-cell`), para
     * columnas secundarias que no deben competir por espacio en pantallas
     * angostas.
     */
    hideOnMobile?: boolean;
    /**
     * La columna arranca OCULTA y el usuario puede
     * mostrarla desde el selector "Mostrar/Ocultar". La lee `DataTable` una
     * vez, al montarse (también dentro de un grupo); necesita `id`,
     * `accessorKey` o un `header` string.
     */
    hiddenByDefault?: boolean;
    /**
     * Alineación horizontal de encabezado Y celda, aplicada por `DataTable` a
     * nivel de `<th>`/`<td>` (no hace falta ninguna clase en el contenido de
     * la columna). Si se omite: `"left"`. Importes y cantidades numéricas
     * van en `"right"` (los dígitos alinean); "Acciones", indicadores de
     * estatus y columnas centradas a propósito, en `"center"`.
     */
    align?: "left" | "center" | "right";
    /**
     * Relleno horizontal compacto (8px por lado en vez de 16) en el
     * encabezado y la celda de esta columna, aplicado por `DataTable` como
     * `meta.align`. Para importes en tablas que deben caber sin scroll
     * horizontal (Subtotal, Descuento, IVA, Total y Saldo de CxC). Si se
     * omite, el relleno de siempre.
     */
    compactPadding?: boolean;
    /**
     * SOLO modo servidor de `DataTable` (prop `server`); inerte en modo
     * cliente. Campo de `ordering` del backend por el que ordena esta columna
     * (sin signo: `"monto_estimado"`). La columna solo es ordenable si el campo
     * está en la lista blanca de la tabla (`server.sorting.fields`).
     */
    serverSort?: string;
    /**
     * SOLO modo servidor de `DataTable`; inerte en modo cliente. Clave del
     * filtro de servidor que controla el `ColumnHeaderFilter` de esta columna
     * (el nombre del parámetro del endpoint, p. ej. `"estado"`). Sin ella, un
     * `ColumnHeaderFilter` no se pinta en modo servidor.
     */
    serverFilter?: string;
    /**
     * SOLO modo cliente. Qué filtra el filtro de encabezado de esta columna,
     * cuando no es la columna misma (el nombre que filtra por estatus): nombra
     * su chip "Filtrado por" en vez de `label`. Lo pone `withHeaderFilters` a
     * partir del `filterLabel` del spec; sin él, el chip usa la etiqueta de la
     * columna como siempre.
     */
    filterLabel?: string;
    /**
     * SOLO modo cliente; lo pone `withHeaderFilters`. Configuración del filtro
     * de encabezado que pinta su `header` (un componente estable que la lee de
     * aquí): título, opciones ya calculadas con las filas vigentes, qué se
     * filtra, buscador y alineación del menú.
     */
    headerFilter?: {
      title: string;
      options: ColumnFilterOption[];
      label: string;
      searchable: boolean | { placeholder?: string };
      menuAlign: "start" | "end";
      /** Las filas de las que salen las opciones no se pudieron cargar. */
      isError?: boolean;
    };
  }
}
