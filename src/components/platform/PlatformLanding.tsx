import {
  ArrowRight,
  BadgePercent,
  Check,
  CreditCard,
  Globe,
  LayoutDashboard,
  MessageCircle,
  Palette,
  Package,
  Sparkles,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { PLATFORM_NAME } from "@/lib/platformHost";
import { brl, usePlans } from "@/lib/plans";

const NAV = [
  { href: "#recursos", label: "Recursos" },
  { href: "#como-funciona", label: "Como funciona" },
  { href: "#planos", label: "Planos" },
  { href: "#lojas", label: "Lojas" },
  { href: "#duvidas", label: "Dúvidas" },
];

const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: Globe,
    title: "Sua loja, seu endereço",
    text: "Endereço próprio para a loja e a opção de conectar o domínio que você já tem.",
  },
  {
    icon: CreditCard,
    title: "Pix e cartão",
    text: "Pagamento online com confirmação automática do pedido e baixa no estoque.",
  },
  {
    icon: Truck,
    title: "Retirada na loja",
    text: "O cliente escolhe retirar o pedido na loja e vê quando ele fica pronto, antes de pagar.",
  },
  {
    icon: Package,
    title: "Catálogo completo",
    text: "Produtos com várias fotos, cores, estoque, categorias e SKU automático.",
  },
  {
    icon: BadgePercent,
    title: "Cupons e promoções",
    text: "Descontos por produto, por categoria ou por código, com período definido.",
  },
  {
    icon: Palette,
    title: "Com a cara da sua marca",
    text: "Cores, banners da página inicial e notificações na vitrine do seu jeito.",
  },
  {
    icon: MessageCircle,
    title: "WhatsApp e redes",
    text: "Botão de WhatsApp para atendimento e links das redes sociais no rodapé.",
  },
];

const STEPS = [
  { title: "Crie sua loja", text: "Escolha o nome e o endereço. A loja fica pronta na hora." },
  {
    title: "Cadastre os produtos",
    text: "Fotos, preços, cores e estoque pelo painel, no computador ou no celular.",
  },
  {
    title: "Comece a vender",
    text: "Divulgue o link, receba os pedidos e acompanhe tudo em um só lugar.",
  },
];

const FAQ = [
  {
    q: "Preciso saber programar?",
    a: "Não. Tudo é feito pelo painel: produtos, banners, cores, cupons e pedidos.",
  },
  {
    q: "Posso usar o meu próprio domínio?",
    a: "Sim. A loja ganha um endereço da plataforma e você pode conectar o seu domínio quando quiser.",
  },
  {
    q: "Como recebo os pagamentos?",
    a: "Pelo Pix ou cartão, direto na sua conta da operadora de pagamento. O pedido é confirmado sozinho.",
  },
  {
    q: "Funciona no celular?",
    a: "Sim. A loja e o painel foram feitos para funcionar bem no celular e no computador.",
  },
];

export function PlatformLanding() {
  return (
    <div className="platform-site min-h-screen bg-white text-slate-900 antialiased">
      <Header />
      <Hero />
      <Features />
      <HowItWorks />
      <Pricing />
      <Showcase />
      <Faq />
      <Cta />
      <Footer />
    </div>
  );
}

/** Logo oficial (texto "shop" branco): usar sobre fundo escuro. */
function Logo() {
  return (
    <a href="/" aria-label={`${PLATFORM_NAME}, início`}>
      <img
        src="/shopconect/logo-shopconect.png"
        alt={PLATFORM_NAME}
        width={1058}
        height={236}
        className="h-8 w-auto"
      />
    </a>
  );
}

