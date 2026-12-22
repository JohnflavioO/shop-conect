import type { ReactNode } from "react";
import { adminStoreId } from "@/lib/currentStore";
import { Link } from "@tanstack/react-router";
import { AdminPaymentSettings } from "@/components/portal/AdminPaymentSettings";
import { AdminShippingSettings } from "@/components/portal/AdminShippingSettings";
import { AdminUsersSection } from "@/components/portal/AdminUsersSection";
import { AccountSettings } from "@/components/portal/AccountSettings";
import { AdminLoyaltySection } from "@/components/portal/AdminLoyaltySection";
import { AdminPermissionsSection } from "@/components/portal/AdminPermissionsSection";
import { AdminMarketingSection } from "@/components/portal/AdminMarketingSection";
import { AdminStorefrontNotifications } from "@/components/portal/AdminStorefrontNotifications";
import { AdminWebchatSettings } from "@/components/portal/AdminWebchatSettings";
import { AdminAppearanceSettings } from "@/components/portal/AdminAppearanceSettings";
import { AdminContactSettings } from "@/components/portal/AdminContactSettings";
import { AdminCategoriesSection } from "@/components/portal/AdminCategoriesSection";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowUpRight,
  BadgePercent,
  Building2,
  CheckCircle2,
  CircleDollarSign,
  ImagePlus,
  Clock,
  FileEdit,
  Link2,
  Package,
  Plus,
  Receipt,
  Settings,
  CreditCard,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  Tags,
  Users,
  Wallet,
  UserRoundCog,
  TrendingUp,
  Megaphone,
  MessageCircle,
  Palette,
  Share2,
  Plug,
  type LucideIcon,
} from "lucide-react";
import { Coins, Gift, Globe, Truck } from "lucide-react";
import { AdminFinanceSection } from "@/components/portal/AdminFinanceSection";
import { AdminPerformanceSection } from "@/components/portal/AdminPerformanceSection";
import { AdminAbandonedCarts } from "@/components/portal/AdminAbandonedCarts";
import { portalService } from "@/services";
import { createSupabaseCatalog } from "@/services/supabaseCatalog";
import { getSupabase } from "@/lib/supabase";
import { LISTED_ORDERS_FILTER } from "@/lib/orders";
import { ErrorState, LoadingState } from "@/components/shop/states";
import { MyPlanCard } from "@/components/portal/MyPlanCard";
import { StoreReadinessCard } from "@/components/portal/StoreReadinessCard";
import { PanelCampaignSlot } from "@/components/portal/PanelCampaignSlot";
import { AdminDomainSettings } from "@/components/portal/AdminDomainSettings";
import { AdminIntegrationsSection } from "@/components/portal/AdminIntegrationsSection";
import { AdminPlansSection } from "@/components/portal/AdminPlansSection";
import type { PortalSection } from "./PortalLayout";

