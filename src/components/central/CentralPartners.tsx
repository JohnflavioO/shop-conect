import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Check,
  Copy,
  Inbox,
  Link2,
  Mail,
  MessageCircle,
  Pencil,
  Plus,
  Unlink,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { billingFetch } from "@/lib/billingApi";
import { CentralPlanCommissions } from "@/components/central/CentralPlanCommissions";
import {
  applicationAnswers,
  cents,
  partnerStoreSituation,
  pctLabel,
  referralLink,
  suggestCode,
  whatsappLink,
  type PartnerApplication,
  type PartnerInput,
  type PlanCommission,
  type PartnerSummary,
} from "@/lib/partners";

type ListResponse = {
  partners: PartnerSummary[];
  stores: { id: string; name: string; slug: string }[];
  links: { store_id: string; partner_id: string }[];
  applications: PartnerApplication[];
  applications_error?: string | null;
  plans: PlanCommission[] | null;
  funnels?: Record<string, { clicks: number; signups: number; stores: number }>;
  origin: string;
};

const KEY = ["central", "parceiros"] as const;
const EMPTY: PartnerInput & { id?: string } = {
  name: "",
  email: "",
  code: "",
  commission_pct: null,
  active: true,
};
type Draft = PartnerInput & { id?: string; application_id?: string };

const TONE = {
  good: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  warn: "bg-amber-50 text-amber-800 ring-amber-200",
  danger: "bg-red-50 text-red-700 ring-red-200",
  neutral: "bg-slate-100 text-slate-700 ring-slate-200",
} as const;

