import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { comparisonProducts } from "@/server/catalog/comparison";

/** Dados da comparação de produtos; recusa (403) loja sem o recurso. */
export const Route = createFileRoute("/api/public/comparacao")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"] ?? "";
        const key =
          process.env["SUPABASE_PUBLISHABLE_KEY"] ??
          process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ??
          "";
        if (!url || !key)
          return Response.json({ error: "Servidor não configurado." }, { status: 503 });
        const db = createClient(url, key, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
        const result = await comparisonProducts(db, host);
        return Response.json(result.body, {
          status: result.status,
          headers: { "Cache-Control": result.status === 200 ? "public, max-age=60" : "no-store" },
        });
      },
    },
  },
});
