"use client";

import { BACK_ARROW_CLASS, BACK_BUTTON_CLASS } from "@/src/components/backButtonClass";
import { useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ArrowLeftIcon, EditIcon, UserIcon } from "@/src/components/Icons";
import { Loader } from "@/src/components/Loader";
import { ErrorState } from "@/src/components/ErrorState";
import { Button } from "@/src/components/Button";
import { MainDialog } from "@/src/components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { ACTIVO_INACTIVO_CFG, StatusBadge } from "@/src/components/StatusBadge";
import {
  InfoField,
  InfoGrid,
  InfoTile,
  InfoTileGrid,
  Section,
  textOrDash,
} from "@/src/components/DetailDialogPrimitives";
import { DIALOG_WIDTH_SECTIONED_FORM } from "@/src/constants/dialogWidths";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { hasPermission } from "@/src/utils/permissions";
import { formatLocalDate } from "@/src/utils/formatDate";
import { useDepartments } from "@/src/features/departments/hooks/useDepartments";
import { usePositions } from "@/src/features/positions/hooks/usePositions";
import { useShifts } from "@/src/features/shifts/hooks/useShifts";
import { getEstadoCivilLabel, getSexoLabel } from "../constants/employeeChoices";
import { useEmployee } from "../hooks/useEmployee";
import { getEmployeeFullName } from "../utils/employeeName";
import EmployeeForm from "./EmployeeForm";
import { useCompanyBranches } from "@/src/features/branches/hooks/useCompanyBranches";
import { useSessionCompanyId } from "@/src/features/workspace/hooks/useSessionCompany";

// Destino del "Volver". Fijo, sin mapa `?from=`: la ruta cuelga de `/hr`, exige
// `R-RH` y hoy solo se alcanza desde el listado del propio módulo.
const BACK = {
  href: "/hr/employees",
  label: "Volver a Empleados",
};

interface EmployeeDetailContentProps {
  employeeId: string;
}

const BackLink = () => (
  <div className="sticky top-0 z-10 py-2 w-fit">
    <Link
      href={BACK.href}
      className={BACK_BUTTON_CLASS}
    >
      <ArrowLeftIcon className={BACK_ARROW_CLASS} />
      <span className="text-sm font-medium">{BACK.label}</span>
    </Link>
  </div>
);