/** Central > Parceiros: cadastro, link de indicação, lojas ligadas e comissões. */
export function CentralPartners() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: KEY,
    queryFn: () => billingFetch<ListResponse>("/api/central/parceiros"),
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState("");
  const [linkStore, setLinkStore] = useState("");
  const [linkPartner, setLinkPartner] = useState("");

  const call = async (body: object, what: string) => {
    setBusy(what);
    try {
      const out = await billingFetch<{
        id?: string;
        invited?: boolean;
        account?: boolean;
        emailed?: boolean;
      }>("/api/central/parceiros", body);
      await qc.invalidateQueries({ queryKey: KEY });
      return out;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível concluir.");
      return null;
    } finally {
      setBusy("");
    }
  };

  if (q.isPending) return <p className="text-sm text-muted-foreground">Carregando…</p>;
  if (q.isError)
    return (
      <p
        role="alert"
        className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
      >
        {q.error instanceof Error ? q.error.message : "Não foi possível carregar os parceiros."}
      </p>
    );
  const { partners, stores, links, origin } = q.data;
  const pending = (q.data.applications ?? []).filter((a) => a.status === "pending");
  const reviewed = (q.data.applications ?? []).filter((a) => a.status !== "pending").slice(0, 10);
  const linkedTo = new Map(links.map((l) => [l.store_id, l.partner_id]));

  const save = async () => {
    if (!draft) return;
    const out = await call({ action: "save", ...draft }, "save");
    if (!out) return;
    toast.success(
      draft.id
        ? "Parceiro atualizado."
        : out.invited && draft.application_id
          ? "Pedido aprovado. Enviamos o convite por e-mail para o parceiro criar a senha."
          : out.invited
            ? "Parceiro cadastrado. Enviamos um convite por e-mail para ele criar a senha."
            : out.account
              ? out.emailed
                ? "Parceiro liberado. Ele já tinha conta: enviamos um e-mail explicando como entrar."
                : "Parceiro liberado, mas o e-mail não foi enviado. Avise que ele entra em /parceiro com a senha que já usa."
              : "Parceiro cadastrado, mas o convite não foi enviado. Use Reenviar convite.",
    );
    setDraft(null);
  };

  const copy = (text: string) =>
    void navigator.clipboard.writeText(text).then(
      () => toast.success("Link copiado."),
      () => toast.error("Não foi possível copiar."),
    );

  return (
    <div className="space-y-6">
      <section className="space-y-3 rounded-xl border bg-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-bold">
            <Inbox className="size-4" /> Pedidos de parceria
            {pending.length > 0 && (
              <span className="rounded-full bg-[#1fcf96] px-2 py-0.5 text-xs font-bold text-[#0b1220]">
                {pending.length}
              </span>
            )}
          </h3>
          <a
            href="/seja-parceiro"
            target="_blank"
            rel="noreferrer"
            className="text-xs font-medium text-sidebar-primary hover:underline"
          >
            Ver a página Seja um parceiro
          </a>
        </div>
        {q.data.applications_error ? (
          <p
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          >
            {q.data.applications_error}
          </p>
        ) : pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhum pedido esperando. Quem preencher o formulário em /seja-parceiro aparece aqui.
          </p>
        ) : (
          <ul className="space-y-3">
            {pending.map((a) => (
              <li key={a.id} className="rounded-lg border p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 text-sm">
                    <p className="font-semibold">{a.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {a.email}
                      {a.city ? ` · ${a.city}` : ""} · enviado em{" "}
                      {new Date(a.created_at).toLocaleDateString("pt-BR")}
                    </p>
                    <a
                      href={whatsappLink(a.phone)}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-sidebar-primary hover:underline"
                    >
                      <MessageCircle className="size-3.5" /> WhatsApp {a.phone}
                    </a>
                    <dl className="mt-2 space-y-1">
                      {applicationAnswers(a).map((x) => (
                        <div key={x.label} className="break-words">
                          <dt className="inline text-muted-foreground">{x.label}: </dt>
                          <dd className="inline font-medium">
                            {/^https?:\/\//i.test(x.value) ? (
                              <a
                                href={x.value}
                                target="_blank"
                                rel="noopener noreferrer nofollow"
                                className="hover:underline"
                              >
                                {x.value}
                              </a>
                            ) : (
                              x.value
                            )}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {a.about && (
                      <p className="mt-2 whitespace-pre-line rounded-md bg-secondary/60 p-2 text-sm">
                        {a.about}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      className="gap-1.5"
                      onClick={() => {
                        setDraft({
                          ...EMPTY,
                          name: a.name,
                          email: a.email,
                          code: suggestCode(a.name),
                          application_id: a.id,
                        });
                        setTimeout(() => document.getElementById("parceiro-codigo")?.focus(), 0);
                      }}
                    >
                      <Check className="size-3.5" /> Aprovar
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      disabled={busy !== ""}
                      onClick={() =>
                        window.confirm(
                          `Recusar o pedido de ${a.name}? A pessoa recebe um e-mail avisando.`,
                        ) &&
                        void call({ action: "reject", application_id: a.id }, "reject").then(
                          (out) =>
                            out &&
                            toast.success(
                              out.emailed
                                ? "Pedido recusado. A pessoa foi avisada por e-mail."
                                : "Pedido recusado, mas o e-mail de aviso não foi enviado.",
                            ),
                        )
                      }
                    >
                      <X className="size-3.5" /> Recusar
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        {reviewed.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-xs text-muted-foreground">
              Últimos analisados
            </summary>
            <ul className="mt-2 space-y-1 text-xs">
              {reviewed.map((a) => (
                <li key={a.id}>
                  {a.name} ({a.email}) · {a.status === "approved" ? "aprovado" : "recusado"}
                  {a.reviewed_at
                    ? ` em ${new Date(a.reviewed_at).toLocaleDateString("pt-BR")}`
                    : ""}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      {q.data.plans ? (
        <CentralPlanCommissions
          plans={q.data.plans}
          busy={busy !== ""}
          onSave={async (items) => {
            const out = await call({ action: "plan_commissions", items }, "plans");
            if (out) toast.success("Tabela de comissão salva. Vale para os próximos pagamentos.");
            return Boolean(out);
          }}
        />
      ) : (
        <p
          role="alert"
          className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
        >
          A comissão por plano ainda não existe no banco: falta aplicar a migration
          20270115120000_comissao_por_plano.
        </p>
      )}

      <section className="space-y-3 rounded-xl border bg-card p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold">Parceiros de vendas</h3>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Cada parceiro tem um link de indicação. Loja criada pelo link fica ligada a ele, e ele
              ganha a comissão do plano a cada pagamento confirmado dela. O parceiro entra em{" "}
              <strong>/parceiro</strong> e vê só as lojas dele e as comissões.
            </p>
          </div>
          <Button className="gap-2" onClick={() => setDraft({ ...EMPTY })}>
            <Plus className="size-4" /> Novo parceiro
          </Button>
        </div>

        {draft && (
          <div className="grid gap-4 rounded-lg border bg-secondary/40 p-4 sm:grid-cols-2">
            {draft.application_id && (
              <p className="text-sm font-medium sm:col-span-2">
                Aprovando o pedido de {draft.name}. Confira o código do link e a comissão.
              </p>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="parceiro-nome">Nome</Label>
              <Input
                id="parceiro-nome"
                value={draft.name}
                maxLength={120}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="parceiro-email">E-mail (recebe o convite)</Label>
              <Input
                id="parceiro-email"
                type="email"
                value={draft.email}
                disabled={Boolean(draft.id)}
                onChange={(e) => setDraft({ ...draft, email: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="parceiro-codigo">Código do link (ex.: joao-vendas)</Label>
              <Input
                id="parceiro-codigo"
                value={draft.code}
                maxLength={31}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    code: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""),
                  })
                }
              />
              {draft.code && (
                <p className="break-all text-xs text-muted-foreground">
                  {referralLink(origin, draft.code)}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="parceiro-pct">Comissão especial (%) — opcional</Label>
              <Input
                id="parceiro-pct"
                inputMode="decimal"
                placeholder="Vazio: segue a tabela por plano"
                value={
                  draft.commission_pct === null
                    ? ""
                    : String(draft.commission_pct).replace(".", ",")
                }
                onChange={(e) => {
                  const t = e.target.value.replace(",", ".").replace(/[^0-9.]/g, "");
                  setDraft({ ...draft, commission_pct: t === "" ? null : Number(t) });
                }}
              />
              <p className="text-xs text-muted-foreground">
                Preencha só se este parceiro tiver uma % combinada diferente da tabela, para todos
                os planos.
              </p>
            </div>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                checked={draft.active}
                onChange={(e) => setDraft({ ...draft, active: e.target.checked })}
              />
              Ativo (desativado: perde o acesso e o link para de ligar lojas novas)
            </label>
            <div className="flex gap-2 sm:col-span-2">
              <Button disabled={busy === "save"} onClick={() => void save()}>
                {draft.id ? "Salvar" : "Cadastrar e convidar"}
              </Button>
              <Button variant="outline" onClick={() => setDraft(null)}>
                Cancelar
              </Button>
            </div>
          </div>
        )}

        {partners.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum parceiro cadastrado ainda.</p>
        ) : (
          <ul className="space-y-3">
            {partners.map((p) => {
              const paying = p.stores.filter((s) => s.subscription_status === "active").length;
              const link = referralLink(origin, p.code);
              return (
                <li key={p.id} className="rounded-lg border p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-semibold">
                        {p.name}
                        {!p.active && (
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                            Desativado
                          </span>
                        )}
                        {!p.has_account && (
                          <span className="rounded bg-amber-50 px-2 py-0.5 text-xs text-amber-800">
                            Convite pendente
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {p.email} ·{" "}
                        {p.commission_pct === null
                          ? "comissão pela tabela de planos"
                          : `comissão especial ${pctLabel(Number(p.commission_pct))}`}
                      </p>
                      <button
                        type="button"
                        onClick={() => copy(link)}
                        className="mt-1 inline-flex max-w-full items-center gap-1.5 break-all text-left text-xs font-medium text-sidebar-primary hover:underline"
                      >
                        <Copy className="size-3.5 shrink-0" /> {link}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {!p.has_account && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="gap-1.5"
                          disabled={busy === `invite-${p.id}`}
                          onClick={() =>
                            void call({ action: "invite", id: p.id }, `invite-${p.id}`).then(
                              (out) =>
                                out &&
                                toast.success(
                                  out.invited
                                    ? "Convite enviado."
                                    : out.emailed
                                      ? "Ele já tem conta. Enviamos um e-mail explicando como entrar."
                                      : "Ele já tem conta e entra em /parceiro com a senha que já usa.",
                                ),
                            )
                          }
                        >
                          <Mail className="size-3.5" /> Reenviar convite
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        className="gap-1.5"
                        onClick={() =>
                          setDraft({
                            id: p.id,
                            name: p.name,
                            email: p.email,
                            code: p.code,
                            commission_pct:
                              p.commission_pct === null ? null : Number(p.commission_pct),
                            active: p.active,
                          })
                        }
                      >
                        <Pencil className="size-3.5" /> Editar
                      </Button>
                    </div>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                    <div>
                      <dt className="text-xs text-muted-foreground">Lojas</dt>
                      <dd className="font-semibold">{p.stores.length}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Pagando</dt>
                      <dd className="font-semibold">{paying}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Comissão neste mês</dt>
                      <dd className="font-semibold">{cents(p.month_commission_cents)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Comissão total</dt>
                      <dd className="font-semibold">{cents(p.total_commission_cents)}</dd>
                    </div>
                  </dl>
                  {q.data.funnels?.[p.id] && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Link nos últimos 30 dias: {q.data.funnels[p.id]!.clicks} cliques ·{" "}
                      {q.data.funnels[p.id]!.signups} abriram o cadastro ·{" "}
                      {q.data.funnels[p.id]!.stores} lojas criadas
                    </p>
                  )}
                  {p.stores.length > 0 && (
                    <ul className="mt-3 divide-y rounded-md border text-sm">
                      {p.stores.map((s) => {
                        const sit = partnerStoreSituation(s);
                        return (
                          <li key={s.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                            <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
                            <span className="text-xs text-muted-foreground">{s.plan ?? "—"}</span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${TONE[sit.tone]}`}
                            >
                              {sit.label}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {s.paid_this_month ? "mês pago · " : ""}
                              {s.by_link ? "pelo link" : "ligada na Central"} ·{" "}
                              {new Date(s.linked_at).toLocaleDateString("pt-BR")}
                            </span>
                            <button
                              type="button"
                              aria-label={`Desligar ${s.name} de ${p.name}`}
                              title="Desligar do parceiro"
                              disabled={busy !== ""}
                              onClick={() =>
                                window.confirm(
                                  `Desligar ${s.name} de ${p.name}? Os próximos pagamentos deixam de gerar comissão.`,
                                ) &&
                                void call(
                                  { action: "link", store_id: s.id, partner_id: null },
                                  "link",
                                )
                              }
                              className="rounded p-1 text-slate-500 hover:bg-secondary hover:text-slate-900"
                            >
                              <Unlink className="size-3.5" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {partners.length > 0 && (
        <section className="space-y-3 rounded-xl border bg-card p-6">
          <h3 className="text-base font-bold">Ligar uma loja a um parceiro</h3>
          <p className="text-sm text-muted-foreground">
            Para vendas fechadas sem o link. A comissão conta a partir de hoje (sem retroativo).
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="ligar-loja">Loja</Label>
              <select
                id="ligar-loja"
                value={linkStore}
                onChange={(e) => setLinkStore(e.target.value)}
                className="h-9 min-w-56 rounded-md border bg-card px-2 text-sm"
              >
                <option value="">Escolha a loja</option>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {linkedTo.has(s.id)
                      ? ` (hoje: ${partners.find((p) => p.id === linkedTo.get(s.id))?.name ?? "parceiro"})`
                      : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ligar-parceiro">Parceiro</Label>
              <select
                id="ligar-parceiro"
                value={linkPartner}
                onChange={(e) => setLinkPartner(e.target.value)}
                className="h-9 min-w-48 rounded-md border bg-card px-2 text-sm"
              >
                <option value="">Escolha o parceiro</option>
                {partners
                  .filter((p) => p.active)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </div>
            <Button
              className="gap-2"
              disabled={
                !linkStore || !linkPartner || linkedTo.get(linkStore) === linkPartner || busy !== ""
              }
              onClick={() =>
                void call(
                  { action: "link", store_id: linkStore, partner_id: linkPartner },
                  "link",
                ).then((out) => {
                  if (!out) return;
                  toast.success("Loja ligada ao parceiro.");
                  setLinkStore("");
                  setLinkPartner("");
                })
              }
            >
              <Link2 className="size-4" /> Ligar
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
