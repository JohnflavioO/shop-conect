import { createFileRoute } from "@tanstack/react-router";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { dnsRecords, domainHostnames, isSystemHost, normalizeDomain } from "@/lib/customDomain";
import { storeAddress } from "@/lib/platformHost";
import {
  addDomain,
  hostStatus,
  removeDomain,
  vercelConfig,
  VercelError,
  type HostStatus,
} from "@/server/domains/vercel";

/**
 * Domínio próprio da loja de quem está no painel.
 * GET: situação. POST {action:"add", domain} cadastra; POST {action:"verify"} confere o DNS.
 * DELETE remove. A loja vem só da sessão (my_admin_store_id), nunca do pedido.
 */

type Row = { hostname: string; verified_at: string | null; is_primary: boolean };

const reply = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

async function context(request: Request) {
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return { error: reply({ error: "Autenticação necessária." }, 401) };
  const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"] ?? "";
  const key =
    process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ?? "";
  const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "";
  if (!url || !key || !serviceKey)
    return { error: reply({ error: "Servidor não configurado." }, 503) };
  const user = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: "Bearer " + token } },
  });
  const { data: auth, error: authError } = await user.auth.getUser(token);
  if (authError || !auth.user) return { error: reply({ error: "Sessão inválida." }, 401) };
  const { data: storeId, error: storeError } = await user.rpc("my_admin_store_id");
  if (storeError || typeof storeId !== "string")
    return { error: reply({ error: "Acesso restrito à equipe da loja." }, 403) };
  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { storeId, admin };
}

async function customRows(admin: SupabaseClient, storeId: string): Promise<Row[]> {
  const { data, error } = await admin
    .from("store_domains")
    .select("hostname, verified_at, is_primary")
    .eq("store_id", storeId)
    .eq("kind", "custom");
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).filter((r) => !isSystemHost(r.hostname));
}

/** O domínio "principal" da lista: o que não começa com www. */
const mainHost = (rows: Row[]) =>
  rows.find((r) => !r.hostname.startsWith("www."))?.hostname ?? rows[0]?.hostname ?? null;

async function summary(admin: SupabaseClient, storeId: string, statuses?: HostStatus[]) {
  const rows = await customRows(admin, storeId);
  const domain = mainHost(rows);
  return {
    vercelConfigured: vercelConfig() !== null,
    domain,
    active: domain ? rows.find((r) => r.hostname === domain)?.verified_at != null : false,
    hosts: rows
      .map((r) => {
        const s = statuses?.find((x) => x.name === r.hostname);
        return {
          hostname: r.hostname,
          active: r.verified_at !== null,
          misconfigured: s?.misconfigured ?? null,
          verification: s?.verification ?? [],
        };
      })
      .sort((a, b) => a.hostname.length - b.hostname.length),
    records: domain ? dnsRecords(domain) : [],
  };
}

function failure(err: unknown) {
  if (err instanceof VercelError) {
    if (err.code === "domain_taken" || err.status === 409)
      return reply(
        { error: "Esse domínio já está ligado a outro site. Confira se é mesmo o seu domínio." },
        409,
      );
    if (err.status === 403 || err.status === 401)
      return reply({ error: "A ligação com a Vercel não está autorizada. Avise o suporte." }, 503);
    return reply({ error: "A Vercel recusou o domínio. Confira e tente de novo." }, 502);
  }
  return reply({ error: "Não foi possível concluir agora. Tente de novo em instantes." }, 500);
}

