import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowUpRight, Check, Menu, Minus, Plus, X } from "lucide-react";
import { PLATFORM_NAME } from "@/lib/platformHost";
import { brl, fetchPlans, type Plan } from "@/lib/plans";
import { PlatformFooter } from "@/components/platform/PlatformFooter";
import { captureReferral, trackReferral } from "@/lib/referral";
import {
  DesktopCatalogMock,
  DesktopProductMock,
  PanelMock,
  PhoneOrderMock,
  PhoneProductMock,
} from "@/components/platform/StoreMock";

/**
 * Recursos anunciados só com prova em produção. Ligar cada um quando houver a prova combinada:
 * pagamentos = venda real confirmada por loja; clube/comparação = funcionando em qualquer loja do
 * plano; motoboy = zona real testada de ponta a ponta; transportadoras = cotação real (Entregas 2);
 * suporte no chat = teste de conexão e conversa real no Essencial e no Venda+, com o painel abrindo.
 */
export const PROVEN = {
  storePayments: false,
  loyalty: false,
  comparison: true,
  // Financeiro: em uso na Bewê (balcão, orçamento, baixa de estoque, custo e margem).
  finance: true,
  // Desempenho: visitas medidas na Bewê em produção.
  performance: true,
  // E-mail de carrinho abandonado: ligar depois do primeiro envio confirmado em produção.
  cartEmail: false,
  localDelivery: false,
  carriers: false,
  supportChat: false,
} as const;

/** Planos ativos da Central, carregados no servidor (a tabela não desloca a página). */
export const LANDING_PLANS_KEY = ["platform", "landing-plans"] as const;
const PLANS_CACHE = "shopconect:planos";
/** Planos ativos da Central. Se a busca falhar, usa os últimos dados válidos deste navegador. */
export const fetchLandingPlans = async (): Promise<Plan[]> => {
  try {
    const list = (await fetchPlans()).filter((p) => p.is_active && p.price_monthly > 0);
    if (list.length === 0) throw new Error("Nenhum plano ativo na Central.");
    if (typeof window !== "undefined") localStorage.setItem(PLANS_CACHE, JSON.stringify(list));
    return list;
  } catch (error) {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem(PLANS_CACHE);
      if (saved) return JSON.parse(saved) as Plan[];
    }
    throw error;
  }
};

const NAV = [
  { href: "#recursos", label: "Recursos" },
  { href: "#cliente", label: "Cliente" },
  { href: "#planos", label: "Planos" },
  { href: "#duvidas", label: "Dúvidas" },
];
const BEWE_URL = "https://bewe.shopconect.com.br";

/** Atraso da entrada de cada item do hero (um só assentamento, em sequência). */
const delay = (i: number) => ({ "--i": i }) as CSSProperties;

/** Case real: a loja da Bewê, no ar na plataforma. Capturas da própria loja, sem números inventados. */
const CASE_POINTS = [
  {
    t: "Catálogo por categoria",
    d: "Óculos de sol e óculos esportivos, cada um com a sua vitrine.",
  },
  {
    t: "Variações de cor",
    d: "O cliente escolhe a cor no produto e o estoque é de cada variação.",
  },
  { t: "Compra pelo celular", d: "Busca, favoritos, carrinho e conta do cliente na mesma loja." },
  { t: "Endereço próprio", d: "bewe.shopconect.com.br, com a marca e as cores da Bewê." },
];

/** Revela as seções ao rolar, uma vez. Sem script ou com "reduzir movimento", tudo já aparece. */
function useReveal() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const items = [...el.querySelectorAll<HTMLElement>("[data-reveal]")];
    // O que já está na tela fica como está; só o que está abaixo da dobra entra ao rolar.
    const below = items.filter((i) => i.getBoundingClientRect().top > window.innerHeight);
    items.filter((i) => !below.includes(i)).forEach((i) => i.classList.add("is-in"));
    el.classList.add("js-reveal");
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add("is-in");
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -10% 0px" },
    );
    below.forEach((i) => io.observe(i));
    return () => io.disconnect();
  }, []);
  return root;
}

