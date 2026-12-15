import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, Menu, Minus, X } from "lucide-react";
import { PLATFORM_NAME } from "@/lib/platformHost";
import { brl, fetchPlans, type Plan } from "@/lib/plans";
import { PlatformFooter } from "@/components/platform/PlatformFooter";
import { captureReferral, trackReferral } from "@/lib/referral";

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

function ClientCase() {
  return (
    <section id="cliente" className="scroll-mt-16 border-b border-slate-200 bg-slate-50">
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-20 md:grid-cols-12">
        <div className="md:col-span-5">
          <span className="inline-flex items-center rounded-full bg-[#0a7d57]/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.1em] text-[#0a7d57]">
            Case real · cliente Shopconect
          </span>
          <h2 className="mt-4 text-[28px] font-bold leading-tight tracking-tight md:text-[34px]">
            Bewê Acessórios: loja própria de óculos, no ar na Shopconect.
          </h2>
          <p className="mt-4 text-[17px] text-slate-600">
            A Bewê vende óculos e acessórios com loja própria, catálogo organizado e compra pelo
            celular, sem comissão sobre as vendas.
          </p>
          <dl className="mt-8 grid gap-5 rounded-lg border border-slate-200 bg-white p-6 sm:grid-cols-2">
            {CASE_POINTS.map((p) => (
              <div key={p.t}>
                <dt className="font-semibold">{p.t}</dt>
                <dd className="mt-1 text-[15px] text-slate-600">{p.d}</dd>
              </div>
            ))}
          </dl>
          <a
            href={BEWE_URL}
            target="_blank"
            rel="noreferrer"
            className="mt-8 inline-flex h-11 items-center gap-2 rounded-md border border-[#0b1220] px-5 text-[15px] font-semibold hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0a7d57]"
          >
            Visitar a loja da Bewê
            <span aria-hidden="true">↗</span>
          </a>
        </div>
        <figure className="relative md:col-span-7">
          <img
            src="/clientes/bewe-desktop.webp"
            alt="Página inicial da loja Bewê Acessórios no computador"
            width={1920}
            height={1200}
            loading="lazy"
            className="hidden w-full rounded-lg border border-slate-200 bg-white shadow-sm sm:block"
          />
          <img
            src="/clientes/bewe-celular.webp"
            alt="A mesma loja da Bewê no celular"
            width={780}
            height={1688}
            loading="lazy"
            className="mx-auto block w-[62%] rounded-xl border-4 border-[#0b1220] bg-white shadow-md sm:absolute sm:-bottom-8 sm:right-4 sm:w-[24%]"
          />
          <figcaption className="mt-3 text-sm text-slate-500 sm:mt-12">
            Capturas da loja real em bewe.shopconect.com.br.
          </figcaption>
        </figure>
      </div>
    </section>
  );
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
  return (
    <div className="platform-ui min-h-screen bg-white text-[#0b1220] antialiased">
      <Header />
      <main>
        <Hero plans={list} trialDays={trialDays} />
        <Guarantees trialDays={trialDays} />
        <Resources />
        <ClientCase />
        <Pricing plans={list} state={plansState} />
        <Setup plans={list} />
        <Faq plans={list} trialDays={trialDays} />
        <FinalCta trialDays={trialDays} />
      </main>
      <PlatformFooter />
    </div>
  );
}

/** Rótulo pequeno acima do título de seção, para dar ritmo editorial e indicar o assunto antes do H2. */
function Eyebrow({ children }: { children: string }) {
  return (
    <p className="text-sm font-semibold uppercase tracking-[0.12em] text-[#0a7d57]">{children}</p>
  );
}

