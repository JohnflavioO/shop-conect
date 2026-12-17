import { createFileRoute } from "@tanstack/react-router";
import { reply, requestUser } from "@/server/billing/context";
import { KIT_FILE_MAX, kitFileType, kitItemFromBody } from "@/lib/partnerKit";

/**
 * Central > Kit do parceiro (só o super admin).
 * GET                         → todos os itens (publicados e rascunhos).
 * POST save { id?, ... }      → cria/edita um item.
 * POST delete { id }          → apaga um item.
 * POST upload { data base64 } → arte (JPG, PNG, WebP) ou PDF de até 3 MB; devolve a URL.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
} as const;

async function platformAdmin(request: Request) {
  const ctx = await requestUser(request);
  if ("error" in ctx) return ctx;
  const { data, error } = await ctx.user.rpc("is_platform_admin");
  if (error || data !== true)
    return { error: reply({ error: "Acesso restrito ao administrador da plataforma." }, 403) };
  return ctx;
}

export const Route = createFileRoute("/api/central/kit-parceiro")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const ctx = await platformAdmin(request);
        if ("error" in ctx) return ctx.error;
        const { data, error } = await ctx.admin
          .from("partner_kit_items")
          .select("id,kind,title,body,channel,file_url,gallery,sort_order,published")
          .order("kind")
          .order("sort_order")
          .order("created_at");
        if (error)
          return reply(
            {
              error: /partner_kit_items/.test(error.message)
                ? "O kit ainda não existe no banco: falta aplicar a migration 20270116120000_kit_do_parceiro."
                : "Não foi possível ler o kit.",
            },
            503,
          );
        return reply({ items: data ?? [] });
      },
      POST: async ({ request }) => {
        const ctx = await platformAdmin(request);
        if ("error" in ctx) return ctx.error;
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        const action = body?.["action"];

        if (action === "upload") {
          const raw = typeof body?.["data"] === "string" ? body["data"] : "";
          if (!raw || raw.length > Math.ceil((KIT_FILE_MAX * 4) / 3) + 8)
            return reply({ error: "Arquivo: até 3 MB." }, 400);
          const bytes = new Uint8Array(Buffer.from(raw, "base64"));
          const type = kitFileType(bytes);
          if (!type || bytes.length > KIT_FILE_MAX)
            return reply(
              { error: "Envie uma imagem (JPG, PNG ou WebP) ou um PDF de até 3 MB." },
              400,
            );
          const path = `${crypto.randomUUID()}.${EXT[type]}`;
          const { error } = await ctx.admin.storage.from("partner-kit").upload(path, bytes, {
            contentType: type,
            cacheControl: "31536000",
            upsert: false,
          });
          if (error) return reply({ error: "Não foi possível enviar o arquivo." }, 500);
          return reply({
            url: ctx.admin.storage.from("partner-kit").getPublicUrl(path).data.publicUrl,
          });
        }

        if (action === "save") {
          const id = typeof body?.["id"] === "string" && UUID.test(body["id"]) ? body["id"] : null;
          const input = kitItemFromBody(body);
          if ("error" in input) return reply({ error: input.error }, 400);
          const result = id
            ? await ctx.admin
                .from("partner_kit_items")
                .update({ ...input, updated_at: new Date().toISOString() })
                .eq("id", id)
                .select("id")
            : await ctx.admin.from("partner_kit_items").insert(input).select("id");
          if (result.error) return reply({ error: "Não foi possível salvar." }, 500);
          if (!result.data?.length) return reply({ error: "Item não encontrado." }, 404);
          return reply({ id: (result.data[0] as { id: string }).id });
        }

        if (action === "delete") {
          const id = typeof body?.["id"] === "string" && UUID.test(body["id"]) ? body["id"] : "";
          const { error } = await ctx.admin.from("partner_kit_items").delete().eq("id", id);
          if (error) return reply({ error: "Não foi possível apagar." }, 500);
          return reply({ ok: true });
        }
        return reply({ error: "Ação desconhecida." }, 400);
      },
    },
  },
});
