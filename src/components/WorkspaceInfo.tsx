"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useWorkspaceStore } from "@/src/features/workspace/store/workspace.store";
import { useSessionCompanyDetails } from "@/src/features/workspace/hooks/useSessionCompanyDetails";
import { useCompanyBranches } from "@/src/features/branches/hooks/useCompanyBranches";
import { pickValidBranchId } from "@/src/features/workspace/utils/pickValidBranchId";
import { useIsSuperuser } from "@/src/features/users/hooks/useIsSuperuser";
import { BancosIcon, BuildingIcon, CheckCircleIcon, ChevronDownIcon, LockIcon } from "./Icons";
import { DropdownMenu } from "@radix-ui/themes";
import { menuItemClassName } from "./menuItemStyles";
import { Branch } from "../features/branches/interfaces/branch.interface";
import { LoadingSpinnerIcon } from "./Icons";

export const WorkspaceInfo = () => {
  const hasHydrated = useWorkspaceStore((state) => state.hasHydrated);
  const selectedBranch = useWorkspaceStore((state) => state.selectedBranch);
  const setBranch = useWorkspaceStore((state) => state.setBranch);
  const branchSwitching = useWorkspaceStore((state) => state.branchSwitching);
  // La empresa es la de la sesión (EC-842). Solo el superusuario la cambia, en
  // /select-branch (EC-847); para él el candado lleva allí.
  const { sessionCompany, name: companyName } = useSessionCompanyDetails();
  const canSwitchCompany = useIsSuperuser();
  const companyId = sessionCompany.companyId;
  // Sucursales del usuario en la empresa de la sesión.
  const {
    branches: availableBranches,
    isLoading: branchesLoading,
    isInitialError: branchesError,
  } = useCompanyBranches(companyId);
  const branchesSettled = !!companyId && !branchesLoading && !branchesError;

  // Una sucursal persistida que no es de la empresa de la sesión (la empresa
  // cambió, o se eligió con el selector anterior a EC-842) se descarta.
  const staleBranch =
    branchesSettled && !!selectedBranch && pickValidBranchId(selectedBranch.id, availableBranches) === null;
  useEffect(() => {
    if (staleBranch) setBranch(null);
  }, [staleBranch, setBranch]);

  // Mostrar un estado de carga mientras se hidrata el store o se confirma la empresa
  if (!hasHydrated || sessionCompany.status === "loading" || (companyId && !companyName)) {
    return (
      <div
        className="flex min-w-[18rem] items-center gap-3"
        aria-hidden="true"
      >
        <span className="h-2.5 w-2.5 rounded-full bg-slate-200 dark:bg-white/10" />
        <div className="h-8 w-full rounded-full bg-slate-200/80 dark:bg-white/10 animate-pulse" />
      </div>
    );
  }

  if (sessionCompany.status === "none" && canSwitchCompany) {
    return (
      <Link
        href="/select-branch"
        className="text-xs italic text-slate-400 hover:underline"
        title="Elegir una empresa activa"
      >
        Sin empresa activa
      </Link>
    );
  }

  if (sessionCompany.status === "none") {
    return (
      <span className="text-xs italic text-slate-400" title="Pide a un administrador que te asigne una empresa.">
        Sin empresa asignada
      </span>
    );
  }

  if (sessionCompany.status !== "ready") {
    return null;
  }

  const handleBranchSelect = (branch: Branch) => {
    if (branchSwitching) return;
    setBranch(branch);
  };

  return (
    <div className="flex min-w-[16rem] items-center gap-3">
      {/* Status Indicator */}
      <span className="relative flex h-2.5 w-2.5">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
      </span>

      <div className="flex items-center gap-3">
        {/* Company */}
        {canSwitchCompany ? (
          <Link
            href="/select-branch"
            className="flex items-center gap-1.5 rounded-md hover:opacity-80"
            title="Cambiar de empresa activa"
            aria-label={`Empresa: ${companyName}. Cambiar de empresa activa`}
          >
            <span className="max-w-44 truncate text-xs font-semibold text-slate-700 dark:text-slate-200">
              {companyName}
            </span>
            <BancosIcon className="w-4 h-4 text-sky-500 dark:text-sky-400" aria-hidden="true" />
            <LockIcon className="w-3 h-3 text-slate-400" aria-hidden="true" />
          </Link>
        ) : (
          <div
            className="flex items-center gap-1.5"
            title="Empresa asignada a tu usuario. Por ahora no se puede cambiar."
          >
            <span className="max-w-44 truncate text-xs font-semibold text-slate-700 dark:text-slate-200">
              {companyName}
            </span>
            <BancosIcon className="w-4 h-4 text-sky-500 dark:text-sky-400" />
            <LockIcon className="w-3 h-3 text-slate-400" aria-label="Empresa bloqueada" />
          </div>
        )}

        {/* Separator */}
        <div className="h-4 w-px bg-slate-300 dark:bg-slate-700"></div>

        {/* Branch */}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger>
            <button
              type="button"
              aria-label={selectedBranch ? `Sucursal: ${selectedBranch.nombre}` : "Seleccionar sucursal"}
              disabled={branchSwitching}
              className={`flex items-center gap-1.5 transition-opacity ${
                branchSwitching ? "opacity-60 cursor-not-allowed" : "cursor-pointer hover:opacity-80"
              }`}
            >
              {selectedBranch ? (
                <>
                  <span className="max-w-32 truncate text-xs font-medium text-slate-600 dark:text-slate-300">
                    {selectedBranch.nombre}
                  </span>
                  {branchSwitching ? (
                    <LoadingSpinnerIcon className="w-4 h-4 text-slate-400 animate-spin" aria-hidden="true" />
                  ) : (
                    <>
                      <BuildingIcon className="w-4 h-4 text-sky-500 dark:text-sky-400" aria-hidden="true" />
                      <ChevronDownIcon className="w-3 h-3 text-slate-400" aria-hidden="true" />
                    </>
                  )}
                </>
              ) : (
                <>
                  <span className="text-xs text-slate-400 italic">
                    Sin sucursal
                  </span>
                  {branchSwitching ? (
                    <LoadingSpinnerIcon className="w-3 h-3 text-slate-400 animate-spin" aria-hidden="true" />
                  ) : (
                    <ChevronDownIcon className="w-3 h-3 text-slate-400" aria-hidden="true" />
                  )}
                </>
              )}
            </button>
          </DropdownMenu.Trigger>
          
          <DropdownMenu.Content align="end" className="bg-white! dark:bg-zinc-900! dark:text-white!">
            {availableBranches.map((branch) => (
              <DropdownMenu.Item 
                key={branch.id}
                disabled={branchSwitching}
                onClick={() => handleBranchSelect(branch)}
                className={`${menuItemClassName()} min-w-30 justify-between`}
              >
                <span className={`text-xs ${selectedBranch?.id === branch.id ? "font-bold" : "font-medium"}`}>
                  {branch.nombre}
                </span>
                {selectedBranch?.id === branch.id && (
                  <CheckCircleIcon className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                )}
              </DropdownMenu.Item>
            ))}
            {availableBranches.length === 0 && (
              <DropdownMenu.Item disabled className="text-xs">
                <span className="text-xs font-medium text-slate-400">
                  No hay sucursales disponibles
                </span>
              </DropdownMenu.Item>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Root>
      </div>
    </div>
  );
};
