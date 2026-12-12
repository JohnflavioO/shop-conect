import { createFileRoute, notFound } from "@tanstack/react-router";
import { CreateStore } from "@/components/platform/CreateStore";
import { onPlatformHost } from "@/lib/platformHost";
import { fetchPlans, PLANS_KEY } from "@/lib/plans";

/** Cadastro de lojas: só no domínio da plataforma (shopconect.com.br). */
export const Route = createFileRoute("/criar-loja")({
  // Planos já no HTML do servidor: a escolha do plano não chega atrasada deslocando o formulário.
  loader: async ({ context }) => {
    if (!onPlatformHost()) throw notFound();
    await context.queryClient
      .ensureQueryData({ queryKey: PLANS_KEY, queryFn: fetchPlans })
      .catch(() => undefined);
  },
  head: () => ({
    meta: [
      { title: "Criar minha loja | Shopconect" },
      {
        name: "description",
        content: "Crie a sua loja online na Shopconect: escolha o plano e comece a vender.",
      },
    ],
  }),
  component: CreateStore,
});
