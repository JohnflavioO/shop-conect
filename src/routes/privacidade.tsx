import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/platform/LegalPage";
import { COMPANY } from "@/components/platform/PlatformFooter";

export const Route = createFileRoute("/privacidade")({
  head: () => ({
    meta: [
      { title: "Política de privacidade | Shopconect" },
      { name: "description", content: "Como a Shopconect trata dados pessoais." },
    ],
  }),
  component: () => (
    <LegalPage title="Política de privacidade" updated="12 de dezembro de 2026">
      <p>
        Esta política explica quais dados pessoais passam pela Shopconect, para quê e quem responde
        por eles. A plataforma é operada pela {COMPANY.group.name}, CNPJ {COMPANY.cnpj}.
      </p>
      <h2>1. Quem responde por quais dados</h2>
      <ul>
        <li>
          <strong>Dados dos lojistas</strong> (nome, e-mail, CPF ou CNPJ, dados de cobrança): a
          Shopconect é a controladora. Usa esses dados para criar a conta, cobrar o plano e dar
          suporte.
        </li>
        <li>
          <strong>Dados dos clientes das lojas</strong> (nome, e-mail, telefone, endereço, pedidos):
          o lojista é o controlador, porque é ele quem vende e decide como atender o cliente. A
          Shopconect é operadora: trata esses dados só para fazer a loja funcionar (carrinho,
          pedido, entrega e avisos) e seguindo as instruções do lojista.
        </li>
      </ul>
      <h2>2. Quem mais trata os dados (suboperadores)</h2>
      <ul>
        <li>Stone (Pagar.me): cobrança das assinaturas dos lojistas.</li>
        <li>Melhor Envio: cotação de frete, quando a loja usa entrega por transportadora.</li>
        <li>Vercel e Supabase: hospedagem do site e do banco de dados.</li>
        <li>
          O provedor de pagamento que cada lojista conecta recebe os dados do pagamento do cliente
          daquela loja, como controlador próprio, sob as regras dele.
        </li>
      </ul>
      <h2>3. Segurança</h2>
      <p>
        Senhas não ficam guardadas em texto. Chaves de pagamento dos lojistas ficam criptografadas
        no servidor e nunca voltam para a tela. O acesso ao painel de cada loja é só da equipe da
        própria loja.
      </p>
      <h2>4. Por quanto tempo</h2>
      <p>
        Os dados ficam guardados enquanto a conta existir e pelo prazo que a lei exigir para
        registros fiscais e de pedidos. O lojista pode pedir a exclusão da conta pelo e-mail de
        contato.
      </p>
      <h2>5. Direitos do titular</h2>
      <p>
        Você pode pedir acesso, correção ou exclusão dos seus dados. Se você é cliente de uma loja,
        fale primeiro com a loja, que é a controladora; a Shopconect ajuda o lojista a atender o
        pedido.
      </p>
      <h2>6. Encarregado de dados</h2>
      <p>
        <a href={`mailto:${COMPANY.dpoEmail}`}>{COMPANY.dpoEmail}</a>
      </p>
    </LegalPage>
  ),
});