export const Route = createFileRoute("/api/admin/domain")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const ctx = await context(request);
        if ("error" in ctx) return ctx.error;
        try {
          return reply(await summary(ctx.admin, ctx.storeId));
        } catch (err) {
          return failure(err);
        }
      },

      POST: async ({ request }) => {
        const ctx = await context(request);
        if ("error" in ctx) return ctx.error;
        const cfg = vercelConfig();
        if (!cfg)
          return reply(
            { error: "O domínio próprio ainda não foi liberado na plataforma. Avise o suporte." },
            503,
          );
        const body = (await request.json().catch(() => ({}))) as {
          action?: string;
          domain?: string;
        };
        try {
          const rows = await customRows(ctx.admin, ctx.storeId);

          if (body.action === "add") {
            if (rows.length > 0)
              return reply({ error: "A loja já tem um domínio. Remova o atual para trocar." }, 409);
            const check = normalizeDomain(String(body.domain ?? ""));
            if (!check.ok) return reply({ error: check.error }, 400);
            const hosts = domainHostnames(check.hostname);
            const { data: taken } = await ctx.admin
              .from("store_domains")
              .select("hostname")
              .in("hostname", hosts);
            if ((taken ?? []).length > 0)
              return reply({ error: "Esse domínio já está em uso em outra loja." }, 409);
            for (const host of hosts)
              await addDomain(cfg, host, host === check.hostname ? undefined : check.hostname);
            const { error } = await ctx.admin.from("store_domains").insert(
              hosts.map((hostname) => ({
                hostname,
                store_id: ctx.storeId,
                kind: "custom",
                is_primary: false,
              })),
            );
            if (error) {
              for (const host of hosts) await removeDomain(cfg, host).catch(() => undefined);
              return reply({ error: "Esse domínio já está em uso em outra loja." }, 409);
            }
            return reply(await summary(ctx.admin, ctx.storeId));
          }

          if (body.action === "verify") {
            if (rows.length === 0) return reply({ error: "Cadastre um domínio primeiro." }, 400);
            const statuses = await Promise.all(rows.map((r) => hostStatus(cfg, r.hostname)));
            const now = new Date().toISOString();
            for (const s of statuses) {
              const ok = s.verified && !s.misconfigured;
              const row = rows.find((r) => r.hostname === s.name)!;
              if (ok !== (row.verified_at !== null))
                await ctx.admin
                  .from("store_domains")
                  .update({ verified_at: ok ? now : null })
                  .eq("hostname", s.name);
            }
            // Domínio principal ativo vira o endereço principal da loja.
            const main = mainHost(rows);
            const mainOk = statuses.find((s) => s.name === main);
            if (main && mainOk?.verified && !mainOk.misconfigured) {
              await ctx.admin
                .from("store_domains")
                .update({ is_primary: false })
                .eq("store_id", ctx.storeId)
                .neq("hostname", main);
              await ctx.admin
                .from("store_domains")
                .update({ is_primary: true })
                .eq("hostname", main);
            }
            return reply(await summary(ctx.admin, ctx.storeId, statuses));
          }

          return reply({ error: "Ação desconhecida." }, 400);
        } catch (err) {
          return failure(err);
        }
      },

      DELETE: async ({ request }) => {
        const ctx = await context(request);
        if ("error" in ctx) return ctx.error;
        const cfg = vercelConfig();
        try {
          const rows = await customRows(ctx.admin, ctx.storeId);
          if (rows.length === 0) return reply(await summary(ctx.admin, ctx.storeId));
          if (cfg) for (const r of rows) await removeDomain(cfg, r.hostname);
          await ctx.admin
            .from("store_domains")
            .delete()
            .in(
              "hostname",
              rows.map((r) => r.hostname),
            );
          // Sem domínio próprio, o endereço automático volta a ser o principal.
          if (rows.some((r) => r.is_primary)) {
            const { data: store } = await ctx.admin
              .from("stores")
              .select("slug")
              .eq("id", ctx.storeId)
              .single();
            if (store?.slug)
              await ctx.admin.from("store_domains").upsert(
                {
                  hostname: storeAddress(store.slug as string),
                  store_id: ctx.storeId,
                  kind: "platform",
                  is_primary: true,
                  verified_at: new Date().toISOString(),
                },
                { onConflict: "hostname" },
              );
          }
          return reply(await summary(ctx.admin, ctx.storeId));
        } catch (err) {
          return failure(err);
        }
      },
    },
  },
});
