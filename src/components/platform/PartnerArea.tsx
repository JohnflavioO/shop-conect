import { useEffect, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BriefcaseBusiness,
  Copy,
  LayoutDashboard,
  Loader2,
  LogOut,
  MousePointerClick,
  Store,
  TrendingUp,
  UserPlus,
  UserRound,
  Wallet,
} from "lucide-react";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { PartnerAccount, usePartnerAccount } from "@/components/platform/PartnerAccount";
import { PartnerAvatar } from "@/components/platform/PartnerAvatar";
import { PartnerKit } from "@/components/platform/PartnerKit";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { dateLabel, type PartnerAccountData } from "@/lib/partnerPayouts";
import {
  cents,
  monthLabel,
  partnerStoreSituation,
  pctLabel,
  referralLink,
  storeCommissionStatus,
  type PartnerDashboard,
} from "@/lib/partners";

const KEY = ["parceiro", "painel"] as const;
const TONE = {
  good: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  warn: "bg-amber-50 text-amber-800 ring-amber-200",
  danger: "bg-red-50 text-red-700 ring-red-200",
  neutral: "bg-slate-100 text-slate-700 ring-slate-200",
} as const;

/** Sessão atual: undefined enquanto confere, null sem login. */
function useSessionUser() {
  const [user, setUser] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!isSupabaseConfigured()) return setUser(null);
    const sb = getSupabase();
    void sb.auth.getSession().then(({ data }) => setUser(data.session?.user.id ?? null));
    const { data } = sb.auth.onAuthStateChange((_e, session) => setUser(session?.user.id ?? null));
    return () => data.subscription.unsubscribe();
  }, []);
  return user;
}

function Shell({ children, onSignOut }: { children: React.ReactNode; onSignOut?: () => void }) {
  return (
    <div className="platform-ui min-h-screen bg-[#f5f7f9] text-[#0b1220] antialiased">
      <header className="border-b bg-[#0b1220]">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-4">
          <a href="/" aria-label="Site da Shopconect">
            <img
              src="/shopconect/logo-shopconect.png"
              alt="Shopconect"
              width={1059}
              height={237}
              className="h-8 w-auto"
            />
          </a>
          <div className="flex items-center gap-3">
            <span className="rounded-full bg-[#1fcf96] px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#0b1220]">
              Parceiro
            </span>
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-white/80 hover:text-white"
              >
                <LogOut className="size-4" /> Sair
              </button>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-5 py-8">{children}</main>
    </div>
  );
}

function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!isSupabaseConfigured()) return setError("O sistema ainda não está configurado.");
    setBusy(true);
    const { error: err } = await getSupabase().auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setBusy(false);
    setPassword("");
    if (err) setError("E-mail ou senha incorretos.");
  };
  return (
    <form
      onSubmit={(e) => void submit(e)}
      className="mx-auto max-w-sm space-y-4 rounded-xl border bg-white p-6 shadow-sm"
    >
      <div>
        <h1 className="text-xl font-bold">Área do parceiro</h1>
        <p className="mt-1 text-sm text-slate-600">
          Entre com o e-mail e a senha que você criou pelo convite.
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="parceiro-email">E-mail</Label>
        <Input
          id="parceiro-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="parceiro-senha">Senha</Label>
        <PasswordInput
          id="parceiro-senha"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={busy}>
        {busy && <Loader2 className="size-4 animate-spin" />} Entrar
      </Button>
      <Link
        to="/recuperar-senha"
        search={{ de: "parceiro" }}
        className="block text-center text-sm text-slate-600 hover:underline"
      >
        Esqueci a senha
      </Link>
    </form>
  );
}

function Kpi({ icon: Icon, label, value }: { icon: typeof Store; label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-white p-4">
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
        <Icon className="size-4 text-[#0a7d57]" /> {label}
      </p>
      <p className="mt-2 text-2xl font-bold tabular-nums">{value}</p>
    </div>
  );
}

type Funnel = { clicks: number; signups: number; stores: number };

