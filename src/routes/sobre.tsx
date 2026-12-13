import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/platform/LegalPage";
import { COMPANY } from "@/components/platform/PlatformFooter";

export const Route = createFileRoute("/sobre")({
  head: () => ({
    meta: [
      { title: "Sobre a Shopconect" },
      { name: "description", content: "Quem desenvolve e opera a Shopconect." },
    ],
  }),
  component: () => (
    <LegalPage title="Sobre a Shopconect" updated="12 de dezembro de 2026">
      <p>
        A Shopconect é uma plataforma de lojas online para quem vende pelo Instagram e pelo WhatsApp
        e quer uma loja própria, com catálogo, endereço e pedidos organizados num painel.
      </p>
      <p>
        A Shopconect faz parte do grupo{" "}
        <a href={COMPANY.group.url} target="_blank" rel="noreferrer">
          {COMPANY.group.name}
        </a>
        , empresa que desenvolve e opera a plataforma.
      </p>
      <h2>Identificação</h2>
      <p>
        {COMPANY.legalName ? `${COMPANY.legalName} · ` : ""}CNPJ {COMPANY.cnpj} · {COMPANY.city}
      </p>
      <h2>Contato</h2>
      <p>
        Suporte e dúvidas: <a href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a>.
      </p>
    </LegalPage>
  ),
});
