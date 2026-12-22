import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/platform/LegalPage";
import { COMPANY } from "@/components/platform/PlatformFooter";

export const Route = createFileRoute("/lgpd-cookies")({
  head: () => ({
    meta: [
      { title: "LGPD e cookies | Shopconect" },
      { name: "description", content: "Cookies, armazenamento local e direitos pela LGPD." },
    ],
  }),
  component: () => (
    <LegalPage title="LGPD e cookies" updated="22 de dezembro de 2026">
      <h2>O que fica guardado no seu navegador</h2>
      <ul>
        <li>Sessão de login, para você continuar conectado ao painel ou à sua conta na loja.</li>
        <li>Carrinho e CEP informado, para não perder a compra ao trocar de página.</li>
        <li>Sua escolha sobre medição de visitas.</li>
        <li>Um código aleatório da visita, apagado ao fechar a aba.</li>
      </ul>
      <h2>Contagem de visitas da loja</h2>
      <p>
        Cada loja conta visitas, produtos abertos, carrinhos e origem do acesso (por exemplo,
        Instagram ou Google) para melhorar o atendimento. Também conta cliques em banners e no
        WhatsApp, categorias, buscas e a cidade aproximada da conexão. A contagem é anônima: não
        guarda nome, e-mail nem endereço IP, não acompanha você em outros sites e é apagada após 180
        dias. Quem recusa a medição no aviso da loja não é contado.
      </p>
      <h2>Medição e publicidade</h2>
      <p>
        Uma loja pode ligar Google Analytics ou Meta Pixel no painel. Quando ligados, eles só
        carregam depois que o visitante aceita no aviso da loja. A página da Shopconect não usa
        essas ferramentas.
      </p>
      <h2>Seus direitos pela LGPD</h2>
      <p>
        Acesso, correção, exclusão, portabilidade e informação sobre com quem os dados são
        compartilhados. Veja quem responde por cada dado na{" "}
        <a href="/privacidade">Política de privacidade</a>.
      </p>
      <h2>Encarregado de dados</h2>
      <p>
        <a href={`mailto:${COMPANY.dpoEmail}`}>{COMPANY.dpoEmail}</a>
      </p>
    </LegalPage>
  ),
});