export function PlatformLanding({ initialPlans }: { initialPlans?: Plan[] | undefined }) {
  // Link de parceiro de vendas (?ref=codigo): guarda para o cadastro da loja.
  useEffect(() => {
    const code = captureReferral();
    if (code) void trackReferral(code, "click");
  }, []);
  const plans = useQuery({
    queryKey: LANDING_PLANS_KEY,
    queryFn: fetchLandingPlans,
    ...(initialPlans ? { initialData: initialPlans } : {}),
    staleTime: 5 * 60_000,
    // Uma nova tentativa e, se falhar, o aviso com "Tentar de novo" (nunca some em silêncio).
    retry: 1,
    retryDelay: 1000,
  });
  const list = plans.data ?? [];
  const plansState = {
    loading: plans.isPending,
    // Qualquer falha sem dados guardados mostra o aviso (não espera o fim das novas tentativas).
    failed: !plans.data && (plans.isError || plans.failureCount > 0),
    retrying: plans.isFetching,
    retry: () => void plans.refetch(),
  };
  // null = ainda sem dados da Central: os textos falam do teste sem citar o número de dias.
  const trialDays = list.length ? Math.max(0, ...list.map((p) => p.trial_days)) : null;
  const root = useReveal();
  return (
    <div className="platform-ui min-h-screen font-[family-name:var(--s-font-body)]">
      <div ref={root} className="site">
        <Header />
        <main>
          <Hero trialDays={trialDays} />
          <Guarantees plans={list} trialDays={trialDays} />
          <Resources />
          <ClientCase />
          <Pricing plans={list} state={plansState} />
          <Setup plans={list} />
          <Faq plans={list} trialDays={trialDays} />
          <FinalCta trialDays={trialDays} />
        </main>
      </div>
      {/* Fora de .site: o CSS da landing para h2, p e img vence as classes do rodapé. */}
      <PlatformFooter />
    </div>
  );
}

function Header() {
  const [open, setOpen] = useState(false);
  return (
    <header className="s-nav">
      <div className="s-container s-nav__bar">
        <a href="/" aria-label={`${PLATFORM_NAME}, início`} className="s-nav__logo">
          <img
            src="/shopconect/logo-shopconect.png"
            alt={PLATFORM_NAME}
            width={1058}
            height={236}
          />
        </a>
        <nav aria-label="Principal" className="s-nav__links">
          {NAV.map((i) => (
            <a key={i.href} href={i.href}>
              {i.label}
            </a>
          ))}
        </nav>
        <div className="s-nav__actions">
          <a href="/painel" className="s-nav__login">
            Entrar
          </a>
          <a href="/criar-loja" className="s-btn s-btn--primary s-nav__cta">
            Criar minha loja
          </a>
          <button
            type="button"
            className="s-nav__toggle"
            aria-label={open ? "Fechar menu" : "Abrir menu"}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          </button>
        </div>
      </div>
      {open && (
        <nav aria-label="Menu" className="s-container s-nav__menu">
          {NAV.map((i) => (
            <a key={i.href} href={i.href} onClick={() => setOpen(false)}>
              {i.label}
            </a>
          ))}
          <a href="/criar-loja" className="s-btn s-btn--primary s-btn--block">
            Criar minha loja
          </a>
        </nav>
      )}
    </header>
  );
}

