"use client";

import { AxiosError } from "axios";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
  getQuoteOnboardingContextQueryOptions,
  getQuoteOnboardingProductsByIdsQueryOptions,
} from "./useQuoteOnboardingData";
import { getQuoteQueryOptions } from "./useQuote";
import { lineProductIds, mergeResolvedProducts } from "../utils/resolvedQuoteProducts";
import {
  validateQuoteForReview as runQuoteReviewValidation,
  type QuoteReviewValidationError,
} from "../utils/validateQuoteForReview";

export const validateQuoteForReviewMutationKey = [
  "validate-quote-for-review",
] as const;

export const useValidateQuoteForReview = () => {
  const queryClient = useQueryClient();

  return useMutation<QuoteReviewValidationError[], unknown, number>({
    mutationKey: validateQuoteForReviewMutationKey,
    mutationFn: async (quoteId: number) => {
      // El contexto (clientes, catálogos) sale en paralelo con la cotización;
      // sus productos, por id, cuando se conocen sus partidas (EC-1045). Mismas
      // llaves que el formulario de edición: lo que uno cargó, el otro lo reusa.
      const [{ data: quoteData }, onboardingContext] = await Promise.all([
        // Mismo recurso (y clave) que el formulario de edición: valida al vendedor.
        queryClient.fetchQuery(getQuoteQueryOptions(quoteId, "cotizaciones")),
        queryClient.fetchQuery(getQuoteOnboardingContextQueryOptions()),
      ]);
      const products = await queryClient.fetchQuery(
        getQuoteOnboardingProductsByIdsQueryOptions(lineProductIds(quoteData.detalles) ?? []),
      );

      return runQuoteReviewValidation(
        quoteData,
        onboardingContext,
        mergeResolvedProducts(products, []),
      );
    },
    onError: (error) => {
      const message =
        error instanceof AxiosError
          ? ((error.response?.data?.detail as string | undefined) ??
              "No se pudieron validar los datos de la cotización")
          : "No se pudieron validar los datos de la cotización";

      toast.error(message);
    },
  });
};