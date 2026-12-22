import { createFileRoute } from "@tanstack/react-router";
import { visitPlace } from "@/server/visitPlace";

/** Cidade aproximada do visitante, pelos cabeçalhos da Vercel. Não lê nem guarda o IP. */
export const Route = createFileRoute("/api/public/local")({
  server: {
    handlers: {
      GET: ({ request }) =>
        Response.json(visitPlace(request.headers), {
          headers: { "Cache-Control": "private, no-store" },
        }),
    },
  },
});