function Hero({ trialDays }: { trialDays: number | null }) {
  return (
    <section className="s-night s-hero">
      <div className="s-container s-hero__grid">
        <div className="s-hero__text">
          <h1 className="s-settle" style={delay(1)}>
            Sua loja virtual própria, sem pagar comissão por venda.
          </h1>
          <p className="s-lead s-settle" style={delay(2)}>
            Catálogo com fotos, variações e estoque, pedidos organizados num painel e endereço
            próprio. Você paga só o plano: as vendas são suas.
          </p>
          <div className="s-hero__actions s-settle" style={delay(3)}>
            <a href="/criar-loja" className="s-btn s-btn--primary">
              {trialDays === 0 ? "Criar minha loja" : "Começar teste grátis"}
              <ArrowRight size={16} aria-hidden="true" />
            </a>
            <a href="#planos" className="s-btn s-btn--ghost">
              Ver planos e preços
            </a>
          </div>
          <ul className="s-checks s-settle" style={delay(4)}>
            {[
              trialDays ? `${trialDays} dias grátis` : "Teste grátis",
              "Sem cartão no cadastro",
              "Cancele quando quiser",
            ].map((t) => (
              <li key={t}>
                <Check size={16} aria-hidden="true" />
                {t}
              </li>
            ))}
          </ul>
        </div>
        {/* Uma loja de exemplo no computador e no celular (montada em HTML, dados fictícios). */}
        <figure className="s-stage" aria-label="Exemplo de loja na Shopconect">
          <div
            className="s-screen s-stage__desk s-settle"
            style={delay(2)}
            data-slot="hero-desktop"
            data-kind="product"
          >
            <DesktopCatalogMock />
          </div>
          <div
            className="s-screen s-stage__phone s-settle"
            style={delay(5)}
            data-slot="hero-phone"
            data-kind="product"
          >
            <PhoneProductMock />
          </div>
          <figcaption>Exemplo de loja, no computador e no celular.</figcaption>
        </figure>
      </div>
    </section>
  );
}

