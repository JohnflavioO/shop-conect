import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/platform/LegalPage";
import { COMPANY } from "@/components/platform/PlatformFooter";

export const Route = createFileRoute("/termos")({
  head: () => ({
    meta: [
      { title: "Termos de uso | Shopconect" },
      { name: "description", content: "Regras de uso da plataforma Shopconect pelos lojistas." },
    ],
  }),
  component: () => (
    <LegalPage title="Termos de uso" updated="12 de dezembro de 2026">
      <p>
        Estes termos valem para quem cria e mantém uma loja na Shopconect (o lojista). A plataforma
        é desenvolvida e operada pela {COMPANY.group.name}, CNPJ {COMPANY.cnpj}, {COMPANY.city}.
      </p>
      <h2>1. O que a Shopconect oferece</h2>
      <p>
        Uma loja online com endereço próprio, catálogo, carrinho, opções de entrega e um painel para
        o lojista gerir produtos, pedidos e a aparência da loja. Os recursos de cada plano estão na
        página de planos.
      </p>
      <h2>2. Conta e responsabilidade do lojista</h2>
      <ul>
        <li>O lojista informa dados verdadeiros e mantém a senha em sigilo.</li>
        <li>
          O lojista é o vendedor: responde pelos produtos, preços, estoque, entrega, trocas e pelo
          atendimento aos clientes da loja, conforme o Código de Defesa do Consumidor.
        </li>
        <li>É proibido vender produto ilegal, falsificado ou que viole direito de terceiros.</li>
      </ul>
      <h2>3. Pagamentos das vendas</h2>
      <p>
        O dinheiro das vendas é recebido pelo provedor de pagamento que o próprio lojista conecta.
        Taxas e prazos são os desse provedor. A Shopconect não recebe o dinheiro das vendas e não
        cobra porcentagem sobre elas. Loja sem provedor conectado não finaliza vendas pagas.
      </p>
      <h2>4. Planos, teste e cobrança</h2>
      <ul>
        <li>O teste grátis não pede cartão. Ao fim do teste, a loja precisa de um plano ativo.</li>
        <li>A mensalidade é cobrada pela Stone, no cartão, conforme o plano escolhido.</li>
        <li>A implantação assistida é opcional, paga uma vez, em até 2x no cartão.</li>
        <li>Com a mensalidade em atraso, a loja pode ser suspensa até a regularização.</li>
      </ul>
      <h2>5. Cancelamento</h2>
      <p>
        O lojista pode cancelar quando quiser, sem multa e sem fidelidade, pelo e-mail{" "}
        <a href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a>.
      </p>
      <h2>6. Suspensão pela Shopconect</h2>
      <p>
        A Shopconect pode suspender a loja por falta de pagamento, por violação destes termos ou por
        ordem legal, registrando o motivo e avisando o lojista.
      </p>
      <h2>7. Dados pessoais</h2>
      <p>
        O tratamento de dados segue a <a href="/privacidade">Política de privacidade</a> e a página{" "}
        <a href="/lgpd-cookies">LGPD e cookies</a>.
      </p>
      <h2>8. Contato</h2>
      <p>
        <a href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a>
      </p>
    </LegalPage>
  ),
});
