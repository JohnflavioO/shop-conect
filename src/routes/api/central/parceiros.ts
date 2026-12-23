import { createFileRoute } from "@tanstack/react-router";
import { reply, requestUser, siteOrigin } from "@/server/billing/context";
import { inviteRedirect } from "@/routes/api/admin/administrators";
import { partnerFromBody } from "@/lib/partners";
import { applicationRejectedEmail, partnerApprovedEmail } from "@/lib/partnerEmail";
import { sendPlatformEmail } from "@/server/email/partnerMail";

/**
 * Central > Parceiros (só o super admin).
 * GET                    → parceiros (lojas e comissões) e lojas para ligar.
 * POST save { id?, ... } → cria/edita. Na criação, liga a conta do e-mail ou manda convite
 *                          para o parceiro criar a senha (cai na área /parceiro).
 * POST link { store_id, partner_id | null } → liga (ou desliga) uma loja a um parceiro.
 * POST invite { id }     → reenvia o convite de quem ainda não criou a conta.
 * POST save { application_id } → aprova o pedido do "Seja um parceiro" ao cadastrar.
 * POST reject { application_id } → recusa o pedido.
 * POST plan_commissions { items: [{ plan_id, pct }] } → tabela de comissão por plano.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function platformAdmin(request: Request) {
  const ctx = await requestUser(request);
  if ("error" in ctx) return ctx;
  const { data, error } = await ctx.user.rpc("is_platform_admin");
  if (error || data !== true)
    return { error: reply({ error: "Acesso restrito ao administrador da plataforma." }, 403) };
  return ctx;
}

type Ctx = Exclude<Awaited<ReturnType<typeof platformAdmin>>, { error: Response }>;

/** Liga a conta que já existe com o e-mail; senão, convida. Devolve o id da conta ou null. */
async function attachAccount(ctx: Ctx, request: Request, email: string, name: string) {
  const { data: existing } = await ctx.admin.rpc("platform_user_id_by_email", { p_email: email });
  if (typeof existing === "string") return { userId: existing, invited: false };
  const redirectTo = inviteRedirect(siteOrigin(request));
  const { data, error } = await ctx.admin.auth.admin.inviteUserByEmail(email, {
    data: { full_name: name, account_type: "partner" },
    ...(redirectTo ? { redirectTo } : {}),
  });
  if (error || !data.user) return { userId: null, invited: false };
  return { userId: data.user.id, invited: true };
}