/** Funil do link: cliques → abriram o cadastro → lojas criadas (30 dias e total). */
function LinkFunnel() {
  const q = useQuery({
    queryKey: [...KEY, "funil"],
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("my_partner_funnel");
      if (error) throw new Error("funil");
      return data as { last_30_days: Funnel; total: Funnel } | null;
    },
  });
  if (!q.data) return null;
  const f = q.data.last_30_days;
  const steps = [
    {
      icon: MousePointerClick,
      label: "Cliques no seu link",
      value: f.clicks,
      total: q.data.total.clicks,
    },
    { icon: UserPlus, label: "Abriram o cadastro", value: f.signups, total: q.data.total.signups },
    { icon: Store, label: "Lojas criadas", value: f.stores, total: q.data.total.stores },
  ];
  return (
    <section className="rounded-xl border bg-white p-5">
      <h2 className="text-sm font-bold">Seu link nos últimos 30 dias</h2>
      <p className="mt-1 text-xs text-slate-500">
        Cada pessoa conta uma vez por etapa. Use para ver se a divulgação está trazendo lojistas.
      </p>
      <ol className="mt-4 grid gap-3 sm:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.label} className="relative rounded-lg bg-slate-50 p-4">
            <p className="flex items-center gap-2 text-xs font-semibold text-slate-500">
              <s.icon className="size-4 text-[#0a7d57]" /> {i + 1}. {s.label}
            </p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{s.value}</p>
            <p className="text-xs text-slate-500">desde o início: {s.total}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function PartnerHome({ data }: { data: PartnerDashboard }) {
  const [tab, setTab] = useState<"resumo" | "kit" | "conta">("resumo");
  const link = referralLink(typeof window === "undefined" ? "" : window.location.origin, data.code);
  const tabs = [
    { id: "resumo" as const, label: "Resumo e comissões", icon: LayoutDashboard },
    { id: "kit" as const, label: "Kit de vendas", icon: BriefcaseBusiness },
    { id: "conta" as const, label: "Minha conta", icon: UserRound },
  ];
  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Área do parceiro"
        className="flex flex-col gap-1 rounded-lg border bg-white p-1 sm:flex-row"
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`inline-flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-semibold ${tab === t.id ? "bg-[#0b1220] text-white" : "text-slate-600 hover:bg-slate-100"}`}
          >
            <t.icon className="size-4" /> {t.label}
          </button>
        ))}
      </div>
      {tab === "resumo" && <Dashboard data={data} onAccount={() => setTab("conta")} />}
      {tab === "kit" && <PartnerKit link={link} name={data.name} />}
      {tab === "conta" && <PartnerAccount />}
    </div>
  );
}

function PayoutCell({ m }: { m: PartnerAccountData["months"][number] | undefined }) {
  const text = !m
    ? "—"
    : m.open_cents > 0
      ? `Previsto para ${dateLabel(m.due_on)}`
      : m.paid_on
        ? `Pago em ${dateLabel(m.paid_on)}`
        : "—";
  return <td className="whitespace-nowrap px-5 py-2 text-xs text-slate-600">{text}</td>;
}

