import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarPlus, CheckCircle2, Clock3, Mail, PanelRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getSupabase } from "@/lib/supabase";
import {
  attentionQueue,
  centralMetrics,
  internalWarnings,
  type AttentionGroup,
  type AttentionItem,
  type Snooze,
} from "@/lib/centralOps";
import { extendTrial, StoreSheet } from "@/components/central/StoreSheet";
import type { CentralStore } from "@/components/central/CentralPage";

const brl = (v: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
const SNOOZE_KEY = ["central", "snoozes"] as const;
const LEVEL = {
  urgent: { label: "Urgente", dot: "bg-red-500" },
  soon: { label: "Próximos 7 dias", dot: "bg-sky-500" },
  setup: { label: "Configuração incompleta", dot: "bg-amber-400" },
} as const;

/** Visão geral: fila de ação por loja e métricas com definição. */
export function CentralOverview({ rows, onOpen }: { rows: CentralStore[]; onOpen: () => void }) {
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const snoozes = useQuery({
    queryKey: SNOOZE_KEY,
    retry: false,
    queryFn: async (): Promise<Snooze[]> => {
      const { data, error } = await getSupabase()
        .from("central_attention_snoozes")
        .select("store_id,kind,until")
        .gt("until", new Date().toISOString());
      if (error) throw new Error("Rode a migração 20270103120000_central_fila_e_historico.");
      return data as Snooze[];
    },
  });
  const now = Date.now();
  const queue = useMemo(
    () => attentionQueue(rows, snoozes.data ?? [], now),
    [rows, snoozes.data, now],
  );
  const internal = useMemo(
    () => internalWarnings(rows, snoozes.data ?? [], now),
    [rows, snoozes.data, now],
  );
  const m = useMemo(() => centralMetrics(rows, now), [rows, now]);
  const opened = rows.find((s) => s.id === openId) ?? null;
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["central"] }),
      qc.invalidateQueries({ queryKey: SNOOZE_KEY }),
    ]);

  return (
    <>
      <section className="rounded-xl border bg-card shadow-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b px-5 py-4">
          <h2 className="text-base font-bold">
            {queue.length === 0
              ? "Nada pede ação agora"
              : `Hoje: ${queue.length} loja${queue.length === 1 ? "" : "s"} pede${queue.length === 1 ? "" : "m"} ação`}
          </h2>
          <button
            onClick={onOpen}
            className="text-sm font-semibold text-emerald-700 hover:underline"
          >
            Ver todas as lojas
          </button>
        </div>
        {snoozes.isError && (
          <p className="px-5 pt-3 text-xs text-destructive">{snoozes.error.message}</p>
        )}
        {queue.length === 0 ? (
          <p className="flex items-center gap-2 px-5 py-6 text-sm text-muted-foreground">
            <CheckCircle2 className="size-4 text-[#1fcf96]" /> Nenhum teste acabando, atraso ou loja
            sem configurar.
          </p>
        ) : (
          <ul className="divide-y">
            {queue.map((g) => (
              <QueueRow key={g.store.id} group={g} onOpen={setOpenId} onDone={refresh} />
            ))}
          </ul>
        )}
      </section>

      <Metrics m={m} />

      {internal.length > 0 && (
        <section className="rounded-xl border border-dashed bg-card shadow-sm">
          <h2 className="border-b px-5 py-3 text-sm font-bold">
            Lojas internas{" "}
            <span className="font-normal text-muted-foreground">· fora dos números</span>
          </h2>
          <ul className="divide-y">
            {internal.map((g) => (
              <QueueRow key={g.store.id} group={g} onOpen={setOpenId} onDone={refresh} />
            ))}
          </ul>
        </section>
      )}

      <StoreSheet
        store={opened}
        open={opened !== null}
        onOpenChange={(o) => !o && setOpenId(null)}
      />
    </>
  );
}

