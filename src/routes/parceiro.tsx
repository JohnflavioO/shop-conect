import { createFileRoute } from "@tanstack/react-router";
import { PartnerArea } from "@/components/platform/PartnerArea";

/** Área do parceiro de vendas (link de indicação, lojas indicadas e comissões). */
export const Route = createFileRoute("/parceiro")({
  head: () => ({
    meta: [
      { title: "Área do parceiro | Shopconect" },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: PartnerArea,
});
