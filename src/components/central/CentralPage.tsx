import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  Clock,
  CreditCard,
  LayoutDashboard,
  Search,
  TrendingUp,
  type LucideIcon,
  Globe,
  ExternalLink,
  LogOut,
  PanelRight,
  PauseCircle,
  PlayCircle,
  Plus,
  ShieldCheck,
  Store,
  Wallet,
  MessageCircle,
  Megaphone,
  Handshake,
  BriefcaseBusiness,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  BEWE_STORE_ID,
  extendTrial,
  mainAddress,
  StoreSheet,
} from "@/components/central/StoreSheet";
import { storeSituation, type Situation, type SituationKey } from "@/lib/storeSituation";
import type { ChangeSource, SuspensionReason } from "@/lib/centralOps";
import { CentralOverview } from "@/components/central/CentralOverview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { slugify, validateSlug } from "@/lib/storeSlug";
import { storeAddress } from "@/lib/platformHost";
import { CentralPlans } from "@/components/central/CentralPlans";
import { CentralBilling } from "@/components/central/CentralBilling";
import { CentralSupport } from "@/components/central/CentralSupport";
import { CentralCampaigns } from "@/components/central/CentralCampaigns";
import { CentralPartners } from "@/components/central/CentralPartners";
import {
  CentralPayouts,
  PayoutReminder,
  usePayoutAgenda,
} from "@/components/central/CentralPayouts";
import { payoutReminders } from "@/lib/partnerPayouts";
import { CentralPartnerKit } from "@/components/central/CentralPartnerKit";
import { BewePaymentMigration } from "@/components/central/BewePaymentMigration";
import { SUBSCRIPTION, usePlans, type SetupFeeStatus, type SubscriptionStatus } from "@/lib/plans";

type Member = { user_id: string; email: string; role: "owner" | "admin" };
type StoreStatus = "active" | "suspended" | "canceled";
export type CentralStore = {
  id: string;
  slug: string;
  name: string;
  status: StoreStatus;
  created_at: string;
  products: number;
  published_products: number;
  paid_orders: number;
  paid_total: number;
  members: Member[];
  domains: string[];
  plan_id: string | null;
  plan_name: string | null;
  subscription_status: SubscriptionStatus | null;
  trial_ends_at: string | null;
  current_period_end: string | null;
  /** Domínios próprios cadastrados que ainda esperam o DNS. */
  pending_domains: string[];
  /** Taxa de implantação pedida no cadastro. */
  setup_fee_status?: SetupFeeStatus;
  /** Assinatura com cartão na Stone. */
  subscribed?: boolean;
  internal?: boolean;
  suspension_reason?: SuspensionReason | null;
  suspension_note?: string | null;
  suspended_at?: string | null;
  suspension_source?: ChangeSource | null;
  contracted_price?: number | null;
  setup_fee_amount?: number | null;
  next_billing_at?: string | null;
  max_products?: number | null;
  has_payment?: boolean;
  has_shipping?: boolean;
};

const MIGRATION = "20261218120000_central_da_plataforma";
export const CENTRAL_STORES_KEY = ["central", "stores"] as const;

const brl = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
const date = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

/** Erro do banco em português para a Central. */
function friendly(error: { code?: string; message?: string } | null | undefined): string {
  const message = error?.message ?? "";
  if (
    error?.code === "PGRST202" ||
    /platform_stores_overview|platform_add_store_member/.test(message)
  )
    return `Rode a atualização ${MIGRATION} no Supabase antes.`;
  if (error?.code === "23505" || /stores_slug_key/.test(message))
    return "Esse endereço já está em uso.";
  if (/stores_slug_reserved/.test(message)) return "Esse endereço é reservado. Escolha outro.";
  if (/stores_slug_format/.test(message)) return "Endereço inválido.";
  if (/stores_name_length/.test(message)) return "O nome precisa ter de 2 a 80 caracteres.";
  return message || "Não foi possível concluir. Tente de novo.";
}

async function fetchStores(): Promise<CentralStore[]> {
  const { data, error } = await getSupabase().rpc("platform_stores_overview");
  if (error) throw new Error(friendly(error));
  return ((data ?? []) as CentralStore[]).map((s) => ({
    ...s,
    paid_total: Number(s.paid_total ?? 0),
    members: s.members ?? [],
    domains: s.domains ?? [],
    pending_domains: s.pending_domains ?? [],
  }));
}

