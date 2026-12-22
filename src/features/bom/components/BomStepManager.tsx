"use client";

// ─────────────────────────────────────────────────────────────────────────────
// Decisión de diseño (asistente de 2 pasos)
//
// La variante de producto ya se conoce al abrir el asistente (se lanza desde el
// diálogo "Lista de Materiales" de una variante), por lo que ya no se selecciona
// aquí. Cada material requiere 4 campos (cantidad, unidad, obligatorio
// y observaciones); configurarlos en línea junto al selector satura
// la pantalla al elegir varios productos. Por eso el flujo separa "seleccionar"
// de "configurar":
//   Paso 1 — Selección múltiple de materiales (solo elegir qué productos).
//   Paso 2 — Configurar los 4 campos de cada material (tarjetas apiladas).
// ─────────────────────────────────────────────────────────────────────────────

import { useState } from "react";
import { StepProgressBar } from "@/src/components/StepProgressBar";
import type { ProductSelectorItem } from "@/src/features/products/interfaces/product-selector.interface";
import { useCreateBomForm } from "@/src/features/bom/hooks/useCreateBomForm";
import { BomStep1 } from "./BomStep1";
import { BomStep2 } from "./BomStep2";

/** Available onboarding steps. */
export type BomStep = "select-materials" | "configure-materials";

/** Ordered list of all steps. */
const STEPS: readonly BomStep[] = ["select-materials", "configure-materials"];

/** Human-readable label for each step. */
const STEP_LABELS: Record<BomStep, string> = {
  "select-materials": "Seleccionar Materiales",
  "configure-materials": "Configurar Materiales",
};

interface BomStepManagerProps {
  /** Variante de producto para la que se crea la lista de materiales. */
  productoVarianteId: number;
  /** Called when the wizard should close without completing (cancel / back). */
  onClose?: () => void;
  /** Called after the lista de materiales is created successfully. */
  onSuccess: () => void;
}

/**
 * BomStepManager
 *
 * Orchestrator for the BOM (lista de materiales) onboarding wizard. The variant
 * is fixed via `productoVarianteId`; this holds the current step and the
 * materials chosen in Step 1 (the selector rows, so Step 2 needs no catalog
 * fetch), and renders the matching step component.
 *
 * El formulario vive AQUÍ y no en el Paso 2: los pasos se desmontan al cambiar, y
 * así regresar al Paso 1 conserva lo ya configurado (ver `setMaterials`).
 */
export function BomStepManager({
  productoVarianteId,
  onClose,
  onSuccess,
}: BomStepManagerProps) {
  const [currentStep, setCurrentStep] = useState<BomStep>(STEPS[0]);
  const [selectedMaterials, setSelectedMaterials] = useState<ProductSelectorItem[]>([]);
  const bomForm = useCreateBomForm({ productoVarianteId, onSuccess });

  /** Step 1 → store the selected materials and advance to configuration. */
  const handleMaterialsSelected = (materials: ProductSelectorItem[]) => {
    setSelectedMaterials(materials);
    bomForm.setMaterials(
      materials.map((product) => product.id),
      new Map(materials.map((product) => [product.id, product.unidad_id])),
    );
    setCurrentStep("configure-materials");
  };

  return (
    <div className="w-full space-y-6">
      <StepProgressBar
        steps={STEPS}
        currentStep={currentStep}
        labels={STEP_LABELS}
      />

      {/* Step content */}
      <div>
        {currentStep === "select-materials" && (
          <BomStep1
            // Al regresar del Paso 2 arranca con lo ya elegido (los objetos del
            // selector, fijos arriba aunque la búsqueda no los traiga).
            initialSelected={selectedMaterials}
            onNext={handleMaterialsSelected}
            onBack={() => onClose?.()}
          />
        )}

        {currentStep === "configure-materials" && (
          <BomStep2
            bomForm={bomForm}
            materials={selectedMaterials}
            onBack={() => setCurrentStep("select-materials")}
          />
        )}
      </div>
    </div>
  );
}