function QueueRow({
  group,
  onOpen,
  onDone,
}: {
  group: AttentionGroup;
  onOpen: (id: string) => void;
  onDone: () => Promise<unknown>;
}) {
  const store = group.store as CentralStore;
  const [snoozing, setSnoozing] = useState<AttentionItem | null>(null);
  const [busy, setBusy] = useState(false);
  const owner = store.members?.find((x) => x.role === "owner") ?? store.members?.[0];
  const trial = group.items.find((i) => i.kind === "trial_over" || i.kind === "trial_ending");

  const extend = async () => {
    setBusy(true);
    try {
      await extendTrial(store, 7);
      toast.success("Teste estendido por 7 dias.");
      await onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível estender.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="px-5 py-3">
      <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-medium">
            <span className={`size-2 shrink-0 rounded-full ${LEVEL[group.level].dot}`} />
            <span className="truncate">{store.name}</span>
            <span className="text-xs font-normal text-muted-foreground">
              {store.plan_name ?? "sem plano"}
            </span>
          </p>
          <ul className="mt-1 space-y-0.5 pl-4 text-sm">
            {group.items.map((i) => (
              <li key={i.kind} className="flex flex-wrap items-center gap-x-2">
                <span className={i.level === "urgent" ? "text-red-700" : "text-foreground"}>
                  {i.text}
                  {i.amount ? ` · ${brl(i.amount)}` : ""}
                </span>
                <button
                  className="text-xs text-muted-foreground underline-offset-2 hover:underline"
                  onClick={() => setSnoozing(i)}
                >
                  adiar
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 pl-4 md:pl-0">
          {trial && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void extend()}>
              <CalendarPlus className="size-4" /> Estender 7 dias
            </Button>
          )}
          {owner?.email && (
            <a
              href={`mailto:${owner.email}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-sm font-medium hover:bg-secondary"
            >
              <Mail className="size-4" /> Falar
            </a>
          )}
          <Button size="sm" onClick={() => onOpen(store.id)}>
            <PanelRight className="size-4" /> {trial ? "Cobrar ou suspender" : "Abrir ficha"}
          </Button>
        </div>
      </div>
      {snoozing && (
        <SnoozeForm
          storeId={store.id}
          item={snoozing}
          onClose={() => setSnoozing(null)}
          onDone={onDone}
        />
      )}
    </li>
  );
}

function SnoozeForm({
  storeId,
  item,
  onClose,
  onDone,
}: {
  storeId: string;
  item: AttentionItem;
  onClose: () => void;
  onDone: () => Promise<unknown>;
}) {
  const [reason, setReason] = useState("");
  const [until, setUntil] = useState(
    new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10),
  );
  const save = async () => {
    if (reason.trim().length < 3) return void toast.error("Escreva o motivo do adiamento.");
    const { error } = await getSupabase()
      .from("central_attention_snoozes")
      .insert({
        store_id: storeId,
        kind: item.kind,
        reason: reason.trim(),
        until: new Date(`${until}T08:00:00`).toISOString(),
      });
    if (error) return void toast.error(error.message);
    toast.success("Item adiado.");
    onClose();
    await onDone();
  };
  return (
    <div className="mt-2 grid gap-2 rounded-lg border bg-secondary/50 p-3 text-sm sm:grid-cols-[2fr_1fr_auto_auto]">
      <Input
        aria-label="Motivo do adiamento"
        placeholder={`Adiar "${item.text}": motivo`}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        autoFocus
      />
      <Input
        aria-label="Volta em"
        type="date"
        value={until}
        min={new Date().toISOString().slice(0, 10)}
        onChange={(e) => setUntil(e.target.value)}
      />
      <Button size="sm" onClick={() => void save()}>
        <Clock3 className="size-4" /> Adiar
      </Button>
      <Button size="sm" variant="outline" onClick={onClose}>
        Voltar
      </Button>
    </div>
  );
}

function Metrics({ m }: { m: ReturnType<typeof centralMetrics> }) {
  const tiles: { label: string; value: string; hint: string }[] = [
    { label: "Ativas pagantes", value: String(m.payingActive), hint: "no ar, em dia ou cortesia" },
    { label: "Em teste", value: String(m.trialing), hint: "no ar, teste no prazo" },
    {
      label: "No ar com pendência",
      value: String(m.livePending),
      hint: "teste acabou, atraso ou sem plano",
    },
    { label: "Suspensas", value: String(m.suspended), hint: "pelo motivo registrado" },
    { label: "Canceladas", value: String(m.canceled), hint: "fora do ar" },
    {
      label: "Receita mensal em dia",
      value: brl(m.mrr),
      hint: "valor contratado das assinaturas em dia",
    },
    {
      label: "Receita em risco",
      value: brl(m.mrrAtRisk),
      hint: `soma das mensalidades em atraso · ${m.pastDueCount} loja${m.pastDueCount === 1 ? "" : "s"}`,
    },
  ];
  return (
    <section className="rounded-xl border bg-card shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b px-5 py-3">
        <h2 className="text-sm font-bold">Lojas externas: {m.total}</h2>
        <p className="text-xs text-muted-foreground">
          {m.live} no ar · {m.payingActive} + {m.trialing} + {m.livePending} + {m.suspended} +{" "}
          {m.canceled} = {m.total}
          {m.internal > 0
            ? ` · ${m.internal} interna${m.internal === 1 ? "" : "s"} fora dos números`
            : ""}
        </p>
      </div>
      <dl className="grid grid-cols-2 divide-x divide-y sm:grid-cols-4 xl:grid-cols-7">
        {tiles.map((t) => (
          <div key={t.label} className="p-4">
            <dt className="text-xs font-medium text-muted-foreground">{t.label}</dt>
            <dd className="mt-1 text-xl font-bold tabular-nums">{t.value}</dd>
            <dd className="mt-0.5 text-[11px] leading-tight text-muted-foreground">{t.hint}</dd>
          </div>
        ))}
      </dl>
      <p className="border-t px-5 py-2 text-[11px] text-muted-foreground">
        Recebido no mês e conversão de teste para pago aparecem quando houver histórico real
        (faturas no PR Central 3; histórico de situação gravado desde esta versão).
      </p>
    </section>
  );
}