function Dashboard({ data, onAccount }: { data: PartnerDashboard; onAccount: () => void }) {
  const account = usePartnerAccount().data;
  const payout = new Map((account?.months ?? []).map((m) => [m.month, m]));
  const link = referralLink(typeof window === "undefined" ? "" : window.location.origin, data.code);
  const thisMonth = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 7);
  const month = data.months.find((m) => m.month === thisMonth);
  const total = data.months.reduce((sum, m) => sum + m.commission_cents, 0);
  const paying = data.stores.filter((s) => s.subscription_status === "active").length;
  const copy = () =>
    void navigator.clipboard.writeText(link).then(
      () => toast.success("Link copiado."),
      () => toast.error("Não foi possível copiar."),
    );
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <PartnerAvatar name={data.name} path={account?.avatar_path} className="size-14 text-lg" />
        <div>
          <h1 className="text-2xl font-bold">Olá, {data.name.split(" ")[0]}!</h1>
          <p className="mt-1 text-sm text-slate-600">
            {data.commission_pct === null
              ? "Você ganha a comissão do plano a cada pagamento das lojas que indicou, enquanto elas seguirem pagando."
              : `Você tem comissão especial de ${pctLabel(Number(data.commission_pct))} sobre cada pagamento das lojas que indicou, em qualquer plano.`}{" "}
            A comissão é confirmada quando o pagamento da loja entra.
          </p>
        </div>
      </div>
      {account && !account.account && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p>Cadastre sua chave Pix para receber as comissões.</p>
          <Button size="sm" variant="outline" onClick={onAccount}>
            Cadastrar chave Pix
          </Button>
        </div>
      )}

      <section className="rounded-xl border bg-white p-5">
        <h2 className="text-sm font-bold">Seu link de indicação</h2>
        <p className="mt-1 text-sm text-slate-600">
          Envie este link. Quem criar a loja por ele fica ligado a você.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 break-all rounded-lg bg-slate-100 px-3 py-2 text-sm">
            {link}
          </code>
          <Button onClick={copy} className="gap-2 bg-[#1fcf96] text-[#0b1220] hover:bg-[#19b884]">
            <Copy className="size-4" /> Copiar link
          </Button>
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-3">
        <Kpi
          icon={Store}
          label="Lojas indicadas"
          value={`${data.stores.length} (${paying} pagando)`}
        />
        <Kpi
          icon={TrendingUp}
          label="Comissão neste mês"
          value={cents(month?.commission_cents ?? 0)}
        />
        <Kpi icon={Wallet} label="Comissão total" value={cents(total)} />
      </div>

      <LinkFunnel />

      {data.plans.length > 0 && (
        <section className="rounded-xl border bg-white">
          <h2 className="border-b px-5 py-3 text-sm font-bold">Quanto você ganha por plano</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-slate-500">
                  <th className="px-5 py-2 font-semibold">Plano</th>
                  <th className="px-5 py-2 text-right font-semibold">Mensalidade</th>
                  <th className="px-5 py-2 text-right font-semibold">Comissão</th>
                  <th className="px-5 py-2 text-right font-semibold">Você ganha por mês</th>
                  <th className="px-5 py-2 text-right font-semibold">No semestral</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.plans.map((p) => (
                  <tr key={p.id}>
                    <td className="px-5 py-2 font-medium">{p.name}</td>
                    <td className="px-5 py-2 text-right tabular-nums">
                      {cents(Math.round(Number(p.price_monthly) * 100))}
                    </td>
                    <td className="px-5 py-2 text-right tabular-nums">
                      {pctLabel(Number(p.commission_pct))}
                    </td>
                    <td className="px-5 py-2 text-right font-semibold tabular-nums text-[#0a7d57]">
                      {cents(p.monthly_commission_cents)}
                    </td>
                    <td className="px-5 py-2 text-right tabular-nums text-slate-600">
                      {p.semiannual_commission_cents === null
                        ? "—"
                        : cents(p.semiannual_commission_cents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t px-5 py-3 text-xs text-slate-500">
            Recorrente: a cada mensalidade paga pela loja indicada. No semestral, a comissão vem de
            uma vez sobre o valor dos 6 meses. Mês sem pagamento não gera comissão.
          </p>
        </section>
      )}

      <section className="rounded-xl border bg-white">
        <h2 className="border-b px-5 py-3 text-sm font-bold">Suas lojas</h2>
        {data.stores.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-600">
            Nenhuma loja ainda. Quando alguém criar a loja pelo seu link, ela aparece aqui.
          </p>
        ) : (
          <ul className="divide-y">
            {data.stores.map((s) => {
              const sit = partnerStoreSituation(s);
              const com = storeCommissionStatus(s);
              return (
                <li
                  key={`${s.slug}-${s.linked_at}`}
                  className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm"
                >
                  <span className="min-w-0 flex-1 truncate font-semibold">{s.name}</span>
                  <span className="text-slate-600">{s.plan ?? "—"}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${TONE[sit.tone]}`}
                  >
                    {sit.label}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${TONE[com.tone]}`}
                  >
                    {com.label}
                  </span>
                  <span className="text-xs text-slate-500">
                    desde {new Date(s.linked_at).toLocaleDateString("pt-BR")}
                    {s.total_commission_cents ? ` · total ${cents(s.total_commission_cents)}` : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="rounded-xl border bg-white">
        <h2 className="border-b px-5 py-3 text-sm font-bold">Comissões por mês</h2>
        {data.months.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-600">
            As comissões aparecem aqui quando as lojas indicadas pagarem a mensalidade.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-slate-500">
                  <th className="px-5 py-2 font-semibold">Mês</th>
                  <th className="px-5 py-2 text-right font-semibold">Pagamentos</th>
                  <th className="px-5 py-2 text-right font-semibold">Valor pago pelas lojas</th>
                  <th className="px-5 py-2 text-right font-semibold">Sua comissão</th>
                  {account && <th className="px-5 py-2 font-semibold">Recebimento</th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.months.map((m) => (
                  <tr key={m.month}>
                    <td className="px-5 py-2">{monthLabel(m.month)}</td>
                    <td className="px-5 py-2 text-right tabular-nums">{m.payments}</td>
                    <td className="px-5 py-2 text-right tabular-nums">{cents(m.paid_cents)}</td>
                    <td className="px-5 py-2 text-right font-semibold tabular-nums">
                      {cents(m.commission_cents)}
                    </td>
                    {account && <PayoutCell m={payout.get(m.month)} />}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="border-t px-5 py-3 text-xs text-slate-500">
          {account
            ? `As comissões de cada mês são pagas até o dia ${account.pay_day} do mês seguinte, na conta cadastrada em Minha conta.`
            : "O pagamento da comissão é combinado com a Shopconect."}
        </p>
      </section>

      {data.payments.length > 0 && (
        <section className="rounded-xl border bg-white">
          <h2 className="border-b px-5 py-3 text-sm font-bold">Últimas comissões confirmadas</h2>
          <ul className="divide-y">
            {data.payments.map((p) => (
              <li
                key={`${p.paid_at}-${p.store}`}
                className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm"
              >
                <span className="w-24 text-xs text-slate-500">
                  {new Date(p.paid_at).toLocaleDateString("pt-BR")}
                </span>
                <span className="min-w-0 flex-1 truncate font-medium">
                  {p.store}
                  <span className="font-normal text-slate-500">
                    {" "}
                    · {p.plan ?? "plano"}{" "}
                    {p.billing_cycle === "semiannual" ? "(semestral)" : "(mensal)"}
                  </span>
                </span>
                <span className="text-xs text-slate-500 tabular-nums">
                  {pctLabel(Number(p.pct))} de {cents(p.paid_cents)}
                </span>
                <span className="font-semibold tabular-nums text-[#0a7d57]">
                  {cents(p.commission_cents)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Área do parceiro de vendas: link de indicação, lojas indicadas e comissões. Só leitura. */
export function PartnerArea() {
  const qc = useQueryClient();
  const user = useSessionUser();
  const q = useQuery({
    queryKey: [...KEY, user],
    enabled: Boolean(user),
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("my_partner_dashboard");
      if (error) throw new Error("Não foi possível carregar a sua área.");
      return (data ?? null) as PartnerDashboard | null;
    },
  });
  const signOut = async () => {
    await getSupabase().auth.signOut();
    qc.removeQueries({ queryKey: KEY });
  };

  if (user === undefined || (user && q.isPending))
    return (
      <Shell>
        <p className="text-sm text-slate-600">Carregando…</p>
      </Shell>
    );
  if (!user)
    return (
      <Shell>
        <LoginForm />
      </Shell>
    );
  if (q.isError)
    return (
      <Shell onSignOut={() => void signOut()}>
        <p role="alert" className="text-sm text-red-700">
          {q.error instanceof Error ? q.error.message : "Erro ao carregar."}
        </p>
      </Shell>
    );
  if (!q.data)
    return (
      <Shell onSignOut={() => void signOut()}>
        <div className="mx-auto max-w-md rounded-xl border bg-white p-6 text-center">
          <h1 className="text-lg font-bold">Esta conta não é de parceiro ativo</h1>
          <p className="mt-2 text-sm text-slate-600">
            Se você é parceiro da Shopconect, fale com a equipe para liberar o seu acesso.
          </p>
        </div>
      </Shell>
    );
  return (
    <Shell onSignOut={() => void signOut()}>
      <PartnerHome data={q.data} />
    </Shell>
  );
}