function Header() {
  return (
    <header className="absolute inset-x-0 top-0 z-20">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Logo />
        <nav aria-label="Principal" className="hidden items-center gap-8 md:flex">
          {NAV.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="text-sm font-medium text-slate-300 transition-colors hover:text-white"
            >
              {item.label}
            </a>
          ))}
        </nav>
        <a
          href="/criar-loja"
          className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-300"
        >
          Quero minha loja
        </a>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden bg-[#0b1220] pt-32 pb-20 text-white md:pt-40 md:pb-28">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[900px] -translate-x-1/2 rounded-full bg-emerald-500/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.04)_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]"
      />
      <div className="relative mx-auto max-w-3xl px-6">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-xs font-semibold text-emerald-300">
            <Sparkles className="size-3.5" /> Plataforma de lojas virtuais
          </span>
          <h1 className="mt-6 text-4xl font-bold leading-[1.08] tracking-tight md:text-6xl">
            Sua loja online, pronta para <span className="text-emerald-400">vender</span>.
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-300">
            Catálogo, Pix e cartão, retirada na loja e um painel completo para cuidar de tudo. Você
            foca nos produtos; a {PLATFORM_NAME} cuida da loja.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <a
              href="/criar-loja"
              className="inline-flex items-center gap-2 rounded-full bg-emerald-400 px-6 py-3 text-sm font-semibold text-slate-950 shadow-[0_8px_30px_rgba(52,211,153,0.35)] transition-colors hover:bg-emerald-300"
            >
              Quero minha loja <ArrowRight className="size-4" />
            </a>
            <a
              href="#recursos"
              className="inline-flex items-center gap-2 rounded-full border border-white/15 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/10"
            >
              Ver recursos
            </a>
          </div>
          <ul className="mt-9 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-400">
            {["Sem instalar nada", "Funciona no celular", "Painel em português"].map((t) => (
              <li key={t} className="flex items-center gap-1.5">
                <Check className="size-4 text-emerald-400" /> {t}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function SectionTitle({ eyebrow, title, text }: { eyebrow: string; title: string; text: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-sm font-semibold uppercase tracking-[0.14em] text-emerald-600">
        {eyebrow}
      </p>
      <h2 className="mt-3 text-3xl font-bold tracking-tight md:text-4xl">{title}</h2>
      <p className="mt-4 text-lg text-slate-600">{text}</p>
    </div>
  );
}

function Features() {
  return (
    <section id="recursos" className="scroll-mt-8 py-24">
      <div className="mx-auto max-w-6xl px-6">
        <SectionTitle
          eyebrow="Recursos"
          title="Tudo o que a sua loja precisa"
          text="Do cadastro do produto ao pedido pago, sem depender de vários sistemas."
        />
        <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <div
              key={title}
              className="rounded-2xl border border-slate-200 p-6 transition-shadow hover:shadow-lg hover:shadow-slate-200/60"
            >
              <span className="flex size-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <Icon className="size-5" />
              </span>
              <h3 className="mt-5 font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section id="como-funciona" className="scroll-mt-8 bg-slate-50 py-24">
      <div className="mx-auto max-w-6xl px-6">
        <SectionTitle
          eyebrow="Como funciona"
          title="Da ideia à primeira venda em três passos"
          text="Sem instalação, sem servidor e sem complicação técnica."
        />
        <ol className="mt-14 grid gap-6 md:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className="relative rounded-2xl bg-white p-7 shadow-sm">
              <span className="text-5xl font-bold text-emerald-100">0{i + 1}</span>
              <h3 className="mt-3 text-lg font-semibold">{step.title}</h3>
              <p className="mt-2 text-slate-600">{step.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** Planos ativos cadastrados na Central; sem planos, a seção some. */
function Pricing() {
  const plans = usePlans();
  const active = plans.data?.filter((p) => p.is_active) ?? [];
  if (active.length === 0) return null;
  return (
    <section id="planos" className="scroll-mt-8 py-24">
      <div className="mx-auto max-w-6xl px-6">
        <SectionTitle
          eyebrow="Planos"
          title="Um plano para cada fase do seu negócio"
          text="Comece com o teste grátis e troque de plano quando precisar."
        />
        <ul
          className={`mx-auto mt-14 grid gap-6 ${active.length === 1 ? "max-w-sm" : active.length === 2 ? "max-w-3xl md:grid-cols-2" : "md:grid-cols-3"}`}
        >
          {active.map((plan) => (
            <li
              key={plan.id}
              className="flex flex-col rounded-2xl border border-slate-200 bg-white p-7 shadow-sm"
            >
              <h3 className="text-lg font-semibold">{plan.name}</h3>
              <p className="mt-3 text-4xl font-bold tracking-tight">
                {brl(plan.price_monthly)}
                <span className="text-base font-medium text-slate-500">/mês</span>
              </p>
              {plan.description && <p className="mt-3 text-slate-600">{plan.description}</p>}
              <ul className="mt-5 space-y-2 text-sm text-slate-700">
                <li className="flex gap-2">
                  <Check className="size-4 shrink-0 text-emerald-600" />
                  {plan.max_products ? `Até ${plan.max_products} produtos` : "Produtos ilimitados"}
                </li>
                {plan.trial_days > 0 && (
                  <li className="flex gap-2">
                    <Check className="size-4 shrink-0 text-emerald-600" />
                    {plan.trial_days} dias grátis para testar
                  </li>
                )}
                <li className="flex gap-2">
                  <Check className="size-4 shrink-0 text-emerald-600" />
                  Endereço próprio .shopconect.com.br
                </li>
              </ul>
              <a
                href="/criar-loja"
                className="mt-7 inline-flex h-11 items-center justify-center rounded-full bg-slate-950 font-semibold text-white transition-colors hover:bg-emerald-600"
              >
                Começar agora
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Showcase() {
  return (
    <section id="lojas" className="scroll-mt-8 py-24">
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-6 md:grid-cols-2">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.14em] text-emerald-600">
            Lojas na {PLATFORM_NAME}
          </p>
          <h2 className="mt-3 text-3xl font-bold tracking-tight md:text-4xl">
            Feita para marcas que querem crescer
          </h2>
          <p className="mt-4 text-lg text-slate-600">
            A Bewê Acessórios foi a primeira loja da plataforma: catálogo com cores, banners,
            cupons, programa de pontos e atendimento pelo WhatsApp, tudo gerenciado pelo painel.
          </p>
          <ul className="mt-6 space-y-3 text-slate-700">
            {[
              "Vitrine com as cores e a identidade da marca",
              "Pedidos, estoque e pagamentos no mesmo painel",
              "Clientes acompanham pedidos e pontos na própria conta",
            ].map((t) => (
              <li key={t} className="flex items-start gap-2">
                <Check className="mt-0.5 size-5 shrink-0 text-emerald-500" /> {t}
              </li>
            ))}
          </ul>
        </div>
        <div className="relative overflow-hidden rounded-3xl border border-slate-200 bg-[#f6efe8] p-10 shadow-xl shadow-slate-200/60">
          <img
            src="/bewe-logo-oficial.png"
            alt="Bewê Acessórios"
            className="mx-auto h-28 w-auto object-contain"
            loading="lazy"
          />
          <p className="mt-6 text-center text-sm font-medium text-[#6b4a38]">
            Acessórios para compor o seu estilo
          </p>
          <div className="mt-6 grid grid-cols-3 gap-3">
            {["Óculos", "Bolsas", "Bijuterias"].map((c) => (
              <span
                key={c}
                className="rounded-full bg-white/80 py-2 text-center text-xs font-semibold text-[#6b4a38]"
              >
                {c}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function Faq() {
  return (
    <section id="duvidas" className="scroll-mt-8 bg-slate-50 py-24">
      <div className="mx-auto max-w-3xl px-6">
        <SectionTitle
          eyebrow="Dúvidas"
          title="Perguntas frequentes"
          text="O essencial para começar com tranquilidade."
        />
        <div className="mt-12 space-y-3">
          {FAQ.map((item) => (
            <details
              key={item.q}
              className="group rounded-2xl border border-slate-200 bg-white p-5 open:shadow-sm"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between font-semibold">
                {item.q}
                <span className="ml-4 text-xl text-emerald-500 transition-transform group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="mt-3 text-slate-600">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function Cta() {
  return (
    <section id="comecar" className="scroll-mt-8 py-24">
      <div className="mx-auto max-w-6xl px-6">
        <div className="relative overflow-hidden rounded-3xl bg-[#0b1220] px-8 py-16 text-center text-white md:px-16">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-32 left-1/2 h-80 w-[700px] -translate-x-1/2 rounded-full bg-emerald-500/25 blur-3xl"
          />
          <h2 className="relative text-3xl font-bold tracking-tight md:text-4xl">
            Pronto para abrir a sua loja?
          </h2>
          <p className="relative mx-auto mt-4 max-w-xl text-lg text-slate-300">
            Crie a sua loja em poucos minutos e teste grátis antes de pagar.
          </p>
          <a
            href="/criar-loja"
            className="relative mt-8 inline-flex items-center gap-2 rounded-full bg-emerald-400 px-6 py-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-300"
          >
            <Sparkles className="size-4" /> Criar minha loja
          </a>
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="bg-[#0b1220]">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-6 py-8 text-sm text-slate-400 md:flex-row">
        <Logo />
        <p>
          © {new Date().getFullYear()} {PLATFORM_NAME}. Uma plataforma Studio On Design.
        </p>
      </div>
    </footer>
  );
}