/** Só o super admin (tabela platform_admins) passa daqui. */
function useCentralAccess() {
  const [state, setState] = useState<"checking" | "login" | "denied" | "ok">("checking");
  useEffect(() => {
    let alive = true;
    void (async () => {
      if (!isSupabaseConfigured()) return alive && setState("login");
      const sb = getSupabase();
      const { data } = await sb.auth.getSession();
      if (!data.session) return alive && setState("login");
      const { data: isPlatformAdmin } = await sb.rpc("is_platform_admin");
      if (alive) setState(isPlatformAdmin === true ? "ok" : "denied");
    })().catch(() => alive && setState("denied"));
    return () => {
      alive = false;
    };
  }, []);
  return state;
}

export function CentralPage() {
  const access = useCentralAccess();
  useEffect(() => {
    document.documentElement.classList.add("admin-neutral");
    return () => document.documentElement.classList.remove("admin-neutral");
  }, []);

  if (access === "checking") return <Notice title="Verificando acesso…" text="Só um instante." />;
  if (access === "login") return <Navigate to="/central/entrar" replace />;
  if (access === "denied")
    return (
      <Notice
        title="Acesso restrito"
        text="Esta conta não é administradora da plataforma."
        action={
          <Link to="/central/entrar" className="font-semibold text-sidebar-primary underline">
            Entrar com outra conta
          </Link>
        }
      />
    );
  return <CentralDashboard />;
}

function Notice({
  title,
  text,
  action,
}: {
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4">
      <div className="max-w-sm rounded-xl border bg-card p-6 text-center shadow-sm">
        <ShieldCheck className="mx-auto size-8 text-sidebar-primary" />
        <h1 className="mt-3 text-lg font-bold">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{text}</p>
        {action && <div className="mt-4 text-sm">{action}</div>}
      </div>
    </div>
  );
}

type Section =
  | "visao"
  | "lojas"
  | "planos"
  | "pagamentos"
  | "suporte"
  | "campanhas"
  | "parceiros"
  | "kit-parceiro";
const SECTIONS: { id: Section; label: string; icon: LucideIcon }[] = [
  { id: "visao", label: "Visão geral", icon: LayoutDashboard },
  { id: "lojas", label: "Lojas", icon: Store },
  { id: "planos", label: "Planos", icon: CreditCard },
  { id: "pagamentos", label: "Pagamentos", icon: Wallet },
  { id: "suporte", label: "Suporte", icon: MessageCircle },
  { id: "campanhas", label: "Campanhas no painel", icon: Megaphone },
  { id: "parceiros", label: "Parceiros", icon: Handshake },
  { id: "kit-parceiro", label: "Kit do parceiro", icon: BriefcaseBusiness },
];
const DAY = 86_400_000;

/** Dias até a data (negativo = já passou). */
const daysUntil = (iso: string | null) =>
  iso ? Math.ceil((new Date(iso).getTime() - Date.now()) / DAY) : null;