export const Route = createFileRoute("/api/central/parceiros")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const ctx = await platformAdmin(request);
        if ("error" in ctx) return ctx.error;
        const [partners, stores, plans, funnels] = await Promise.all([
          ctx.user.rpc("platform_partners_overview"),
          ctx.admin.from("stores").select("id,name,slug").order("name"),
          ctx.user.rpc("platform_partner_plans"),
          ctx.user.rpc("platform_partner_funnels"),
        ]);
        if (partners.error)
          return reply(
            {
              error: /platform_partners_overview/.test(partners.error.message)
                ? "Os parceiros ainda não existem no banco: falta aplicar a migration 20270112120000_parceiros_de_vendas."
                : "Não foi possível ler os parceiros.",
            },
            503,
          );
        const [{ data: links }, applications] = await Promise.all([
          ctx.admin.from("store_partner_links").select("store_id,partner_id"),
          ctx.admin
            .from("partner_applications")
            .select(
              "id,name,email,phone,city,about,channels,channel_other,profile,occupation,clients_range,status,created_at,reviewed_at",
            )
            .order("created_at", { ascending: false })
            .limit(50),
        ]);
        return reply({
          partners: partners.data ?? [],
          stores: stores.data ?? [],
          links: links ?? [],
          applications: applications.data ?? [],
          // Sem isto, a falha parecia "nenhum pedido esperando".
          applications_error: applications.error
            ? "Não foi possível ler os pedidos. Confira se as migrations 20270113120000_pedidos_de_parceria e 20270207120000_parceiro_meios_de_divulgacao foram aplicadas."
            : null,
          plans: plans.error ? null : (plans.data ?? []),
          funnels: funnels.error ? {} : (funnels.data ?? {}),
          origin: siteOrigin(request),
        });
      },
      POST: async ({ request }) => {
        const ctx = await platformAdmin(request);
        if ("error" in ctx) return ctx.error;
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        const action = body?.["action"];

        if (action === "save") {
          const id = typeof body?.["id"] === "string" && UUID.test(body["id"]) ? body["id"] : null;
          const input = partnerFromBody(body);
          if ("error" in input) return reply({ error: input.error }, 400);
          if (id) {
            const { error } = await ctx.admin
              .from("partners")
              .update({ ...input, updated_at: new Date().toISOString() })
              .eq("id", id);
            if (error)
              return reply(
                {
                  error:
                    error.code === "23505"
                      ? "Já existe parceiro com esse e-mail ou código."
                      : "Não foi possível salvar.",
                },
                error.code === "23505" ? 409 : 500,
              );
            return reply({ id });
          }
          const { data, error } = await ctx.admin
            .from("partners")
            .insert({ ...input, created_by: ctx.auth.id })
            .select("id")
            .single();
          if (error)
            return reply(
              {
                error:
                  error.code === "23505"
                    ? "Já existe parceiro com esse e-mail ou código."
                    : "Não foi possível cadastrar.",
              },
              error.code === "23505" ? 409 : 500,
            );
          const newId = (data as { id: string }).id;
          const applicationId =
            typeof body?.["application_id"] === "string" && UUID.test(body["application_id"])
              ? body["application_id"]
              : null;
          if (applicationId)
            await ctx.admin
              .from("partner_applications")
              .update({
                status: "approved",
                partner_id: newId,
                reviewed_by: ctx.auth.id,
                reviewed_at: new Date().toISOString(),
              })
              .eq("id", applicationId)
              .eq("status", "pending");
          const account = await attachAccount(ctx, request, input.email, input.name);
          if (account.userId)
            await ctx.admin.from("partners").update({ user_id: account.userId }).eq("id", newId);
          // Sem conta (convite falhou) não avisamos: ele ainda não teria como entrar.
          const emailed =
            account.userId !== null &&
            input.active &&
            (await sendPlatformEmail(
              input.email,
              partnerApprovedEmail(input.name, account.invited),
            ));
          return reply({
            id: newId,
            emailed,
            invited: account.invited,
            account: account.userId !== null,
          });
        }

        if (action === "plan_commissions") {
          const items = Array.isArray(body?.["items"]) ? (body["items"] as unknown[]) : [];
          const clean: { id: string; pct: number }[] = [];
          for (const it of items.slice(0, 50)) {
            const r = it as Record<string, unknown> | null;
            const id = typeof r?.["plan_id"] === "string" ? r["plan_id"] : "";
            const pct = Number(r?.["pct"]);
            if (!UUID.test(id)) return reply({ error: "Plano inválido." }, 400);
            if (!Number.isFinite(pct) || pct < 0 || pct > 100)
              return reply({ error: "Comissão por plano: de 0 a 100 (%)." }, 400);
            clean.push({ id, pct: Math.round(pct * 100) / 100 });
          }
          for (const c of clean) {
            const { error } = await ctx.admin
              .from("plans")
              .update({ partner_commission_pct: c.pct })
              .eq("id", c.id);
            if (error)
              return reply({ error: "Não foi possível salvar a tabela de comissão." }, 500);
          }
          return reply({ ok: true });
        }

        if (action === "reject") {
          const id =
            typeof body?.["application_id"] === "string" && UUID.test(body["application_id"])
              ? body["application_id"]
              : "";
          const { data, error } = await ctx.admin
            .from("partner_applications")
            .update({
              status: "rejected",
              reviewed_by: ctx.auth.id,
              reviewed_at: new Date().toISOString(),
            })
            .eq("id", id)
            .eq("status", "pending")
            .select("id,name,email");
          if (error) return reply({ error: "Não foi possível recusar." }, 500);
          if (!data?.length) return reply({ error: "Pedido não encontrado ou já analisado." }, 404);
          const rejected = data[0] as { name: string; email: string };
          const emailed = await sendPlatformEmail(
            rejected.email,
            applicationRejectedEmail(rejected.name),
          );
          return reply({ ok: true, emailed });
        }

        if (action === "invite") {
          const id = typeof body?.["id"] === "string" && UUID.test(body["id"]) ? body["id"] : "";
          const { data } = await ctx.admin
            .from("partners")
            .select("id,name,email,user_id")
            .eq("id", id)
            .maybeSingle();
          const p = data as {
            id: string;
            name: string;
            email: string;
            user_id: string | null;
          } | null;
          if (!p) return reply({ error: "Parceiro não encontrado." }, 404);
          if (p.user_id)
            return reply({ error: "Este parceiro já tem conta. Ele entra em /parceiro." }, 409);
          const account = await attachAccount(ctx, request, p.email, p.name);
          if (!account.userId)
            return reply(
              {
                error:
                  "Não foi possível enviar o convite. Confira as configurações de e-mail do Supabase.",
              },
              502,
            );
          await ctx.admin.from("partners").update({ user_id: account.userId }).eq("id", p.id);
          // Conta que já existia não recebe convite do Supabase: avisa como entrar.
          const emailed =
            !account.invited &&
            (await sendPlatformEmail(p.email, partnerApprovedEmail(p.name, false)));
          return reply({ ok: true, invited: account.invited, emailed });
        }

        if (action === "link") {
          const storeId = typeof body?.["store_id"] === "string" ? body["store_id"] : "";
          const partnerId = body?.["partner_id"];
          if (!UUID.test(storeId)) return reply({ error: "Escolha a loja." }, 400);
          if (partnerId === null) {
            const { error } = await ctx.admin
              .from("store_partner_links")
              .delete()
              .eq("store_id", storeId);
            if (error) return reply({ error: "Não foi possível desligar." }, 500);
            return reply({ ok: true });
          }
          if (typeof partnerId !== "string" || !UUID.test(partnerId))
            return reply({ error: "Escolha o parceiro." }, 400);
          const { error } = await ctx.admin.from("store_partner_links").upsert(
            {
              store_id: storeId,
              partner_id: partnerId,
              linked_at: new Date().toISOString(),
              linked_by: ctx.auth.id,
            },
            { onConflict: "store_id" },
          );
          if (error) return reply({ error: "Não foi possível ligar a loja." }, 500);
          return reply({ ok: true });
        }
        return reply({ error: "Ação desconhecida." }, 400);
      },
    },
  },
});
