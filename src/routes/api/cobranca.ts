import { createFileRoute } from "@tanstack/react-router";
import {
  buildRenewalLink,
  buildSetupLink,
  buildSubscriptionLink,
  renewalCents,
  syncStore,
} from "@/server/billing/billing";
import { getSecret, reply, requestUser, siteOrigin } from "@/server/billing/context";
import {
  createPagarmeClient,
  PagarmeError,
  pagarmeClients,
  toCents,
} from "@/server/billing/pagarme";

/**
 * Pagamentos do lojista para a Shopconect. POST {action:"setup"} paga a implantação;
 * POST {action:"subscribe"} assina o plano; POST {action:"renew", months: 1|6} paga o plano por
 * Pix ou boleto (sem assinatura no cartão). Devolve {url} do pagamento hospedado pela Stone.
 * A loja vem só da sessão (my_admin_store_id), nunca do pedido.
 */

const REUSE_MS = 30 * 60_000;
const DAY = 86_400_000;

export const Route = createFileRoute("/api/cobranca")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const ctx = await requestUser(request);
        if ("error" in ctx) return ctx.error;
        const { data: storeId, error: storeError } = await ctx.user.rpc("my_admin_store_id");
        if (storeError || typeof storeId !== "string")
          return reply({ error: "Acesso restrito à equipe da loja." }, 403);
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        // Confere na Stone se a implantação ou a assinatura já foram pagas (volta do pagamento).
        if (body?.["action"] === "sync") {
          const key = await getSecret(ctx.admin, "pagarme_secret_key");
          if (!key) return reply({ setup: null, subscription: null, renewal: null });
          try {
            return reply(await syncStore(ctx.admin, pagarmeClients(key), storeId));
          } catch (e) {
            console.error("[cobrança] conferência", {
              storeId,
              message: e instanceof Error ? e.message : String(e),
            });
            return reply({ error: "Não foi possível conferir o pagamento agora." }, 502);
          }
        }
        if (body?.["action"] === "renew") return renew(request, ctx, storeId, body);
        const kind =
          body?.["action"] === "setup"
            ? "setup"
            : body?.["action"] === "subscribe"
              ? "subscription"
              : null;
        if (!kind) return reply({ error: "Ação inválida." }, 400);
        // Assinatura mensal (padrão) ou semestral com o desconto do plano.
        const cycle =
          kind === "subscription" && body?.["cycle"] === "semiannual" ? "semiannual" : "monthly";

        const db = ctx.admin;
        const [store, sub] = await Promise.all([
          db.from("stores").select("name").eq("id", storeId).maybeSingle(),
          db
            .from("store_subscriptions")
            .select(
              "plan_id,status,trial_ends_at,setup_fee_status,setup_fee_amount,pagarme_subscription_id",
            )
            .eq("store_id", storeId)
            .maybeSingle(),
        ]);
        if (!store.data || !sub.data) return reply({ error: "Loja não encontrada." }, 404);
        const s = sub.data as {
          plan_id: string | null;
          status: string;
          trial_ends_at: string | null;
          setup_fee_status: string;
          setup_fee_amount: number | null;
          pagarme_subscription_id: string | null;
        };

        let planId: string | null = null;
        let pagarmePlanId: string | null = null;
        let planName = "";
        if (kind === "setup") {
          if (s.setup_fee_status !== "pending" || !s.setup_fee_amount)
            return reply({ error: "Não há taxa de implantação a pagar." }, 409);
        } else {
          if (s.status === "courtesy")
            return reply({ error: "Sua loja é cortesia: não há o que pagar." }, 409);
          if (s.pagarme_subscription_id && ["active", "past_due", "trialing"].includes(s.status))
            return reply(
              {
                error:
                  "Sua loja já tem uma assinatura. Fale com a Shopconect para trocar o cartão.",
              },
              409,
            );
          const plan = s.plan_id
            ? await db
                .from("plans")
                .select(
                  "id,name,pagarme_plan_id,pagarme_plan_semiannual_id,semiannual_discount_pct",
                )
                .eq("id", s.plan_id)
                .maybeSingle()
            : null;
          planId = plan?.data?.id ?? null;
          const row = plan?.data as
            | {
                name?: string;
                pagarme_plan_id?: string | null;
                pagarme_plan_semiannual_id?: string | null;
                semiannual_discount_pct?: number;
              }
            | null
            | undefined;
          if (cycle === "semiannual" && !row?.semiannual_discount_pct)
            return reply({ error: "Este plano não tem a opção semestral." }, 409);
          pagarmePlanId =
            (cycle === "semiannual" ? row?.pagarme_plan_semiannual_id : row?.pagarme_plan_id) ??
            null;
          planName = (row?.name ?? "") + (cycle === "semiannual" ? " Semestral" : "");
          if (!pagarmePlanId)
            return reply(
              {
                error:
                  "Este plano ainda não está disponível para assinatura. Fale com a Shopconect.",
              },
              409,
            );
        }

        // Reaproveita um link recente (cliques repetidos não criam vários). Na assinatura, só
        // se for do mesmo plano: o lojista pode ter trocado de plano no painel há pouco.
        let recentQuery = db
          .from("billing_checkouts")
          .select("url")
          .eq("store_id", storeId)
          .eq("kind", kind)
          .gte("created_at", new Date(Date.now() - REUSE_MS).toISOString());
        if (kind === "subscription" && planId)
          recentQuery = recentQuery.eq("plan_id", planId).eq("billing_cycle", cycle);
        const recent = await recentQuery
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (recent.data?.url) return reply({ url: recent.data.url });

        const key = await getSecret(db, "pagarme_secret_key");
        if (!key)
          return reply({ error: "Pagamentos ainda não configurados. Fale com a Shopconect." }, 503);

        const origin = siteOrigin(request);
        // CPF/CNPJ do cadastro (sem a migração 20261223120000 a coluna não existe: segue sem).
        const doc = await db
          .from("store_subscriptions")
          .select("billing_document")
          .eq("store_id", storeId)
          .maybeSingle();
        const customer = {
          document: doc.error ? null : ((doc.data?.billing_document as string | null) ?? null),
          name: String(
            ctx.auth.user_metadata?.["full_name"] ??
              ctx.auth.user_metadata?.["name"] ??
              store.data.name,
          ),
          email: ctx.auth.email ?? null,
        };
        const common = {
          storeId,
          storeName: String(store.data.name),
          customer,
          logoUrl: `${origin}/shopconect/logo-shopconect-escuro.png`,
        };
        const trialLeft =
          s.status === "trialing" && s.trial_ends_at
            ? Math.ceil((new Date(s.trial_ends_at).getTime() - Date.now()) / DAY)
            : 0;
        try {
          const link = await createPagarmeClient(key)<{ id?: string; url?: string }>(
            "/paymentlinks",
            {
              method: "POST",
              body:
                kind === "setup"
                  ? buildSetupLink({
                      ...common,
                      cents: toCents(Number(s.setup_fee_amount)),
                      successUrl: `${origin}/admin?pagamento=implantacao`,
                    })
                  : buildSubscriptionLink({
                      ...common,
                      planName,
                      pagarmePlanId: pagarmePlanId!,
                      startInDays: trialLeft,
                      successUrl: `${origin}/admin?pagamento=assinatura`,
                    }),
            },
          );
          if (!link.id || !link.url) throw new Error("A Stone não devolveu o link de pagamento.");
          await db.from("billing_checkouts").insert({
            store_id: storeId,
            kind,
            plan_id: planId,
            billing_cycle: cycle,
            provider_link_id: link.id,
            url: link.url,
          });
          return reply({ url: link.url });
        } catch (e) {
          console.error("[cobrança] link", {
            storeId,
            kind,
            message: e instanceof Error ? e.message : String(e),
          });
          // A mensagem da Stone (validação do pedido) ajuda a entender a recusa; não traz dados do cartão.
          const detail = e instanceof PagarmeError ? ` (Stone: ${e.message.slice(0, 300)})` : "";
          return reply(
            {
              error: `Não foi possível abrir o pagamento agora. Tente de novo em instantes.${detail}`,
            },
            502,
          );
        }
      },
    },
  },
});