function PrimaryButton() {
  return (
    <a
      href="/criar-loja"
      className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-[#1fcf96] px-5 text-[15px] font-semibold text-[#0b1220] transition-colors hover:bg-[#19b884]"
    >
      Criar minha loja <ArrowRight className="size-4" aria-hidden="true" />
    </a>
  );
}

function Header() {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0b1220] text-white">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
        <a href="/" aria-label={`${PLATFORM_NAME}, início`} className="shrink-0">
          <img
            src="/shopconect/logo-shopconect.png"
            alt={PLATFORM_NAME}
            width={1058}
            height={236}
            className="h-7 w-auto"
          />
        </a>
        <nav aria-label="Principal" className="hidden items-center gap-7 md:flex">
          {NAV.map((i) => (
            <a key={i.href} href={i.href} className="text-sm text-slate-300 hover:text-white">
              {i.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <a href="/painel" className="px-2 text-sm font-medium text-white hover:underline">
            Entrar
          </a>
          <a
            href="/criar-loja"
            className="hidden h-9 items-center rounded-md bg-[#1fcf96] px-4 text-sm font-semibold text-[#0b1220] hover:bg-[#19b884] sm:inline-flex"
          >
            Criar minha loja
          </a>
          <button
            type="button"
            className="grid size-9 place-items-center md:hidden"
            aria-label={open ? "Fechar menu" : "Abrir menu"}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>
      {open && (
        <nav aria-label="Menu" className="border-t border-white/10 px-5 py-2 md:hidden">
          {NAV.map((i) => (
            <a
              key={i.href}
              href={i.href}
              onClick={() => setOpen(false)}
              className="block py-2.5 text-[15px] text-slate-200"
            >
              {i.label}
            </a>
          ))}
          <a
            href="/criar-loja"
            className="my-2 flex h-11 items-center justify-center rounded-md bg-[#1fcf96] font-semibold text-[#0b1220]"
          >
            Criar minha loja
          </a>
        </nav>
      )}
    </header>
  );
}

function Hero({ plans, trialDays }: { plans: Plan[]; trialDays: number | null }) {
  const featured = featuredId(plans);
  return (
    <section className="relative overflow-hidden bg-[#0b1220] text-white">
      {/* Glows decorativos: só cor e desfoque, sem imagem de banco. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-40 -top-40 size-[520px] rounded-full bg-[#1fcf96] opacity-[0.14] blur-[120px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-56 -left-32 size-[460px] rounded-full bg-[#3c4ad6] opacity-[0.16] blur-[120px]"
      />
      <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-12 md:grid-cols-12 md:pb-32 md:pt-20">
        <div className="md:col-span-7">
          <p className="text-sm font-semibold text-[#1fcf96]">Plataforma de lojas virtuais</p>
          <h1 className="mt-4 text-[36px] font-bold leading-[1.05] tracking-tight md:text-[58px]">
            Sua loja virtual própria, sem pagar comissão por venda.
          </h1>
          <p className="mt-6 max-w-xl text-[17px] leading-relaxed text-slate-300 md:text-lg">
            Catálogo com fotos, variações e estoque, pedidos organizados num painel e endereço
            próprio. Você paga só o plano: as vendas são suas.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <a
              href="/criar-loja"
              className="inline-flex h-12 items-center justify-center gap-2 rounded-md bg-[#1fcf96] px-6 text-[15px] font-semibold text-[#0b1220] transition-colors hover:bg-[#19b884]"
            >
              {trialDays === 0 ? "Criar minha loja" : "Começar teste grátis"}
              <ArrowRight className="size-4" aria-hidden="true" />
            </a>
            <a
              href="#planos"
              className="inline-flex h-12 items-center justify-center rounded-md border border-white/30 px-6 text-[15px] font-semibold text-white transition-colors hover:bg-white/10"
            >
              Ver planos e preços
            </a>
          </div>
          <ul className="mt-8 flex flex-col gap-2 text-sm text-slate-300 sm:flex-row sm:gap-6">
            {[
              trialDays ? `${trialDays} dias grátis` : "Teste grátis",
              "Sem cartão no cadastro",
              "Cancele quando quiser",
            ].map((t) => (
              <li key={t} className="flex items-center gap-2">
                <Check className="size-4 text-[#1fcf96]" aria-hidden="true" />
                {t}
              </li>
            ))}
          </ul>
        </div>
        <aside className="relative md:col-span-5 md:pt-6" aria-label="Resumo dos planos">
          {/* Vitrine real de uma loja Shopconect (Bewê), atrás do card de planos — não é mockup genérico. */}
          <div className="pointer-events-none absolute -right-4 -top-10 hidden w-[92%] -rotate-2 overflow-hidden rounded-xl border border-white/10 shadow-[0_30px_60px_-20px_rgba(0,0,0,.6)] md:block">
            <img
              src="/clientes/bewe-desktop.webp"
              alt=""
              width={1920}
              height={1200}
              className="block w-full opacity-90"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0b1220] via-transparent to-transparent" />
          </div>
          <div className="relative rounded-lg bg-white p-6 text-[#0b1220] shadow-[0_24px_48px_-16px_rgba(0,0,0,.45)] md:p-7 md:ml-6 md:mt-24">
            <p className="text-sm font-semibold text-slate-600">Planos mensais</p>
            {plans.length > 0 ? (
              <ul className="mt-4 divide-y divide-slate-200 border-y border-slate-200">
                {plans.map((p) => (
                  <li key={p.id} className="flex items-baseline justify-between gap-4 py-4">
                    <div>
                      <p className="font-semibold">
                        {p.name}
                        {p.id === featured && (
                          <span className="ml-2 text-xs font-semibold text-[#0a7d57]">
                            mais completo
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 text-sm text-slate-600">
                        {p.max_products ? `Até ${p.max_products} produtos` : "Produtos sem limite"}
                        {p.allow_templates ? " · 3 templates" : ""}
                      </p>
                    </div>
                    <p className="shrink-0 text-right">
                      <span className="text-xl font-bold tabular-nums">{brl(p.price_monthly)}</span>
                      <span className="text-sm text-slate-600">/mês</span>
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 border-y border-slate-200 py-6 text-sm text-slate-600">
                Os valores dos planos estão na tabela abaixo.
              </p>
            )}
            <dl className="mt-5 grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-slate-600">Taxa sobre as vendas</dt>
                <dd className="mt-0.5 font-semibold">Nenhuma</dd>
              </div>
              <div>
                <dt className="text-slate-600">Fidelidade</dt>
                <dd className="mt-0.5 font-semibold">Nenhuma</dd>
              </div>
            </dl>
            <a
              href="#planos"
              className="mt-6 inline-flex text-sm font-semibold text-[#0a7d57] underline-offset-4 hover:underline"
            >
              Comparar os planos
            </a>
          </div>
          <p className="relative mt-3 hidden text-xs text-slate-400 md:ml-6 md:block">
            Ao fundo: a loja real da Bewê, cliente Shopconect.
          </p>
        </aside>
      </div>
    </section>
  );
}
/** Faixa de garantias logo após o Hero: repete em destaque só o que já é dito ali (nada novo). */
function Guarantees({ trialDays }: { trialDays: number | null }) {
  const items = [
    { k: "0%", d: "de comissão sobre as vendas" },
    { k: "Sem fidelidade", d: "cancele quando quiser, sem multa" },
    { k: trialDays ? `${trialDays} dias` : "Teste grátis", d: "grátis, sem cartão no cadastro" },
  ];
  return (
    <section className="relative overflow-hidden bg-[#0b1220]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-0 h-full w-[700px] -translate-x-1/2 bg-[#1fcf96] opacity-[0.07] blur-[100px]"
      />
      <div className="relative mx-auto grid max-w-6xl gap-10 px-5 py-14 sm:grid-cols-3 sm:divide-x sm:divide-white/10">
        {items.map((i) => (
          <div key={i.d} className="sm:px-8 sm:first:pl-0 sm:last:pr-0">
            <p className="text-3xl font-bold tracking-tight text-[#1fcf96] sm:text-[34px]">{i.k}</p>
            <p className="mt-1 text-[15px] text-slate-300">{i.d}</p>
          </div>
        ))}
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
    ],
  },
];

function Resources() {
  return (
    <section id="recursos" className="scroll-mt-16 border-b border-slate-200">
      <div className="mx-auto max-w-6xl px-5 py-16 md:py-20">
        <Eyebrow>Recursos</Eyebrow>
        <h2 className="mt-2 max-w-2xl text-[28px] font-bold leading-tight tracking-tight md:text-[34px]">
          Do cadastro do produto ao pedido entregue.
        </h2>
        <div className="mt-10 grid border-t border-slate-200 md:grid-cols-3">
          {GROUPS.map((g, i) => (
            <div
              key={g.title}
              className={`py-7 md:px-7 ${i > 0 ? "border-t border-slate-200 md:border-l md:border-t-0" : "md:pl-0"}`}
            >
              <h3 className="text-sm font-semibold uppercase tracking-[0.12em] text-[#0a7d57]">
                {g.title}
              </h3>
              <p className="mt-3 text-[17px] font-medium leading-snug">{g.lead}</p>
              <ul className="mt-5 space-y-2.5 text-[15px] text-slate-700">
                {g.items.map((t) => (
                  <li key={t} className="flex gap-2.5">
                    <Check className="mt-0.5 size-4 shrink-0 text-[#0a7d57]" aria-hidden="true" />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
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
  if (v === true)
    return <Check className="size-4 text-[#0a7d57]" aria-label="Incluído" role="img" />;
  if (v === false)
    return <Minus className="size-4 text-slate-400" aria-label="Não incluído" role="img" />;
  return <span>{v}</span>;
}

type PlansState = { loading: boolean; failed: boolean; retrying: boolean; retry: () => void };

/** O plano em destaque: o mais completo (maior mensalidade). */
const featuredId = (plans: Plan[]) =>
  plans.reduce<Plan | null>((a, p) => (!a || p.price_monthly > a.price_monthly ? p : a), null)?.id;

function Pricing({ plans, state }: { plans: Plan[]; state: PlansState }) {
  const featured = featuredId(plans);
  return (
    <section id="planos" className="scroll-mt-16 border-b border-slate-200 bg-slate-50">
      <div className="mx-auto max-w-6xl px-5 py-16 md:py-20">
        <Eyebrow>Planos</Eyebrow>
        <h2 className="mt-2 text-[28px] font-bold leading-tight tracking-tight md:text-[34px]">
          Preços simples, sem letra miúda.
        </h2>
        <p className="mt-3 max-w-2xl text-slate-600">
          Sem fidelidade e sem porcentagem sobre as suas vendas. Troque de plano quando precisar.
        </p>
        {plans.length === 0 ? (
          <div className="mt-10 flex min-h-[360px] flex-col items-start justify-center rounded-md border border-slate-300 bg-white p-8">
            {state.failed ? (
              <>
                <p className="text-lg font-semibold">Não conseguimos carregar os planos agora.</p>
                <p className="mt-2 text-slate-600">
                  Verifique a sua conexão e tente de novo, ou fale com suporte@shopconect.com.br.
                </p>
                <button
                  type="button"
                  onClick={state.retry}
                  disabled={state.retrying}
                  className="mt-6 inline-flex h-11 items-center rounded-md bg-[#0b1220] px-5 font-semibold text-white"
                >
                  {state.retrying ? "Tentando…" : "Tentar de novo"}
                </button>
              </>
            ) : (
              <p className="text-slate-600" role="status">
                Carregando os planos…
              </p>
            )}
          </div>
        ) : (
          <>
            {/* Celular: um cartão por plano, com o comparativo completo em cada um. */}
            <div className="mt-10 grid gap-5 md:hidden">
              {plans.map((p) => (
                <article
                  key={p.id}
                  className={`rounded-md border bg-white p-5 ${p.id === featured ? "border-2 border-[#0b1220]" : "border-slate-300"}`}
                >
                  {p.id === featured && (
                    <p className="mb-2 inline-flex rounded-full bg-[#0b1220] px-3 py-1 text-xs font-semibold uppercase tracking-wide text-[#1fcf96]">
                      Mais completo
                    </p>
                  )}
                  <h3 className="mt-1 text-xl font-bold">{p.name}</h3>
                  <p className="mt-1 text-2xl font-bold tabular-nums">
                    {brl(p.price_monthly)}
                    <span className="text-base font-normal text-slate-600">/mês</span>
                  </p>
                  <dl className="mt-4 divide-y divide-slate-200 border-t border-slate-200 text-[15px]">
                    {ROWS.slice(1).map((r) => (
                      <div key={r.label} className="flex items-center justify-between gap-4 py-2.5">
                        <dt className="text-slate-600">{r.label}</dt>
                        <dd className="text-right font-medium">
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
            <table className="mt-10 hidden w-full border-collapse text-left text-[15px] md:table">
              <thead>
                <tr>
                  <th scope="col" className="w-2/5 border-b-2 border-[#0b1220] py-4 pr-4">
                    <span className="sr-only">Recurso</span>
                  </th>
                  {plans.map((p) => (
                    <th
                      key={p.id}
                      scope="col"
                      className={`border-b-2 border-[#0b1220] px-5 py-4 align-bottom ${p.id === featured ? "border-x-2 border-t-2 bg-white" : ""}`}
                    >
                      {p.id === featured && (
                        <span className="mb-2 inline-flex rounded-full bg-[#0b1220] px-3 py-1 text-xs font-semibold uppercase tracking-wide text-[#1fcf96]">
                          Mais completo
                        </span>
                      )}
                      <span className="block text-lg font-bold">{p.name}</span>
                      {p.description && (
                        <span className="mt-1 block text-sm font-normal leading-snug text-slate-600">
                          {p.description}
                        </span>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ROWS.map((r) => (
                  <tr key={r.label} className="border-b border-slate-200">
                    <th scope="row" className="py-3.5 pr-4 font-normal text-slate-600">
                      {r.label}
                    </th>
                    {plans.map((p) => (
                      <td
                        key={p.id}
                        className={`px-5 py-3.5 font-medium tabular-nums ${p.id === featured ? "border-x-2 border-[#0b1220] bg-white" : ""}`}
                      >
                        <Cell v={r.value(p)} />
                      </td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <td />
                  {plans.map((p) => (
                    <td
                      key={p.id}
                      className={`px-5 pb-6 pt-2 ${p.id === featured ? "border-x-2 border-b-2 border-[#0b1220] bg-white" : ""}`}
                    >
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
      className={`mt-5 inline-flex h-11 w-full items-center justify-center rounded-md px-4 text-sm font-semibold ${
        featured
          ? "bg-[#1fcf96] text-[#0b1220] hover:bg-[#19b884]"
          : "border border-[#0b1220] text-[#0b1220] hover:bg-slate-100"
      }`}
    >
      Começar com o {plan.name}
    </a>
  );
}

function Setup({ plans }: { plans: Plan[] }) {
  const fee = plans.find((p) => p.setup_fee > 0)?.setup_fee;
  return (
    <section id="implantacao" className="scroll-mt-16 border-b border-slate-200">
      <div className="mx-auto grid max-w-6xl gap-8 px-5 py-16 md:grid-cols-12">
        <div className="md:col-span-5">
          <Eyebrow>Implantação</Eyebrow>
          <h2 className="mt-2 text-[28px] font-bold leading-tight tracking-tight">
            Implantação assistida
          </h2>
          <p className="mt-3 text-[17px] text-slate-600">
            Opcional. A equipe monta a loja com você para ela já abrir pronta para vender.
          </p>
        </div>
        <dl className="grid gap-x-8 gap-y-5 text-[15px] md:col-span-7 md:grid-cols-2">
          <div className="border-t border-slate-200 pt-4">
            <dt className="text-slate-500">Valor</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums">
              {fee ? brl(fee) : "Na tabela de planos"}
            </dd>
            <dd className="text-sm text-slate-600">pagamento único, em até 2x no cartão</dd>
          </div>
          <div className="border-t border-slate-200 pt-4">
            <dt className="text-slate-500">O que inclui</dt>
            <dd className="mt-1 text-slate-700">
              Configuração da loja, ajuda no cadastro dos produtos e orientação para conectar o
              domínio.
            </dd>
          </div>
        </dl>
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
    <section id="duvidas" className="scroll-mt-16 border-b border-slate-200">
      <div className="mx-auto grid max-w-6xl gap-8 px-5 py-16 md:grid-cols-12 md:py-20">
        <div className="md:col-span-4">
          <Eyebrow>Dúvidas</Eyebrow>
          <h2 className="mt-2 text-[28px] font-bold leading-tight tracking-tight">
            Perguntas frequentes
          </h2>
        </div>
        <div className="border-t border-slate-200 md:col-span-8">
          {items.map((i) => (
            <details key={i.q} className="group border-b border-slate-200">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-[16px] font-semibold">
                {i.q}
                <span
                  aria-hidden="true"
                  className="text-xl font-normal text-slate-400 transition-transform group-open:rotate-45"
                >
                  +
                </span>
              </summary>
              <p className="pb-5 text-[15px] leading-relaxed text-slate-600">{i.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function FinalCta({ trialDays }: { trialDays: number | null }) {
  return (
    <section className="bg-[#0b1220] text-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 border-t border-white/10 px-5 py-14 md:flex-row md:items-center md:justify-between">
        <h2 className="text-[26px] font-bold leading-tight tracking-tight">
          Monte sua loja no seu ritmo.
          {(trialDays === null || trialDays > 0) && (
            <span className="mt-1 block text-base font-normal text-slate-300">
              {trialDays ? `${trialDays} dias grátis` : "Teste grátis"}, sem cartão.
            </span>
          )}
        </h2>
        <PrimaryButton />
      </div>
    </section>
  );
}