export const portals = {
  admin: {
    title: "Central Administrativa",
    sections: [
      {
        slug: "produtos",
        label: "Produtos",
        icon: Package,
        group: "Principal",
        description: "Catálogo de produtos cadastrados.",
      },
      {
        slug: "categorias",
        label: "Categorias",
        icon: Tags,
        group: "Principal",
        description: "Categorias dos produtos e a ordem em que aparecem na loja.",
      },
      {
        slug: "banners",
        label: "Banners da página inicial",
        icon: ImagePlus,
        group: "Principal",
        description: "Gerencie o slider e as campanhas da hero da loja.",
      },
      {
        slug: "aparencia",
        label: "Aparência",
        icon: Palette,
        group: "Principal",
        description: "Cores predominantes da loja.",
      },
      {
        slug: "redes-e-whatsapp",
        label: "Redes e WhatsApp",
        icon: Share2,
        group: "Principal",
        description: "Links das redes sociais e o WhatsApp do balão de atendimento.",
      },
      {
        slug: "desempenho",
        label: "Desempenho",
        icon: TrendingUp,
        group: "Marketing",
        description: "Visitas, produtos mais vistos e onde os clientes param.",
      },
      {
        slug: "promocoes",
        label: "Promoções",
        icon: BadgePercent,
        group: "Marketing",
        description: "Cadastre e gerencie campanhas promocionais.",
      },
      {
        slug: "cupons",
        label: "Cupons de desconto",
        icon: Tags,
        group: "Marketing",
        description: "Crie códigos de desconto, validade e limites de uso.",
      },
      {
        slug: "carrinhos-abandonados",
        label: "Carrinhos abandonados",
        icon: ShoppingBag,
        group: "Marketing",
        description: "Quem não finalizou a compra, com lembrete pronto no WhatsApp.",
      },
      {
        slug: "notificacoes",
        label: "Notificações da loja",
        icon: Megaphone,
        group: "Marketing",
        description: "Configure prova social, promoções e avisos flutuantes na loja.",
      },
      {
        slug: "webchat",
        label: "Webchat (atendimento)",
        icon: MessageCircle,
        group: "Marketing",
        description: "Instale o chat de atendimento do Tendidesk na loja.",
      },
      {
        slug: "pontos-clientes",
        label: "Clube de pontos",
        icon: Coins,
        group: "Marketing",
        description: "Programa de pontos do cliente final: regras e saldo dos clientes.",
      },
      {
        slug: "pedidos",
        label: "Pedidos",
        icon: ShoppingCart,
        group: "Operação comercial",
        description: "Pedidos da loja.",
      },
      {
        slug: "precos",
        label: "Preços",
        icon: Tags,
        group: "Operação comercial",
        description: "Preços dos produtos da loja.",
      },
      {
        slug: "financeiro",
        label: "Financeiro",
        icon: Wallet,
        group: "Operação comercial",
        description: "Vendas no balcão, clientes, custo e margem dos produtos.",
      },
      {
        slug: "usuarios",
        label: "Usuários",
        icon: Users,
        group: "Administração",
        description: "Equipe e clientes da loja.",
      },
      {
        slug: "permissoes",
        label: "Permissões",
        icon: ShieldCheck,
        group: "Administração",
        description: "Perfis e níveis de acesso.",
      },
      {
        slug: "integracoes",
        label: "Integrações",
        icon: Plug,
        group: "Administração",
        description: "Importe e exporte produtos por planilha, do seu ERP ou do Excel.",
      },
      {
        slug: "dominio",
        label: "Domínio próprio",
        icon: Globe,
        group: "Administração",
        description: "Ligue o endereço da sua loja a um domínio seu, como minhaloja.com.br.",
      },
      {
        slug: "entregas",
        label: "Entregas",
        icon: Truck,
        group: "Administração",
        description: "Retirada, entrega própria por CEP e prazos da loja.",
      },
      {
        slug: "meios-de-pagamento",
        label: "Meios de pagamento",
        icon: Wallet,
        group: "Administração",
        description: "Configuração da operadora de pagamentos da loja.",
      },
      {
        slug: "plano",
        label: "Planos e assinatura",
        icon: CreditCard,
        group: "Administração",
        description: "Seu plano da Shopconect, assinatura e os planos disponíveis.",
      },
      {
        slug: "configuracoes",
        label: "Configurações",
        icon: Settings,
        group: "Administração",
        description: "Preferências gerais da plataforma.",
      },
      {
        slug: "conta",
        label: "Minha conta",
        icon: UserRoundCog,
        group: "Administração",
        description: "Seus dados pessoais, e-mail de acesso e senha.",
      },
    ],
  },
} satisfies Record<string, { title: string; sections: PortalSection[] }>;

export type PortalKey = keyof typeof portals;

