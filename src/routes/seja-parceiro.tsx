import { createFileRoute } from "@tanstack/react-router";
import { PartnerSignup } from "@/components/platform/PartnerSignup";

export const Route = createFileRoute("/seja-parceiro")({
  head: () => ({
    meta: [
      { title: "Seja um parceiro | Shopconect" },
      {
        name: "description",
        content:
          "Indique lojas para a Shopconect e ganhe uma comissão recorrente sobre cada mensalidade paga.",
      },
    ],
  }),
  component: PartnerSignup,
});