type Ctx = Exclude<Awaited<ReturnType<typeof requestUser>>, { error: Response }>;

/** Renovação por Pix ou boleto: cria a renovação pendente e o link de pagamento da Stone. */
async function renew(
  request: Request,
  ctx: Ctx,
  storeId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const months = body["months"] === 6 ? 6 : body["months"] === 1 ? 1 : null;
  if (!months) return reply({ error: "Escolha 1 ou 6 meses." }, 400);
  const db = ctx.admin;
  const [store, sub] = await Promise.all([
    db.from("stores").select("name").eq("id", storeId).maybeSingle(),
    db
      .from("store_subscriptions")
      .select("plan_id,status,pagarme_subscription_id,billing_document")
      .eq("store_id", storeId)
      .maybeSingle(),
  ]);
  if (!store.data || !sub.data) return reply({ error: "Loja não encontrada." }, 404);
  const s = sub.data as {
    plan_id: string | null;
    status: string;
    pagarme_subscription_id: string | null;
    billing_document: string | null;
  };
  if (s.status === "courtesy")
    return reply({ error: "Sua loja é cortesia: não há o que pagar." }, 409);
  if (s.pagarme_subscription_id && ["active", "past_due", "trialing"].includes(s.status))
    return reply(
      {
        error:
          "Sua loja tem assinatura no cartão. Para pagar por Pix ou boleto, fale com a Shopconect.",
      },
      409,
    );
  const plan = s.plan_id
    ? await db
        .from("plans")
        .select("id,name,price_monthly,semiannual_discount_pct")
        .eq("id", s.plan_id)
        .maybeSingle()
    : null;
  const p = plan?.data as
    | { id: string; name: string; price_monthly: number; semiannual_discount_pct?: number }
    | null
    | undefined;
  if (!p || !(Number(p.price_monthly) > 0))
    return reply({ error: "Escolha um plano antes de pagar." }, 409);
  const cents = renewalCents(
    Number(p.price_monthly),
    months,
    Number(p.semiannual_discount_pct ?? 0),
  );

  // Cliques repetidos: reaproveita a renovação pendente do mesmo plano e período (até 2 horas).
  const recent = await db
    .from("plan_renewals")
    .select("url")
    .eq("store_id", storeId)
    .eq("status", "pending")
    .eq("plan_id", p.id)
    .eq("months", months)
    .eq("amount_cents", cents)
    .not("url", "is", null)
    .gte("created_at", new Date(Date.now() - 2 * 3_600_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (recent.data?.url) return reply({ url: recent.data.url });

  const key = await getSecret(db, "pagarme_secret_key");
  if (!key)
    return reply({ error: "Pagamentos ainda não configurados. Fale com a Shopconect." }, 503);

  const created = await db
    .from("plan_renewals")
    .insert({ store_id: storeId, plan_id: p.id, months, amount_cents: cents })
    .select("id")
    .single();
  if (created.error || !created.data)
    return reply({ error: "Não foi possível iniciar a renovação." }, 500);
  const renewalId = String(created.data.id);
  const origin = siteOrigin(request);
  try {
    const link = await createPagarmeClient(key)<{ id?: string; url?: string }>("/paymentlinks", {
      method: "POST",
      body: buildRenewalLink({
        renewalId,
        storeId,
        storeName: String(store.data.name),
        planName: p.name,
        months,
        cents,
        customer: {
          document: s.billing_document,
          name: String(
            ctx.auth.user_metadata?.["full_name"] ??
              ctx.auth.user_metadata?.["name"] ??
              store.data.name,
          ),
          email: ctx.auth.email ?? null,
        },
        successUrl: `${origin}/admin?pagamento=renovacao`,
        logoUrl: `${origin}/shopconect/logo-shopconect-escuro.png`,
      }),
    });
    if (!link.id || !link.url) throw new Error("A Stone não devolveu o link de pagamento.");
    await Promise.all([
      db
        .from("plan_renewals")
        .update({ provider_link_id: link.id, url: link.url })
        .eq("id", renewalId),
      db.from("billing_checkouts").insert({
        store_id: storeId,
        kind: "renewal",
        plan_id: p.id,
        billing_cycle: months === 6 ? "semiannual" : "monthly",
        provider_link_id: link.id,
        url: link.url,
      }),
    ]);
    return reply({ url: link.url });
  } catch (e) {
    await db.from("plan_renewals").update({ status: "expired" }).eq("id", renewalId);
    console.error("[cobrança] renovação", {
      storeId,
      message: e instanceof Error ? e.message : String(e),
    });
    const detail = e instanceof PagarmeError ? ` (Stone: ${e.message.slice(0, 300)})` : "";
    return reply(
      { error: `Não foi possível abrir o pagamento agora. Tente de novo em instantes.${detail}` },
      502,
    );
  }
}