/** Cores dos indicadores: cada tipo de número tem a sua, como nos painéis profissionais. */
const TONES = {
  blue: { chip: "bg-sky-100 text-sky-700", bar: "bg-sky-500" },
  green: { chip: "bg-emerald-100 text-emerald-700", bar: "bg-emerald-500" },
  amber: { chip: "bg-amber-100 text-amber-700", bar: "bg-amber-500" },
  violet: { chip: "bg-violet-100 text-violet-700", bar: "bg-violet-500" },
  brand: { chip: "bg-sidebar-primary/15 text-sidebar-primary", bar: "bg-sidebar-primary" },
} as const;
type Tone = keyof typeof TONES;

function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  to,
  loading,
  tone,
  action = "Ver detalhes",
  children,
}: {
  label: string;
  value: string | number;
  detail: string;
  icon: LucideIcon;
  /** Seção do admin (vira /admin/<seção>). */
  to: "produtos" | "pedidos" | "categorias";
  loading: boolean;
  tone: Tone;
  action?: string;
  children?: ReactNode;
}) {
  const t = TONES[tone];
  return (
    <Link
      to="/admin/$secao"
      params={{ secao: to }}
      className="group relative overflow-hidden rounded-xl border bg-card p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
    >
      <span className={`absolute inset-x-0 top-0 h-1 ${t.bar}`} aria-hidden="true" />
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-slate-600">{label}</p>
        <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${t.chip}`}>
          <Icon className="size-5" />
        </span>
      </div>
      <p className="mt-2 text-[32px] font-bold leading-none tracking-tight text-foreground">
        {loading ? (
          <span className="inline-block h-8 w-12 animate-pulse rounded bg-muted" />
        ) : (
          value
        )}
      </p>
      <p className="mt-2 text-[13px] text-muted-foreground">{detail}</p>
      {children}
      <div className="mt-4 flex items-center gap-1 border-t pt-3 text-[13px] font-semibold text-slate-600 transition-colors group-hover:text-sidebar-primary">
        {action} <ArrowUpRight className="size-3.5" />
      </div>
    </Link>
  );
}

function QuickAction({
  to,
  title,
  description,
  icon: Icon,
  tone,
}: {
  /** Seção do admin (vira /admin/<seção>). */
  to: "produtos" | "banners" | "categorias" | "aparencia";
  title: string;
  description: string;
  icon: LucideIcon;
  tone: Tone;
}) {
  return (
    <Link
      to="/admin/$secao"
      params={{ secao: to }}
      className="group flex items-center gap-4 rounded-xl border bg-card p-4 shadow-sm transition-all hover:border-sidebar-primary/40 hover:shadow-md"
    >
      <span className={`grid size-11 shrink-0 place-items-center rounded-lg ${TONES[tone].chip}`}>
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold">{title}</span>
        <span className="mt-0.5 block text-[13px] leading-relaxed text-muted-foreground">
          {description}
        </span>
      </span>
      <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-sidebar-primary" />
    </Link>
  );
}

export function PortalOverview({ portal }: { portal: PortalKey }) {
  const p = portals[portal];
  const productsQuery = useQuery({
    queryKey: ["admin-dashboard", "products"],
    queryFn: () => createSupabaseCatalog().listAdmin(),
    enabled: portal === "admin",
    staleTime: 30_000,
    retry: 1,
  });
  const ordersQuery = useQuery({
    queryKey: ["admin-dashboard", "orders-count"],
    queryFn: async () => {
      const supabase = getSupabase();
      const store = await adminStoreId();
      const [totalResult, pendingResult] = await Promise.all([
        supabase
          .from("orders")
          .select("id", { count: "exact", head: true })
          .eq("store_id", store)
          .or(LISTED_ORDERS_FILTER),
        supabase
          .from("orders")
          .select("id", { count: "exact", head: true })
          .eq("store_id", store)
          .or(LISTED_ORDERS_FILTER)
          .in("status", ["pending_payment", "refund_required"]),
      ]);
      if (totalResult.error) throw totalResult.error;
      if (pendingResult.error) throw pendingResult.error;
      return { total: totalResult.count ?? 0, pending: pendingResult.count ?? 0 };
    },
    enabled: portal === "admin",
    staleTime: 30_000,
    retry: 1,
  });
  const products = productsQuery.data ?? [];
  const published = products.filter((product) => product.status === "published").length;
  const drafts = products.filter((product) => product.status === "draft").length;
  const categories = new Set(products.map((product) => product.category?.trim()).filter(Boolean))
    .size;

  if (portal === "admin") {
    return (
      <div className="space-y-8">
        {/* Plano e anúncio da Shopconect lado a lado; sem anúncio, o plano usa a largura toda. */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-stretch lg:[&>*]:min-w-0 lg:[&>*]:flex-1">
          <MyPlanCard />
          <PanelCampaignSlot />
        </div>
        <StoreReadinessCard publishedProducts={productsQuery.isSuccess ? published : null} />
        <section>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-sidebar-primary">
                Resumo da operação
              </p>
              <h2 className="mt-1 text-xl font-bold tracking-tight">Sua operação em um só lugar</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Indicadores atualizados com os dados disponíveis no Supabase.
              </p>
            </div>
            <Link
              to="/admin/produtos"
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-sidebar-primary px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-sidebar-primary/90"
            >
              <Plus className="size-4" /> Novo produto
            </Link>
          </div>

          {productsQuery.isError ? (
            <div className="mb-4 rounded-xl border border-destructive/25 bg-card p-4">
              <p className="text-sm font-medium">
                Não foi possível carregar os indicadores de produtos.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Verifique a sessão administrativa e as permissões do Supabase.
              </p>
              <button
                onClick={() => void productsQuery.refetch()}
                className="mt-3 text-sm font-semibold underline underline-offset-4"
              >
                Tentar novamente
              </button>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <MetricCard
              label="Total de produtos"
              value={products.length}
              detail="Itens no catálogo administrativo"
              icon={Package}
              to="produtos"
              loading={productsQuery.isPending}
              tone="blue"
            />
            <MetricCard
              label="Publicados"
              value={published}
              detail="Visíveis no catálogo público"
              icon={CheckCircle2}
              to="produtos"
              loading={productsQuery.isPending}
              tone="green"
            />
            <MetricCard
              label="Rascunhos"
              value={drafts}
              detail="Ainda não exibidos ao público"
              icon={FileEdit}
              to="produtos"
              loading={productsQuery.isPending}
              tone="amber"
            />
            <MetricCard
              label="Categorias"
              value={categories}
              detail="Categorias com produtos"
              icon={Tags}
              to="categorias"
              loading={productsQuery.isPending}
              tone="violet"
            />
            <MetricCard
              label="Pedidos"
              value={ordersQuery.isError ? "—" : (ordersQuery.data?.total ?? 0)}
              detail={
                ordersQuery.isError
                  ? "Contagem indisponível"
                  : ordersQuery.data?.pending
                    ? `${ordersQuery.data.pending} aguardando ação`
                    : "Checkout iniciado ou pagos"
              }
              icon={ShoppingCart}
              to="pedidos"
              loading={ordersQuery.isPending}
              tone="brand"
              action="Ver pedidos"
            >
              {ordersQuery.isError ? (
                <button
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    void ordersQuery.refetch();
                  }}
                  className="mt-2 text-xs font-semibold underline underline-offset-4"
                >
                  Tentar novamente
                </button>
              ) : null}
            </MetricCard>
          </div>
        </section>

        <section>
          <div className="mb-4">
            <h2 className="text-lg font-bold tracking-tight">Ações rápidas</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Acesse diretamente as tarefas mais comuns.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <QuickAction
              to="produtos"
              title="Gerenciar produtos"
              description="Cadastrar, editar e publicar."
              icon={Package}
              tone="blue"
            />
            <QuickAction
              to="categorias"
              title="Categorias"
              description="Criar e ordenar as categorias."
              icon={Tags}
              tone="violet"
            />
            <QuickAction
              to="banners"
              title="Banners da home"
              description="Atualizar as campanhas da loja."
              icon={ImagePlus}
              tone="amber"
            />
            <QuickAction
              to="aparencia"
              title="Aparência"
              description="Cores predominantes da loja."
              icon={Palette}
              tone="brand"
            />
          </div>
        </section>

        <section className="rounded-xl border bg-card p-5 shadow-sm">
          <div className="flex items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-emerald-100">
              <Clock className="size-4 text-emerald-700" />
            </span>
            <div>
              <h2 className="text-sm font-semibold">Status da plataforma</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                A gestão de produtos está conectada ao Supabase. A contagem de pedidos é consultada
                diretamente na tabela de pedidos.
              </p>
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="rounded-xl border bg-card">
      <div className="border-b px-5 py-4">
        <h2 className="font-semibold">Visão geral</h2>
        <p className="text-sm text-muted-foreground">Acesse uma área do seu portal.</p>
      </div>
      <ul className="divide-y">
        {p.sections.map((s) => (
          <li key={s.slug} className="flex items-center justify-between gap-4 px-5 py-3 text-sm">
            <span className="flex items-center gap-3">
              <s.icon className="size-4 text-muted-foreground" />
              {s.label}
            </span>
            <span className="text-xs text-muted-foreground">{s.description}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PortalSectionView({ portal, slug }: { portal: PortalKey; slug: string }) {
  const p = portals[portal];
  const section = p.sections.find((s) => s.slug === slug);
  const label = section?.label ?? slug;

  if (portal === "admin" && slug === "meios-de-pagamento") return <AdminPaymentSettings />;
  if (portal === "admin" && slug === "entregas") return <AdminShippingSettings />;
  if (portal === "admin" && slug === "dominio") return <AdminDomainSettings />;
  if (portal === "admin" && slug === "integracoes") return <AdminIntegrationsSection />;
  if (portal === "admin" && slug === "usuarios") return <AdminUsersSection />;
  if (portal === "admin" && slug === "permissoes") return <AdminPermissionsSection />;
  if (portal === "admin" && (slug === "promocoes" || slug === "cupons"))
    return <AdminMarketingSection kind={slug} />;
  if (portal === "admin" && slug === "notificacoes") return <AdminStorefrontNotifications />;
  if (portal === "admin" && slug === "webchat") return <AdminWebchatSettings />;
  if (portal === "admin" && slug === "aparencia") return <AdminAppearanceSettings />;
  if (portal === "admin" && slug === "redes-e-whatsapp") return <AdminContactSettings />;
  if (portal === "admin" && slug === "categorias") return <AdminCategoriesSection />;
  if (portal === "admin" && slug === "pontos-clientes") return <AdminLoyaltySection />;
  if (portal === "admin" && slug === "plano") return <AdminPlansSection />;
  if (portal === "admin" && slug === "financeiro") return <AdminFinanceSection />;
  if (portal === "admin" && slug === "carrinhos-abandonados") return <AdminAbandonedCarts />;
  if (portal === "admin" && slug === "desempenho") return <AdminPerformanceSection />;

  if (slug === "conta") return <AccountSettings portal={portal} />;

  return <GenericPortalSection portal={portal} slug={slug} title={p.title} label={label} />;
}

/** Seção sem tela própria: busca o conteúdo genérico do portal. */
function GenericPortalSection({
  portal,
  slug,
  title,
  label,
}: {
  portal: PortalKey;
  slug: string;
  title: string;
  label: string;
}) {
  const q = useQuery({
    queryKey: ["portal", portal, slug],
    queryFn: () => portalService.section(title, label),
    retry: false,
  });
  return (
    <div className="rounded-lg border bg-card p-6">
      {q.isPending ? (
        <LoadingState />
      ) : q.isError ? (
        <div className="space-y-3">
          <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
        </div>
      ) : null}
    </div>
  );
}
