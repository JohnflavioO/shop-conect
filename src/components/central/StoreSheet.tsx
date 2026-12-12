import { useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CalendarPlus,
  Clock,
  ExternalLink,
  Gift,
  Globe,
  History,
  PauseCircle,
  PlayCircle,
  Trash2,
  UserPlus,
  XCircle,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { getSupabase } from "@/lib/supabase";
import { storeAddress } from "@/lib/platformHost";
import { brl, usePlans } from "@/lib/plans";
import { storeSituation } from "@/lib/storeSituation";
import { storeStatus, SUSPENSION_LABEL, type SuspensionReason } from "@/lib/centralOps";
import { StoreSubscription } from "@/components/central/StoreSubscription";
import { StoreFeatureGrants } from "@/components/central/StoreFeatureGrants";
import type { CentralStore } from "@/components/central/CentralPage";

export const BEWE_STORE_ID = "00000000-0000-4000-8000-000000000001";
const CENTRAL_KEY = ["central"] as const;
const logKey = (id: string) => ["central", "store-log", id] as const;
const ROLE = { owner: "Dono", admin: "Administrador" } as const;
const date = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");
const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/** Endereço principal: o domínio próprio ou o automático <endereço>.shopconect.com.br. */
export const mainAddress = (s: Pick<CentralStore, "domains" | "slug">) =>
  s.domains[0] ?? storeAddress(s.slug);

/** Registra no histórico da loja o que a Central fez. */
export async function logStoreAction(storeId: string, action: string, detail = "") {
  const sb = getSupabase();
  const { data } = await sb.auth.getUser();
  await sb.from("platform_store_log").insert({
    store_id: storeId,
    actor_id: data.user?.id,
    actor_email: data.user?.email ?? null,
    action,
    detail: detail.slice(0, 500),
  });
}

type StoreStatus = CentralStore["status"];

/** Muda a loja de situação (no ar, suspensa, cancelada). Suspensão grava o motivo principal. */
export async function changeStoreStatus(
  store: CentralStore,
  status: StoreStatus,
  reason: string,
  code: SuspensionReason = "manual",
) {
  const { error } = await getSupabase().rpc("platform_set_store_status", {
    p_store: store.id,
    p_status: status,
    p_reason: status === "suspended" ? code : null,
    p_note: reason || null,
  });
  if (error) throw new Error(error.message);
  const action = {
    active: "Reativou a loja",
    suspended: "Suspendeu a loja",
    canceled: "Cancelou a loja",
  }[status];
  await logStoreAction(
    store.id,
    action,
    status === "suspended" ? `${SUSPENSION_LABEL[code]}: ${reason}` : reason,
  );
}

/** Estende o teste grátis a partir de hoje ou do fim atual, o que for depois. */
export async function extendTrial(store: CentralStore, days: number) {
  const from = Math.max(
    Date.now(),
    store.trial_ends_at ? new Date(store.trial_ends_at).getTime() : 0,
  );
  const end = new Date(from + days * 86_400_000);
  end.setHours(23, 59, 59, 0);
  const sb = getSupabase();
  const { error } = await sb
    .from("store_subscriptions")
    .upsert(
      { store_id: store.id, status: "trialing", trial_ends_at: end.toISOString() },
      { onConflict: "store_id" },
    );
  if (error) throw new Error(error.message);
  let detail = `+${days} dias, até ${date(end.toISOString())}`;
  if (store.status === "suspended") {
    const { error: e2 } = await sb.rpc("platform_set_store_status", {
      p_store: store.id,
      p_status: "active",
    });
    if (e2) throw new Error(e2.message);
    detail += "; loja voltou ao ar";
  }
  await logStoreAction(store.id, "Estendeu o teste", detail);
  return end;
}

export function StoreSheet({
  store,
  open,
  onOpenChange,
}: {
  store: CentralStore | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto p-0 sm:max-w-xl">
        {store && <StoreSheetBody store={store} />}
      </SheetContent>
    </Sheet>
  );
}

function StoreSheetBody({ store }: { store: CentralStore }) {
  const plans = usePlans();
  const plan = plans.data?.find((p) => p.id === store.plan_id);
  const situation = storeSituation(store);
  const view = storeStatus(store);
  const owners = store.members.filter((m) => m.role === "owner");
  const address = mainAddress(store);
  const isBewe = store.id === BEWE_STORE_ID;

  return (
    <div className="divide-y">
      <SheetHeader className="space-y-2 p-6 text-left">
        <div className="flex flex-wrap items-center gap-2">
          <SheetTitle className="text-xl">{store.name}</SheetTitle>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${situation.tone}`}
          >
            {situation.label}
          </span>
        </div>
        <SheetDescription>{situation.detail}</SheetDescription>
        <StatusLines view={view} internal={store.internal === true} />
        <div className="flex flex-wrap gap-2 pt-1">
          <a
            href={`https://${address}/admin`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-medium hover:bg-secondary"
          >
            <ExternalLink className="size-4" /> Painel da loja
          </a>
          <a
            href={`https://${address}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-medium hover:bg-secondary"
          >
            <Globe className="size-4" /> Ver vitrine
          </a>
        </div>
      </SheetHeader>

      <Block title="Resumo">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
          <Info
            label="Plano"
            value={plan ? `${plan.name} · ${brl(plan.price_monthly)}/mês` : "Sem plano"}
          />
          <Info label="Dono" value={owners.map((o) => o.email).join(", ") || "Ninguém ainda"} />
          <Info label="Criada em" value={date(store.created_at)} />
          <Info label="Endereço" value={address} />
          <Info
            label="Produtos publicados"
            value={`${store.published_products} de ${store.products}`}
          />
          <Info label="Vendas pagas" value={`${store.paid_orders} · ${brl(store.paid_total)}`} />
        </dl>
      </Block>

      {!isBewe && <QuickActions store={store} />}

      <Block title="Plano e assinatura">
        <StoreSubscription
          key={`${store.plan_id}-${store.subscription_status}-${store.trial_ends_at}-${store.current_period_end}-${store.setup_fee_status}`}
          storeId={store.id}
          planId={store.plan_id}
          status={store.subscription_status}
          trialEndsAt={store.trial_ends_at}
          periodEnd={store.current_period_end}
          setupFee={store.setup_fee_status ?? "none"}
          onSaved={(detail) => logStoreAction(store.id, "Editou a assinatura", detail)}
        />
      </Block>

      <Block title="Recursos liberados além do plano">
        <StoreFeatureGrants
          storeId={store.id}
          onChanged={(detail) => logStoreAction(store.id, "Recursos", detail)}
        />
      </Block>

      <Block title="Equipe">
        <StoreTeam store={store} />
      </Block>

      <Block title="Observações internas">
        <StoreNotes storeId={store.id} />
      </Block>

      <Block title="Histórico" icon={<History className="size-4" />}>
        <StoreLog storeId={store.id} />
      </Block>

      {!isBewe && (
        <Block title="Zona de perigo">
          <DeleteStore store={store} />
        </Block>
      )}
    </div>
  );
}

function Block({
  title,
  icon,
  children,
}: {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3 p-6">
      <h3 className="flex items-center gap-2 text-sm font-bold">
        {icon}
        {title}
      </h3>
      {children}
    </section>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate font-medium" title={value}>
        {value}
      </dd>
    </div>
  );
}

type Pending = { status: StoreStatus; title: string; button: string } | null;

function QuickActions({ store }: { store: CentralStore }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [reason, setReason] = useState("");
  const [code, setCode] = useState<SuspensionReason>("manual");
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: CENTRAL_KEY }),
      qc.invalidateQueries({ queryKey: logKey(store.id) }),
    ]);

  const run = async (job: () => Promise<string>) => {
    setBusy(true);
    try {
      toast.success(await job());
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível concluir.");
    } finally {
      setBusy(false);
    }
  };

  const confirmStatus = (event: FormEvent) => {
    event.preventDefault();
    if (!pending) return;
    if (pending.status !== "active" && reason.trim().length < 3)
      return void toast.error("Escreva o motivo. Ele fica no histórico da loja.");
    const target = pending;
    void run(async () => {
      await changeStoreStatus(store, target.status, reason.trim(), code);
      setPending(null);
      setReason("");
      return target.status === "active"
        ? "Loja de volta ao ar."
        : `Loja ${target.status === "suspended" ? "suspensa" : "cancelada"}.`;
    });
  };

  const giveCourtesy = () =>
    run(async () => {
      if (!window.confirm(`Dar cortesia a "${store.name}"? A loja fica no ar sem cobrança.`))
        return "Nada mudou.";
      const { error } = await getSupabase()
        .from("store_subscriptions")
        .upsert({ store_id: store.id, status: "courtesy" }, { onConflict: "store_id" });
      if (error) throw new Error(error.message);
      await logStoreAction(store.id, "Deu cortesia");
      return "Cortesia ativada.";
    });

  const trialish = store.subscription_status === "trialing" || store.subscription_status === null;

  return (
    <Block title="Ações rápidas">
      <div className="flex flex-wrap gap-2">
        {trialish &&
          [7, 14, 30].map((d) => (
            <Button
              key={d}
              size="sm"
              variant="outline"
              className="gap-1.5"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const end = await extendTrial(store, d);
                  return `Teste estendido até ${date(end.toISOString())}.`;
                })
              }
            >
              <CalendarPlus className="size-4" /> Teste +{d} dias
            </Button>
          ))}
        {store.subscription_status !== "courtesy" && (
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            disabled={busy}
            onClick={() => void giveCourtesy()}
          >
            <Gift className="size-4" /> Dar cortesia
          </Button>
        )}
        {store.status === "active" ? (
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5 border-amber-300 text-amber-800 hover:bg-amber-50"
            disabled={busy}
            onClick={() =>
              setPending({ status: "suspended", title: "Suspender a loja", button: "Suspender" })
            }
          >
            <PauseCircle className="size-4" /> Suspender
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5 border-emerald-300 text-emerald-700 hover:bg-emerald-50"
            disabled={busy}
            onClick={() =>
              setPending({
                status: "active",
                title: "Colocar a loja de volta no ar",
                button: "Reativar",
              })
            }
          >
            <PlayCircle className="size-4" /> Reativar
          </Button>
        )}
        {store.status !== "canceled" && (
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5 text-slate-600"
            disabled={busy}
            onClick={() =>
              setPending({ status: "canceled", title: "Cancelar a loja", button: "Cancelar loja" })
            }
          >
            <XCircle className="size-4" /> Cancelar loja
          </Button>
        )}
      </div>
      {pending && (
        <form onSubmit={confirmStatus} className="space-y-2 rounded-lg border bg-secondary/50 p-3">
          <p className="text-sm font-semibold">{pending.title}</p>
          <p className="text-xs text-muted-foreground">
            {pending.status === "suspended"
              ? "A loja sai do ar; a equipe continua entrando no painel."
              : pending.status === "canceled"
                ? "A loja sai do ar e a equipe perde o acesso ao painel."
                : "A vitrine volta a abrir para os clientes."}
          </p>
          {pending.status === "suspended" && (
            <select
              aria-label="Motivo principal"
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              value={code}
              onChange={(e) => setCode(e.target.value as SuspensionReason)}
            >
              {(Object.keys(SUSPENSION_LABEL) as SuspensionReason[]).map((k) => (
                <option key={k} value={k}>
                  Motivo principal: {SUSPENSION_LABEL[k]}
                </option>
              ))}
            </select>
          )}
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={pending.status === "active" ? "Motivo (opcional)" : "Motivo (obrigatório)"}
            maxLength={300}
            autoFocus
            aria-label="Motivo"
          />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={busy}>
              {pending.button}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setPending(null)}>
              Voltar
            </Button>
          </div>
        </form>
      )}
    </Block>
  );
}

function StoreNotes({ storeId }: { storeId: string }) {
  const qc = useQueryClient();
  const notes = useQuery({
    queryKey: ["central", "notes", storeId],
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("store_subscriptions")
        .select("notes")
        .eq("store_id", storeId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data?.notes as string | undefined) ?? "";
    },
  });
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const value = draft ?? notes.data ?? "";

  const save = async () => {
    setSaving(true);
    const { error } = await getSupabase()
      .from("store_subscriptions")
      .upsert({ store_id: storeId, notes: value.slice(0, 500) }, { onConflict: "store_id" });
    setSaving(false);
    if (error) return void toast.error(error.message);
    toast.success("Observação salva.");
    setDraft(null);
    await qc.invalidateQueries({ queryKey: ["central", "notes", storeId] });
  };

  return (
    <div className="space-y-2">
      <Textarea
        value={value}
        onChange={(e) => setDraft(e.target.value)}
        maxLength={500}
        rows={3}
        placeholder="Ex.: combinou pagar dia 15; prefere contato pelo WhatsApp."
        aria-label="Observações internas"
      />
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">Só a Central vê. {value.length}/500</p>
        <Button
          size="sm"
          variant="outline"
          disabled={saving || draft === null}
          onClick={() => void save()}
        >
          {saving ? "Salvando…" : "Salvar"}
        </Button>
      </div>
    </div>
  );
}

type LogRow = {
  id: string;
  action: string;
  detail: string;
  actor_email: string | null;
  created_at: string;
};

function StoreLog({ storeId }: { storeId: string }) {
  const log = useQuery({
    queryKey: logKey(storeId),
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("platform_store_log")
        .select("id, action, detail, actor_email, created_at")
        .eq("store_id", storeId)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) {
        if (/platform_store_log/.test(error.message))
          throw new Error("Rode a atualização 20261228120000_historico_da_central no Supabase.");
        throw new Error(error.message);
      }
      return (data ?? []) as LogRow[];
    },
    retry: false,
  });
  if (log.isLoading) return <p className="text-sm text-muted-foreground">Carregando…</p>;
  if (log.error) return <p className="text-sm text-destructive">{(log.error as Error).message}</p>;
  if (!log.data?.length)
    return <p className="text-sm text-muted-foreground">Nenhuma ação registrada ainda.</p>;
  return (
    <ol className="space-y-3 border-l pl-4">
      {log.data.map((r) => (
        <li key={r.id} className="text-sm">
          <p className="font-medium">
            {r.action}
            {r.detail && <span className="font-normal text-muted-foreground"> · {r.detail}</span>}
          </p>
          <p className="text-xs text-muted-foreground">
            {dateTime(r.created_at)}
            {r.actor_email && ` · ${r.actor_email}`}
          </p>
        </li>
      ))}
    </ol>
  );
}

type Member = CentralStore["members"][number];

function StoreTeam({ store }: { store: CentralStore }) {
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"owner" | "admin">("admin");
  const [saving, setSaving] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: CENTRAL_KEY });

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim()) return void toast.error("Informe o e-mail.");
    setSaving(true);
    const { error } = await getSupabase().rpc("platform_add_store_member", {
      p_store: store.id,
      p_email: email.trim(),
      p_role: role,
    });
    setSaving(false);
    if (error) return void toast.error(error.message);
    await logStoreAction(store.id, "Deu acesso ao painel", `${email.trim()} · ${ROLE[role]}`);
    toast.success("Acesso liberado ao painel da loja.");
    setEmail("");
    await refresh();
  };

  const remove = async (member: Member) => {
    if (!window.confirm(`Tirar o acesso de ${member.email} ao painel de "${store.name}"?`)) return;
    const { error } = await getSupabase().rpc("platform_remove_store_member", {
      p_store: store.id,
      p_user: member.user_id,
    });
    if (error) return void toast.error(error.message);
    await logStoreAction(store.id, "Tirou acesso ao painel", member.email);
    toast.success("Acesso removido.");
    await refresh();
  };

  return (
    <div className="space-y-4">
      {store.members.length === 0 ? (
        <p className="text-sm text-muted-foreground">Ninguém administra esta loja ainda.</p>
      ) : (
        <ul className="space-y-1.5">
          {store.members.map((m) => (
            <li
              key={m.user_id}
              className="flex items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 text-sm"
            >
              <span className="min-w-0 truncate">
                {m.email} <span className="text-xs text-muted-foreground">· {ROLE[m.role]}</span>
              </span>
              <button
                onClick={() => void remove(m)}
                className="text-slate-400 hover:text-destructive"
                aria-label={`Remover ${m.email}`}
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {store.pending_domains.length > 0 && (
        <p className="flex items-center gap-1.5 text-xs text-amber-800">
          <Clock className="size-3.5" /> {store.pending_domains.join(", ")} · aguardando DNS
        </p>
      )}
      <form onSubmit={add} className="flex flex-wrap gap-2">
        <Input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="e-mail da conta"
          aria-label="E-mail da conta"
          className="min-w-[200px] flex-1"
        />
        <select
          value={role}
          onChange={(e) => setRole(e.target.value as "owner" | "admin")}
          className="h-9 rounded-lg border border-border bg-card px-2 text-sm"
          aria-label="Papel"
        >
          <option value="admin">Administrador</option>
          <option value="owner">Dono</option>
        </select>
        <Button type="submit" size="sm" disabled={saving} className="h-9 gap-1.5">
          <UserPlus className="size-4" /> {saving ? "Liberando…" : "Liberar acesso"}
        </Button>
      </form>
      <p className="text-xs text-muted-foreground">A pessoa precisa já ter conta no site.</p>
    </div>
  );
}

/** Exclui a loja de vez. Só loja sem pedidos; com pedidos, a Central suspende. */
function DeleteStore({ store }: { store: CentralStore }) {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [asking, setAsking] = useState(false);

  const remove = async () => {
    setDeleting(true);
    const { error } = await getSupabase().rpc("platform_delete_store", {
      p_store: store.id,
      p_slug: confirm.trim(),
    });
    setDeleting(false);
    if (error) return void toast.error(error.message);
    toast.success(`Loja "${store.name}" excluída.`);
    await qc.invalidateQueries({ queryKey: CENTRAL_KEY });
  };

  return (
    <div className="rounded-lg border border-red-200 bg-red-50/50 p-4">
      <p className="text-sm font-semibold text-red-800">Excluir loja</p>
      <p className="mt-1 text-xs text-red-700/80">
        Apaga a loja, os produtos, as configurações e a assinatura. Não dá para desfazer. Loja com
        pedidos não pode ser excluída: use "Cancelar loja".
      </p>
      {asking ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Input
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder={`Digite ${store.slug} para confirmar`}
            className="h-9 max-w-xs bg-white"
            aria-label="Endereço da loja para confirmar a exclusão"
          />
          <Button
            size="sm"
            variant="destructive"
            disabled={deleting || confirm.trim() !== store.slug}
            onClick={() => void remove()}
          >
            {deleting ? "Excluindo…" : "Excluir de vez"}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setAsking(false)}>
            Voltar
          </Button>
        </div>
      ) : (
        <Button
          size="sm"
          variant="outline"
          className="mt-3 border-red-300 text-red-700 hover:bg-red-100"
          onClick={() => setAsking(true)}
        >
          Excluir loja
        </Button>
      )}
    </div>
  );
}

/** Loja, assinatura e teste separados; todos os problemas atuais. */
function StatusLines({
  view,
  internal,
}: {
  view: ReturnType<typeof storeStatus>;
  internal: boolean;
}) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
      <dt className="text-muted-foreground">Loja</dt>
      <dd>
        {view.store.label}
        {internal ? " · interna (fora da receita)" : ""}
        {view.store.reason ? ` · motivo: ${view.store.reason}` : ""}
        {view.store.since ? ` · desde ${date(view.store.since)}` : ""}
        {view.store.source ? ` · por ${view.store.source}` : ""}
      </dd>
      <dt className="text-muted-foreground">Assinatura</dt>
      <dd>{view.subscription.label}</dd>
      {view.trial?.endsAt && (
        <>
          <dt className="text-muted-foreground">Teste</dt>
          <dd>até {date(view.trial.endsAt)}</dd>
        </>
      )}
      {view.problems.length > 0 && (
        <>
          <dt className="text-muted-foreground">Problemas</dt>
          <dd className="text-amber-800">{view.problems.join(" · ")}</dd>
        </>
      )}
    </dl>
  );
}