export const EmployeeDetailContent = ({ employeeId }: EmployeeDetailContentProps) => {
  const { data: employee, isLoading, isNotFound, isInitialError, error } = useEmployee(employeeId);
  const [isEditOpen, setIsEditOpen] = useState(false);

  // Mismos catálogos que el listado para resolver los FK (IDs crudos).
  const { branches: availableBranches } = useCompanyBranches(useSessionCompanyId());
  const { departments } = useDepartments();
  const { positions } = usePositions();
  const { shifts } = useShifts();

  const { data: session } = useSession();
  // `hasPermission` ya cortocircuita para el rol "admin".
  const canEditHr = hasPermission("E-RH", session?.user);

  if (isLoading) {
    return <Loader title="Cargando empleado" message="Obteniendo detalle del empleado..." />;
  }

  // Un 404 gana aunque haya datos en caché: el empleado ya no existe o no es
  // de la empresa, y mostrar su ficha sería mentir.
  if (isNotFound) {
    return (
      <div className="w-full space-y-6">
        <BackLink />
        <ErrorState
          title="Empleado no disponible"
          message="El empleado no existe o no pertenece a tu empresa."
        />
      </div>
    );
  }

  // Error de pantalla completa SOLO si nunca hubo respuesta: un refetch fallido
  // con el empleado cargado conserva la ficha (y `useGuardedQuery` avisa por
  // toast). Sin datos y sin error (id inválido: la consulta no sale) también
  // cae aquí.
  if (isInitialError || !employee) {
    return (
      <div className="w-full space-y-6">
        <BackLink />
        <ErrorState
          title="Error al cargar el empleado"
          message={extractErrorMessage(error, "No se pudo cargar la información.")}
        />
      </div>
    );
  }

  const branchName = availableBranches.find((branch) => branch.id === employee.sucursal)?.nombre;
  const departmentName = departments.find(
    (department) => department.id_departamento === employee.departamento
  )?.nombre;
  const positionName = positions.find((position) => position.id === employee.puesto)?.nombre;
  const shiftName = shifts.find((shift) => shift.id === employee.turno)?.nombre;

  return (
    <div className="w-full space-y-6">
      <BackLink />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              {getEmployeeFullName(employee)}
            </h1>
            <StatusBadge
              status={employee.activo ? "activo" : "inactivo"}
              config={ACTIVO_INACTIVO_CFG}
            />
          </div>
        </div>

        {canEditHr && (
          <MainDialog
            title={
              <DialogHeader
                title="Editar Empleado"
                subtitle="Edición de registro"
                statusColor="emerald"
                icon={UserIcon}
              />
            }
            open={isEditOpen}
            onOpenChange={setIsEditOpen}
            maxWidth={DIALOG_WIDTH_SECTIONED_FORM}
            trigger={
              <Button variant="primary" rounded="full" className="hover:scale-105 active:scale-95">
                <span className="flex items-center gap-2">
                  <EditIcon className="w-4 h-4" />
                  Editar
                </span>
              </Button>
            }
          >
            <EmployeeForm onSuccess={() => setIsEditOpen(false)} employeeToEdit={employee} />
          </MainDialog>
        )}
      </div>

      {/*
        Datos de la relación laboral como mosaicos de encabezado: lo que se
        busca primero al abrir un expediente. La fecha de baja solo existe en
        un empleado inactivo.
      */}
      <InfoTileGrid>
        <InfoTile label="Número de empleado">
          <span className="font-mono">{employee.numero_empleado}</span>
        </InfoTile>
        <InfoTile label="Puesto">{textOrDash(positionName)}</InfoTile>
        <InfoTile label="Departamento">{textOrDash(departmentName)}</InfoTile>
        <InfoTile label="Sucursal">{textOrDash(branchName)}</InfoTile>
        <InfoTile label="Turno">{textOrDash(shiftName)}</InfoTile>
        <InfoTile label="Fecha de ingreso">{formatLocalDate(employee.fecha_ingreso)}</InfoTile>
        {!employee.activo && (
          <InfoTile label="Fecha de baja">{formatLocalDate(employee.fecha_baja)}</InfoTile>
        )}
      </InfoTileGrid>

      <Section title="Datos personales">
        <InfoGrid>
          <InfoField label="Nombre(s)">{employee.nombre}</InfoField>
          <InfoField label="Apellido paterno">{employee.apellido_paterno}</InfoField>
          <InfoField label="Apellido materno">{textOrDash(employee.apellido_materno)}</InfoField>
          <InfoField label="Fecha de nacimiento">
            {formatLocalDate(employee.fecha_nacimiento)}
          </InfoField>
          <InfoField label="Sexo">{textOrDash(getSexoLabel(employee.sexo))}</InfoField>
          <InfoField label="Estado civil">
            {textOrDash(getEstadoCivilLabel(employee.estado_civil))}
          </InfoField>
          <InfoField label="Nacionalidad">{textOrDash(employee.nacionalidad)}</InfoField>
          <InfoField label="Lugar de nacimiento">
            {textOrDash(employee.lugar_nacimiento)}
          </InfoField>
          <InfoField label="Correo">{textOrDash(employee.email)}</InfoField>
          <InfoField label="Teléfono">{textOrDash(employee.telefono)}</InfoField>
        </InfoGrid>
      </Section>

      <Section title="Identificación fiscal y legal">
        <InfoGrid>
          <InfoField label="CURP">{textOrDash(employee.curp)}</InfoField>
          <InfoField label="RFC">{textOrDash(employee.rfc)}</InfoField>
          <InfoField label="NSS">{textOrDash(employee.nss)}</InfoField>
          <InfoField label="INFONAVIT">{textOrDash(employee.infonavit)}</InfoField>
        </InfoGrid>
      </Section>

      <Section title="Domicilio">
        <InfoGrid>
          <InfoField label="Calle">{textOrDash(employee.calle)}</InfoField>
          <InfoField label="Número exterior">{textOrDash(employee.numero_exterior)}</InfoField>
          <InfoField label="Número interior">{textOrDash(employee.numero_interior)}</InfoField>
          <InfoField label="Colonia">{textOrDash(employee.colonia)}</InfoField>
          <InfoField label="Código postal">{textOrDash(employee.codigo_postal)}</InfoField>
          <InfoField label="Ciudad">{textOrDash(employee.ciudad)}</InfoField>
          <InfoField label="Estado (entidad federativa)">
            {textOrDash(employee.estado)}
          </InfoField>
        </InfoGrid>
      </Section>

      <Section title="Datos bancarios">
        <InfoGrid>
          <InfoField label="Banco">{textOrDash(employee.banco)}</InfoField>
          <InfoField label="Cuenta bancaria">{textOrDash(employee.cuenta_bancaria)}</InfoField>
          <InfoField label="CLABE">
            <span className="font-mono">{textOrDash(employee.clabe)}</span>
          </InfoField>
          <InfoField label="Moneda de pago">{textOrDash(employee.moneda_pago)}</InfoField>
        </InfoGrid>
      </Section>

      <Section title="Contacto de emergencia y salud">
        <InfoGrid>
          <InfoField label="Nombre del contacto">
            {textOrDash(employee.nombre_emergencia)}
          </InfoField>
          <InfoField label="Parentesco">{textOrDash(employee.parentesco_emergencia)}</InfoField>
          <InfoField label="Teléfono de emergencia">
            {textOrDash(employee.telefono_emergencia)}
          </InfoField>
          <InfoField label="Correo de emergencia">
            {textOrDash(employee.email_emergencia)}
          </InfoField>
          <InfoField label="Tipo de sangre">{textOrDash(employee.tipo_sangre)}</InfoField>
          {/*
            Se capturan en textarea: ocupan la fila completa y conservan los
            saltos de línea que escribió el usuario. Sin `whitespace-pre-line`
            el HTML los colapsa en un párrafo corrido.
          */}
          <InfoField label="Alergias" className="col-span-2 md:col-span-3">
            <span className="whitespace-pre-line">{textOrDash(employee.alergias)}</span>
          </InfoField>
          <InfoField label="Enfermedades crónicas" className="col-span-2 md:col-span-3">
            <span className="whitespace-pre-line">
              {textOrDash(employee.enfermedades_cronicas)}
            </span>
          </InfoField>
        </InfoGrid>
      </Section>

      <Section title="Otros">
        <InfoGrid>
          <InfoField label="URL de la fotografía">{textOrDash(employee.foto_url)}</InfoField>
          <InfoField label="Observaciones" className="col-span-2 md:col-span-3">
            <span className="whitespace-pre-line">{textOrDash(employee.observaciones)}</span>
          </InfoField>
        </InfoGrid>
      </Section>

      {/*
        Aquí crecerán las pestañas del expediente (contratos, asistencia,
        nómina, evaluaciones): todas cuelgan de `hr.Empleado` en el backend.
        Esta iteración es solo el empleado.
      */}
    </div>
  );
};