function CentralDashboard() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const stores = useQuery({ queryKey: CENTRAL_STORES_KEY, queryFn: fetchStores, retry: false });
  const [section, setSection] = useState<Section>("visao");
  const agenda = usePayoutAgenda();
  const payoutsDue = agenda.data ? payoutReminders(agenda.data).count : 0;
  const [email, setEmail] = useState("");
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    void getSupabase()
      .auth.getUser()
      .then(({ data }) => setEmail(data.user?.email ?? ""));
  }, []);

  const signOut = async () => {
    qc.clear();
    await getSupabase().auth.signOut();
    await navigate({ to: "/central/entrar", replace: true });
  };

  return (
    <div className="min-h-screen bg-secondary lg:flex">
      <aside className="flex flex-col bg-[#0b1220] text-slate-300 lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:shrink-0">
        <div className="flex items-center justify-between gap-3 px-5 py-5 lg:block">
          <a href="/" aria-label="Site da Shopconect">
            <img
              src="/shopconect/logo-shopconect.png"
              alt="Shopconect"
              width={1058}
              height={236}
              className="h-7 w-auto"
            />
          </a>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 lg:mt-3">
            Central da plataforma
          </p>
        </div>
        <nav
          aria-label="Central"
          className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-1 lg:flex-col lg:pb-0"
        >
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setSection(id)}
              aria-current={section === id ? "page" : undefined}
              className={`flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                section === id
                  ? "bg-[#1fcf96]/15 text-[#1fcf96]"
                  : "hover:bg-white/5 hover:text-white"
              }`}
            >
              <Icon className="size-[18px]" /> {label}
              {id === "parceiros" && payoutsDue > 0 && (
                <span
                  aria-label={`${payoutsDue} comissões para pagar`}
                  className="ml-auto rounded-full bg-[#1fcf96] px-2 py-0.5 text-xs font-bold text-[#0b1220]"
                >
                  {payoutsDue}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="hidden border-t border-white/10 p-4 lg:block">
          <a
            href="/"
            className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-white/5 hover:text-white"
          >
            <Globe className="size-4" /> Site da Shopconect
          </a>
          <p className="mt-3 truncate px-2 text-xs text-slate-500" title={email}>
            {email}
          </p>
          <button
            onClick={() => void signOut()}
            className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-white/5 hover:text-white"
          >
            <LogOut className="size-4" /> Sair
          </button>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-card px-6 py-5">
          <div>
            <p className="text-xs font-medium text-muted-foreground">Central · Shopconect</p>
            <h1 className="text-[22px] font-bold tracking-tight">
              {SECTIONS.find((s) => s.id === section)?.label}
            </h1>
          </div>
          <button
            onClick={() => void signOut()}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold lg:hidden"
          >
            <LogOut className="size-4" /> Sair
          </button>
        </header>
        <main className="mx-auto max-w-[1200px] space-y-6 p-6">
          {stores.isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
          {stores.error && (
            <p className="rounded-xl border bg-card p-5 text-sm text-destructive">
              {(stores.error as Error).message}
            </p>
          )}
          {section === "visao" && <PayoutReminder onOpen={() => setSection("parceiros")} />}
          {stores.data && section === "visao" && (
            <CentralOverview rows={stores.data} onOpen={() => setSection("lojas")} />
          )}
          {stores.data && section === "lojas" && <StoresSection rows={stores.data} />}
          {section === "planos" && <CentralPlans />}
          {section === "suporte" && <CentralSupport />}
          {section === "campanhas" && <CentralCampaigns />}
          {section === "parceiros" && (
            <>
              <CentralPayouts />
              <CentralPartners />
            </>
          )}
          {section === "kit-parceiro" && <CentralPartnerKit />}
          {section === "pagamentos" && (
            <>
              <CentralBilling />
              <BewePaymentMigration />
            </>
          )}
        </main>
      </div>
    </div>
  );
}

type FilterId = "todas" | "atencao" | SituationKey;
const FILTERS: { id: FilterId; label: string; match?: SituationKey[] }[] = [
  { id: "todas", label: "Todas" },
  { id: "atencao", label: "Pede atenção" },
  { id: "trialing", label: "Em teste", match: ["trialing", "trial_over"] },
  { id: "active", label: "Em dia" },
  { id: "past_due", label: "Atrasadas" },
  { id: "courtesy", label: "Cortesia" },
  { id: "suspended", label: "Suspensas" },
  { id: "canceled", label: "Canceladas" },
];

function StoresSection({ rows }: { rows: CentralStore[] }) {
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterId>("todas");
  const [openId, setOpenId] = useState<string | null>(null);
  const plans = usePlans();
  const price = useMemo(
    () => new Map((plans.data ?? []).map((p) => [p.id, p.price_monthly])),
    [plans.data],
  );
  const withSituation = useMemo(
    () => rows.map((store) => ({ store, situation: storeSituation(store) })),
    [rows],
  );
  const count = (f: (typeof FILTERS)[number]) =>
    withSituation.filter(({ situation }) =>
      f.id === "todas"
        ? true
        : f.id === "atencao"
          ? situation.attention
          : (f.match ?? [f.id]).includes(situation.key),
    ).length;
  const active = FILTERS.find((f) => f.id === filter)!;
  const term = query.trim().toLowerCase();
  const shown = withSituation.filter(
    ({ store, situation }) =>
      (filter === "todas" ||
        (filter === "atencao"
          ? situation.attention
          : (active.match ?? [filter]).includes(situation.key))) &&
      (!term ||
        store.name.toLowerCase().includes(term) ||
        store.slug.includes(term) ||
        store.members.some((m) => m.email.toLowerCase().includes(term))),
  );
  const opened = rows.find((s) => s.id === openId) ?? null;

  return (
    <section className="rounded-xl border bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
        <div>
          <h2 className="text-base font-bold">Lojas da plataforma</h2>
          <p className="text-sm text-muted-foreground">
            Clique numa loja para ver a ficha completa, o histórico e as ações.
          </p>
        </div>
        <Button onClick={() => setCreating((v) => !v)} className="gap-2">
          <Plus className="size-4" /> Nova loja
        </Button>
      </div>
      {creating && <NewStoreForm onDone={() => setCreating(false)} />}
      <div className="flex flex-wrap items-center gap-3 border-b px-5 py-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por nome, endereço ou e-mail"
            className="pl-9"
            aria-label="Buscar lojas"
          />
        </div>
        <div className="flex flex-wrap gap-1">
          {FILTERS.map((f) => {
            const n = count(f);
            if (n === 0 && f.id !== "todas" && filter !== f.id) return null;
            return (
              <button
                key={f.id}
                onClick={() => setFilter(f.id)}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  filter === f.id
                    ? "bg-[#0b1220] text-white"
                    : f.id === "atencao"
                      ? "bg-amber-50 text-amber-800 hover:bg-amber-100"
                      : "bg-secondary text-slate-600 hover:bg-slate-200"
                }`}
              >
                {f.label} <span className="opacity-60">{n}</span>
              </button>
            );
          })}
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="px-5 py-8 text-sm text-muted-foreground">Nenhuma loja encontrada.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs font-medium text-muted-foreground">
                <th className="px-5 py-2.5 font-medium">Loja</th>
                <th className="px-3 py-2.5 font-medium">Situação</th>
                <th className="px-3 py-2.5 font-medium">Plano</th>
                <th className="px-3 py-2.5 text-right font-medium">Produtos</th>
                <th className="px-3 py-2.5 text-right font-medium">Vendido</th>
                <th className="px-5 py-2.5" aria-label="Ações" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {shown.map(({ store, situation }) => (
                <StoreRow
                  key={store.id}
                  store={store}
                  situation={situation}
                  monthly={store.plan_id ? (price.get(store.plan_id) ?? null) : null}
                  onOpen={() => setOpenId(store.id)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <StoreSheet
        store={opened}
        open={opened !== null}
        onOpenChange={(o) => !o && setOpenId(null)}
      />
    </section>
  );
}

function StoreRow({
  store,
  situation,
  monthly,
  onOpen,
}: {
  store: CentralStore;
  situation: Situation;
  monthly: number | null;
  onOpen: () => void;
}) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const owner = store.members.find((m) => m.role === "owner");
  const isBewe = store.id === BEWE_STORE_ID;
  const canExtend =
    !isBewe && (store.subscription_status === "trialing" || store.subscription_status === null);

  const extend = async () => {
    setBusy(true);
    try {
      const end = await extendTrial(store, 7);
      toast.success(`Teste estendido até ${date(end.toISOString())}.`);
      await qc.invalidateQueries({ queryKey: ["central"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível estender.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <tr className="cursor-pointer hover:bg-secondary/60" onClick={onOpen}>
      <td className="px-5 py-3">
        <div className="flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-slate-600">
            <Store className="size-4" />
          </span>
          <div className="min-w-0">
            <button
              className="truncate text-left font-semibold hover:underline"
              onClick={(e) => {
                e.stopPropagation();
                onOpen();
              }}
            >
              {store.name}
            </button>
            <p className="truncate text-xs text-muted-foreground">
              {mainAddress(store)}
              {owner ? ` · ${owner.email}` : " · sem dono"}
            </p>
          </div>
        </div>
      </td>
      <td className="px-3 py-3">
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${situation.tone}`}>
          {situation.label}
        </span>
        <p className="mt-1 text-xs text-muted-foreground">{situation.detail}</p>
      </td>
      <td className="px-3 py-3">
        <p className="font-medium">{store.plan_name ?? "Sem plano"}</p>
        <p className="text-xs text-muted-foreground">
          {monthly !== null ? `${brl(monthly)}/mês` : "—"}
        </p>
      </td>
      <td className="px-3 py-3 text-right tabular-nums">
        {store.published_products}/{store.products}
      </td>
      <td className="px-3 py-3 text-right tabular-nums">
        <p className="font-medium">{brl(store.paid_total)}</p>
        <p className="text-xs text-muted-foreground">
          {store.paid_orders} pedido{store.paid_orders === 1 ? "" : "s"}
        </p>
      </td>
      <td className="px-5 py-3 text-right" onClick={(e) => e.stopPropagation()}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="gap-1" disabled={busy}>
              Ações <ChevronDown className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem onSelect={onOpen}>
              <PanelRight className="size-4" /> Abrir ficha
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href={`https://${mainAddress(store)}/admin`} target="_blank" rel="noreferrer">
                <ExternalLink className="size-4" /> Painel da loja
              </a>
            </DropdownMenuItem>
            {canExtend && (
              <DropdownMenuItem onSelect={() => void extend()}>
                <CalendarPlus className="size-4" /> Teste +7 dias
              </DropdownMenuItem>
            )}
            {!isBewe && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onOpen}>
                  {store.status === "active" ? (
                    <>
                      <PauseCircle className="size-4" /> Suspender…
                    </>
                  ) : (
                    <>
                      <PlayCircle className="size-4" /> Reativar…
                    </>
                  )}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
    </tr>
  );
}

function NewStoreForm({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [ownerEmail, setOwnerEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const finalSlug = slugEdited ? slug : slugify(name);
  const slugError = finalSlug ? validateSlug(finalSlug) : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (name.trim().length < 2) return void toast.error("Informe o nome da loja.");
    if (!finalSlug || slugError)
      return void toast.error(slugError ?? "Informe o endereço da loja.");
    setSaving(true);
    try {
      const sb = getSupabase();
      const { data, error } = await sb
        .from("stores")
        .insert({ name: name.trim(), slug: finalSlug })
        .select("id")
        .single();
      if (error) throw new Error(friendly(error));
      if (ownerEmail.trim()) {
        const { error: memberError } = await sb.rpc("platform_add_store_member", {
          p_store: (data as { id: string }).id,
          p_email: ownerEmail.trim(),
          p_role: "owner",
        });
        if (memberError)
          toast.error(`Loja criada, mas o dono não foi adicionado: ${friendly(memberError)}`);
      }
      toast.success(`Loja "${name.trim()}" criada.`);
      await qc.invalidateQueries({ queryKey: CENTRAL_STORES_KEY });
      onDone();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      className="grid gap-4 border-b bg-secondary/50 px-5 py-5 md:grid-cols-3"
    >
      <div className="space-y-1.5">
        <Label htmlFor="store-name">Nome da loja</Label>
        <Input
          id="store-name"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ex.: Loja da Ana"
          autoFocus
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="store-slug">Endereço (subdomínio)</Label>
        <Input
          id="store-slug"
          value={finalSlug}
          maxLength={40}
          onChange={(e) => {
            setSlugEdited(true);
            setSlug(e.target.value.toLowerCase());
          }}
          placeholder="loja-da-ana"
          aria-invalid={Boolean(slugError)}
        />
        <p className={`text-xs ${slugError ? "text-destructive" : "text-muted-foreground"}`}>
          {slugError ?? "Será usado no endereço da loja quando os domínios forem ativados."}
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="store-owner">E-mail do dono (opcional)</Label>
        <Input
          id="store-owner"
          type="email"
          value={ownerEmail}
          onChange={(e) => setOwnerEmail(e.target.value)}
          placeholder="dono@email.com"
        />
        <p className="text-xs text-muted-foreground">A pessoa precisa já ter conta no site.</p>
      </div>
      <div className="flex gap-2 md:col-span-3">
        <Button type="submit" disabled={saving}>
          {saving ? "Criando…" : "Criar loja"}
        </Button>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