/** Faixa de garantias logo após o Hero, com o resumo dos planos ao lado (nada novo). */
function Guarantees({ plans, trialDays }: { plans: Plan[]; trialDays: number | null }) {
  const featured = featuredId(plans);
  const items = [
    { k: "0%", d: "de comissão sobre as vendas" },
    { k: "Sem fidelidade", d: "cancele quando quiser, sem multa" },
    { k: trialDays ? `${trialDays} dias` : "Teste grátis", d: "grátis, sem cartão no cadastro" },
  ];
  return (
    <section className="s-night s-band">
      <div className="s-container s-band__grid">
        <dl className="s-figures">
          {items.map((i) => (
            <div key={i.d}>
              <dt>{i.k}</dt>
              <dd>{i.d}</dd>
            </div>
          ))}
        </dl>
        <aside className="s-summary" aria-label="Resumo dos planos">
          <p className="s-summary__title">Planos mensais</p>
          {plans.length > 0 ? (
            <ul>
              {plans.map((p) => (
                <li key={p.id}>
                  <div>
                    <p className="s-summary__name">
                      {p.name}
                      {p.id === featured && <span className="s-summary__tag">mais completo</span>}
                    </p>
                    <p className="s-summary__meta">
                      {p.max_products ? `Até ${p.max_products} produtos` : "Produtos sem limite"}
                      {p.allow_templates ? ", 3 templates" : ""}
                      {PROVEN.finance && p.allow_finance ? ", Financeiro" : ""}
                      {PROVEN.performance
                        ? p.allow_full_performance
                          ? " e desempenho completo"
                          : " e desempenho básico"
                        : ""}
                    </p>
                  </div>
                  <p className="s-summary__price">
                    <strong>{brl(p.price_monthly)}</strong>
                    <span>/mês</span>
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="s-summary__empty">Os valores dos planos estão na tabela abaixo.</p>
          )}
          <dl>
            <div>
              <dt>Taxa sobre as vendas</dt>
              <dd>Nenhuma</dd>
            </div>
            <div>
              <dt>Fidelidade</dt>
              <dd>Nenhuma</dd>
            </div>
          </dl>
          <a href="#planos" className="s-summary__link">
            Comparar os planos
          </a>
        </aside>
      </div>
    </section>
  );
}

const GROUPS: { title: string; lead: string; items: string[] }[] = [
  {
    title: "Vender",
    lead: "O cliente encontra o produto, escolhe a variação e fecha o pedido na sua loja.",
    items: [
      "Catálogo com fotos, variações e estoque",
      "Busca, categorias e favoritos",
      "Cupons de desconto",
      ...(PROVEN.comparison ? ["Comparação de produtos lado a lado (Venda+)"] : []),
      ...(PROVEN.storePayments ? ["Pix e cartão pela conta do lojista"] : []),
    ],
  },
  {
    title: "Atender",
    lead: "O cliente vê como recebe o pedido antes de pagar e acompanha cada etapa.",
    items: [
      "Retirada na loja, com aviso de pedido pronto",
      "Pedidos e clientes num lugar só",
      "Conta do cliente com o histórico de pedidos",
      ...(PROVEN.localDelivery ? ["Entrega própria por CEP"] : []),
      ...(PROVEN.carriers ? ["Correios e Loggi com cotação automática"] : []),
    ],
  },
  {
    title: "Gerir",
    lead: "Tudo num painel só, no computador ou no celular.",
    items: [
      "Logo, cores e banners da loja",
      "Três templates de vitrine",
      "Endereço .shopconect.com.br ou domínio próprio",
      ...(PROVEN.performance
        ? [
            "Desempenho: visitas, etapas da compra e produtos mais vistos",
            "Desempenho completo: campanhas, cidades, cliques e buscas (Venda+)",
          ]
        : []),
      ...(PROVEN.finance
        ? ["Financeiro: vendas no balcão, orçamentos, custo e margem (Venda+)"]
        : []),
      ...(PROVEN.cartEmail
        ? ["E-mail automático para quem deixou itens no carrinho (Venda+)"]
        : []),
    ],
  },
];

/** A tela de cada aba: a loja de exemplo e o painel, montados em HTML (dados fictícios). */
const GROUP_MEDIA: Record<string, { screen: ReactNode; phone: boolean; caption: string }> = {
  Vender: {
    screen: <DesktopProductMock />,
    phone: false,
    caption: "Exemplo: produto com variação, cupom e carrinho.",
  },
  Atender: {
    screen: <PhoneOrderMock />,
    phone: true,
    caption: "Exemplo: o cliente acompanha o pedido até a retirada.",
  },
  Gerir: {
    screen: <PanelMock />,
    phone: false,
    caption: "Exemplo: logo, cores, template e endereço no painel.",
  },
};

function Resources() {
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  // Setas trocam de aba, como em qualquer lista de abas.
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (active + step + GROUPS.length) % GROUPS.length;
    setActive(next);
    tabs.current[next]?.focus();
  };
  return (
    <section id="recursos" className="s-section">
      <div className="s-container" data-reveal>
        <div className="s-head">
          <h2>Do cadastro do produto ao pedido entregue.</h2>
        </div>
        <div className="s-tabs" role="tablist" aria-label="Recursos" onKeyDown={onKey}>
          {GROUPS.map((g, i) => (
            <button
              key={g.title}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`recurso-tab-${i}`}
              aria-controls={`recurso-painel-${i}`}
              aria-selected={i === active}
              tabIndex={i === active ? 0 : -1}
              className="s-tab"
              onClick={() => setActive(i)}
            >
              {g.title}
            </button>
          ))}
        </div>
        {GROUPS.map((g, i) => {
          const m = GROUP_MEDIA[g.title];
          return (
            <div
              key={g.title}
              role="tabpanel"
              id={`recurso-painel-${i}`}
              aria-labelledby={`recurso-tab-${i}`}
              hidden={i !== active}
              className="s-panel"
            >
              <div>
                <h3>{g.lead}</h3>
                <ul>
                  {g.items.map((t) => (
                    <li key={t}>
                      <Check size={16} aria-hidden="true" />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
              {m && (
                <figure className="s-panel__media">
                  <div
                    className={`s-frame s-frame--wide ${m.phone ? "s-phone-well" : "s-frame--mock"}`}
                    data-slot={`recurso-${i}`}
                    data-kind="product"
                  >
                    {m.phone ? <div className="s-phone-well__screen">{m.screen}</div> : m.screen}
                  </div>
                  <figcaption>{m.caption}</figcaption>
                </figure>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function ClientCase() {
  return (
    <section id="cliente" className="s-section s-section--well">
      <div className="s-container">
        <div className="s-case__head" data-reveal>
          <div className="s-head s-head--flush">
            <h2>Bewê Acessórios: loja própria de óculos, no ar na Shopconect.</h2>
            <p className="s-lead">
              A Bewê vende óculos e acessórios com loja própria, catálogo organizado e compra pelo
              celular, sem comissão sobre as vendas.
            </p>
          </div>
          <a href={BEWE_URL} target="_blank" rel="noreferrer" className="s-btn s-btn--ink">
            Visitar a loja da Bewê
            <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </div>
        <figure className="s-case__show" data-reveal>
          <div className="s-frame s-frame--wide" data-slot="case-desktop" data-kind="product">
            <img
              src="/clientes/bewe-desktop.webp"
              alt="Página inicial da loja Bewê Acessórios no computador"
              width={1920}
              height={1200}
              loading="lazy"
            />
          </div>
          <div className="s-case__phone" data-slot="case-phone" data-kind="product">
            <img
              src="/clientes/bewe-celular.webp"
              alt="A mesma loja da Bewê no celular"
              width={780}
              height={1688}
              loading="lazy"
            />
          </div>
          <figcaption>
            Case real, cliente Shopconect: capturas da loja em bewe.shopconect.com.br.
          </figcaption>
        </figure>
        <dl className="s-points" data-reveal>
          {CASE_POINTS.map((p) => (
            <div key={p.t}>
              <dt>{p.t}</dt>
              <dd>{p.d}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

type Row = { label: string; value: (p: Plan) => string | boolean };
export const ROWS: Row[] = [
  { label: "Mensalidade", value: (p) => `${brl(p.price_monthly)}/mês` },
  { label: "Produtos", value: (p) => (p.max_products ? `até ${p.max_products}` : "sem limite") },
  {
    label: "Templates da vitrine",
    value: (p) => (p.allow_templates ? "Clássico, Moderno e Minimalista" : "Clássico"),
  },
  ...(PROVEN.comparison
    ? [{ label: "Comparação de produtos", value: (p: Plan) => p.allow_comparison }]
    : []),
  ...(PROVEN.loyalty ? [{ label: "Clube de pontos", value: (p: Plan) => p.allow_loyalty }] : []),
  ...(PROVEN.finance
    ? [{ label: "Financeiro: balcão, custo e margem", value: (p: Plan) => p.allow_finance }]
    : []),
  ...(PROVEN.performance
    ? [
        {
          label: "Desempenho da loja",
          value: (p: Plan) =>
            p.allow_full_performance
              ? "Completo: campanhas, cidades, cliques e buscas"
              : "Básico: visitas, etapas e produtos",
        },
      ]
    : []),
  ...(PROVEN.cartEmail
    ? [{ label: "E-mail de carrinho abandonado", value: (p: Plan) => p.allow_cart_email }]
    : []),
  ...(PROVEN.supportChat
    ? [
        { label: "Suporte com IA no chat", value: (p: Plan) => p.support_ai },
        { label: "Suporte humano no chat", value: (p: Plan) => p.support_human_chat },
      ]
    : []),
  { label: "Endereço .shopconect.com.br", value: () => true },
  { label: "Domínio próprio", value: () => true },
  {
    label: "Implantação assistida (opcional)",
    value: (p) => (p.setup_fee > 0 ? `${brl(p.setup_fee)}, até 2x no cartão` : false),
  },
  {
    label: "Teste grátis",
    value: (p) => (p.trial_days > 0 ? `${p.trial_days} dias, sem cartão` : false),
  },
  { label: "Cancelamento", value: () => "Quando quiser, sem multa" },
];

function Cell({ v }: { v: string | boolean }) {
  if (v === true) return <Check size={18} className="s-yes" aria-label="Incluído" role="img" />;
  if (v === false) return <Minus size={18} className="s-no" aria-label="Não incluído" role="img" />;
  return <span>{v}</span>;
}

type PlansState = { loading: boolean; failed: boolean; retrying: boolean; retry: () => void };

/** O plano em destaque: o mais completo (maior mensalidade). */
const featuredId = (plans: Plan[]) =>
  plans.reduce<Plan | null>((a, p) => (!a || p.price_monthly > a.price_monthly ? p : a), null)?.id;

function Pricing({ plans, state }: { plans: Plan[]; state: PlansState }) {
  const featured = featuredId(plans);
  const fc = (p: Plan) => (p.id === featured ? "is-featured" : undefined);
  return (
    <section id="planos" className="s-section">
      <div className="s-container">
        <div className="s-head" data-reveal>
          <h2>Preços simples, sem letra miúda.</h2>
          <p className="s-lead">
            Sem fidelidade e sem porcentagem sobre as suas vendas. Troque de plano quando precisar.
          </p>
        </div>
        {plans.length === 0 ? (
          <div className="s-plans-state">
            {state.failed ? (
              <>
                <strong>Não conseguimos carregar os planos agora.</strong>
                <p>
                  Verifique a sua conexão e tente de novo, ou fale com suporte@shopconect.com.br.
                </p>
                <button
                  type="button"
                  onClick={state.retry}
                  disabled={state.retrying}
                  className="s-btn s-btn--ink"
                >
                  {state.retrying ? "Tentando…" : "Tentar de novo"}
                </button>
              </>
            ) : (
              <p role="status">Carregando os planos…</p>
            )}
          </div>
        ) : (
          <>
            {/* Celular: um cartão por plano, com o comparativo completo em cada um. */}
            <div className="s-plan-cards">
              {plans.map((p) => (
                <article
                  key={p.id}
                  className={`s-plan-card ${p.id === featured ? "s-plan-card--featured" : ""}`}
                >
                  <h3>{p.name}</h3>
                  {p.id === featured && <p className="s-tag">Mais completo</p>}
                  <p className="s-plan-card__price">
                    {brl(p.price_monthly)}
                    <span>/mês</span>
                  </p>
                  <dl>
                    {ROWS.slice(1).map((r) => (
                      <div key={r.label}>
                        <dt>{r.label}</dt>
                        <dd>
                          <Cell v={r.value(p)} />
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <PlanCta plan={p} featured={p.id === featured} />
                </article>
              ))}
            </div>
            {/* Computador: tabela lado a lado. */}
            <table className="s-table">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="sr-only">Recurso</span>
                  </th>
                  {plans.map((p) => (
                    <th key={p.id} scope="col" className={fc(p)}>
                      {p.id === featured && <span className="s-tag">Mais completo</span>}
                      <span className="s-table__name">{p.name}</span>
                      {p.description && <span className="s-table__desc">{p.description}</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ROWS.map((r) => (
                  <tr key={r.label}>
                    <th scope="row">{r.label}</th>
                    {plans.map((p) => (
                      <td key={p.id} className={fc(p)}>
                        <Cell v={r.value(p)} />
                      </td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <td />
                  {plans.map((p) => (
                    <td key={p.id} className={fc(p)}>
                      <PlanCta plan={p} featured={p.id === featured} />
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </>
        )}
      </div>
    </section>
  );
}

function PlanCta({ plan, featured }: { plan: Plan; featured: boolean }) {
  return (
    <a
      href="/criar-loja"
      aria-label={`Começar com o plano ${plan.name}`}
      className={`s-btn s-btn--block ${featured ? "s-btn--primary" : "s-btn--ghost"}`}
    >
      Começar com o {plan.name}
    </a>
  );
}

function Setup({ plans }: { plans: Plan[] }) {
  const fee = plans.find((p) => p.setup_fee > 0)?.setup_fee;
  return (
    <section id="implantacao" className="s-section s-section--well">
      <div className="s-container s-split">
        <figure className="s-split__media" data-reveal>
          <div className="s-frame" data-slot="implantacao">
            <img
              src="/shopconect/pessoas/celular-no-escritorio.webp"
              alt="Mão segurando um celular sobre um caderno de anotações, ao lado do notebook"
              width={1600}
              height={1068}
              loading="lazy"
            />
          </div>
        </figure>
        <div data-reveal>
          <h2>Implantação assistida</h2>
          <p className="s-lead s-split__lead">
            Opcional. A equipe monta a loja com você para ela já abrir pronta para vender.
          </p>
          <dl className="s-facts">
            <div>
              <dt>Valor</dt>
              <dd className="s-facts__price">{fee ? brl(fee) : "Na tabela de planos"}</dd>
              <dd className="s-facts__note">pagamento único, em até 2x no cartão</dd>
            </div>
            <div>
              <dt>O que inclui</dt>
              <dd>
                Configuração da loja, ajuda no cadastro dos produtos e orientação para conectar o
                domínio.
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </section>
  );
}

function Faq({ plans, trialDays }: { plans: Plan[]; trialDays: number | null }) {
  const limits = plans
    .map((p) => `${p.name}: ${p.max_products ? `até ${p.max_products} produtos` : "sem limite"}`)
    .join("; ");
  const items: { q: string; a: string }[] = [
    {
      q: "Preciso de CNPJ?",
      a: "Não. Você assina a Shopconect com CPF ou CNPJ. Para receber pagamentos, vale a regra do provedor de pagamento que você usar.",
    },
    {
      q: "Quais são as taxas e os prazos dos pagamentos?",
      a: "São os do provedor de pagamento da sua conta. A Shopconect não cobra porcentagem sobre as vendas: você paga só o plano e, se quiser, a implantação.",
    },
    {
      q: "Consigo entregar para fora da minha cidade?",
      a: PROVEN.carriers
        ? "Sim. A loja calcula o frete das transportadoras pelo CEP do cliente."
        : "Hoje a opção de entrega disponível para todas as lojas é a retirada na loja. O cálculo de frete por transportadora está em construção.",
    },
    {
      q: "Como funciona o teste grátis?",
      a:
        trialDays === null || trialDays > 0
          ? `São ${trialDays ?? "alguns"} dias, sem cartão no cadastro. Ao fim do teste, a loja precisa de um plano ativo para continuar no ar; os produtos cadastrados ficam guardados.`
          : "O plano começa no cadastro.",
    },
    { q: "Posso cancelar quando quiser?", a: "Sim, sem multa e sem fidelidade." },
    { q: "Como é o suporte?", a: "Pelo e-mail suporte@shopconect.com.br e pelo WhatsApp." },
    {
      q: "Já vendo em outra plataforma. Dá para migrar?",
      a: "Ainda não há importação automática de outra plataforma. Na implantação assistida, a equipe ajuda a cadastrar os seus produtos.",
    },
    ...(limits ? [{ q: "Quantos produtos posso cadastrar?", a: `${limits}.` }] : []),
  ];
  return (
    <section id="duvidas" className="s-section">
      <div className="s-container s-faq">
        <h2 data-reveal>Perguntas frequentes</h2>
        <div className="s-faq__list" data-reveal>
          {items.map((i) => (
            <details key={i.q}>
              <summary>
                {i.q}
                <Plus size={20} aria-hidden="true" />
              </summary>
              <p>{i.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function FinalCta({ trialDays }: { trialDays: number | null }) {
  return (
    <section className="s-night s-close">
      <div className="s-container s-close__row">
        <div>
          <h2>Monte sua loja no seu ritmo.</h2>
          {(trialDays === null || trialDays > 0) && (
            <p>{trialDays ? `${trialDays} dias grátis` : "Teste grátis"}, sem cartão.</p>
          )}
        </div>
        <a href="/criar-loja" className="s-btn s-btn--primary">
          Criar minha loja <ArrowRight size={16} aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
