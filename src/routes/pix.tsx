import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Copy, CreditCard, Loader2, QrCode } from "lucide-react";
import { SiteShell } from "@/components/shop/SiteShell";
import { Button } from "@/components/ui/button";
import { useCart } from "@/lib/cart";
import { getSupabase } from "@/lib/supabase";
import { pageTitle } from "@/services/storeIdentity";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createFileRoute("/pix")({
  validateSearch: (s: Record<string, unknown>) => ({
    pedido: typeof s["pedido"] === "string" && UUID.test(s["pedido"]) ? s["pedido"] : "",
  }),
  head: ({ matches }) => ({ meta: [{ title: pageTitle("Pagar com Pix", matches) }] }),
  component: PixPage,
});

type Pix = { qr_code: string; qr_base64: string; expires_at: string; total: number };

const money = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function PixPage() {
  const { pedido } = Route.useSearch();
  const [pix, setPix] = useState<Pix | null>(null);
  const [error, setError] = useState("");
  const [paid, setPaid] = useState(false);
  const { clear: clearCart } = useCart();
  // Pago: o carrinho virou pedido.
  useEffect(() => {
    if (paid) clearCart();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paid]);
  const [copied, setCopied] = useState(false);
  const [otherUrl, setOtherUrl] = useState<string | null>(null);
  const asked = useRef(false);

  // Gera (ou reaproveita) o QR do pedido.
  useEffect(() => {
    if (!pedido || asked.current) return;
    asked.current = true;
    void (async () => {
      const sb = getSupabase();
      const { data } = await sb.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return setError("Sessão expirada. Volte ao checkout.");
      const { data: order } = await sb
        .from("orders")
        .select("status,provider_checkout_url")
        .eq("id", pedido)
        .maybeSingle();
      if (order?.status === "paid") return setPaid(true);
      const link = order?.provider_checkout_url;
      if (typeof link === "string" && /^https:\/\//i.test(link)) setOtherUrl(link);
      const res = await fetch("/api/pix", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ order_id: pedido }),
      });
      const body = (await res.json().catch(() => ({}))) as Partial<Pix> & { error?: string };
      if (!res.ok || !body.qr_code || !body.qr_base64)
        return setError(body.error || "Não foi possível gerar o Pix agora.");
      setPix(body as Pix);
    })().catch(() => setError("Não foi possível gerar o Pix agora."));
  }, [pedido]);

  // Confirmação: o aviso do Mercado Pago marca o pedido como pago; a tela só observa.
  useEffect(() => {
    if (!pix || paid) return;
    const timer = setInterval(() => {
      void getSupabase()
        .from("orders")
        .select("status")
        .eq("id", pedido)
        .maybeSingle()
        .then(({ data }) => {
          if (data?.status === "paid") setPaid(true);
        });
    }, 4000);
    return () => clearInterval(timer);
  }, [pix, paid, pedido]);

  const copy = async () => {
    if (!pix) return;
    try {
      await navigator.clipboard.writeText(pix.qr_code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <SiteShell>
      <div className="mx-auto max-w-md px-4 py-8 sm:py-12">
        {!pedido ? (
          <p className="text-center text-muted-foreground">Pedido não encontrado.</p>
        ) : paid ? (
          <section className="rounded-2xl border bg-card p-6 text-center shadow-sm">
            <CheckCircle2 className="mx-auto size-12 text-emerald-600" />
            <h1 className="mt-3 text-2xl font-bold">Pagamento aprovado</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Recebemos seu Pix. O pedido já está com a loja.
            </p>
            <Button asChild className="mt-5 h-11 w-full rounded-xl">
              <Link to="/meus-pedidos">Ver meu pedido</Link>
            </Button>
          </section>
        ) : (
          <section className="rounded-2xl border bg-card p-6 shadow-sm">
            <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
              <QrCode className="size-4" /> Pagar com Pix
            </div>
            {pix ? (
              <>
                <p className="mt-2 text-3xl font-bold tabular-nums">{money(pix.total)}</p>
                <img
                  src={`data:image/png;base64,${pix.qr_base64}`}
                  alt="QR Code do Pix"
                  className="mx-auto mt-5 size-60 rounded-xl border bg-white p-2"
                />
                <p className="mt-4 text-center text-sm text-muted-foreground">
                  Abra o app do seu banco, escolha Pix e leia o QR Code. No celular, use o copia e
                  cola.
                </p>
                <Button
                  onClick={() => void copy()}
                  className="mt-4 h-12 w-full rounded-xl font-bold"
                >
                  <Copy className="mr-2 size-4" />
                  {copied ? "Código copiado" : "Copiar código Pix"}
                </Button>
                <p
                  className="mt-4 flex items-center justify-center gap-2 text-xs text-muted-foreground"
                  aria-live="polite"
                >
                  <Loader2 className="size-3.5 animate-spin" /> Aguardando o pagamento. Esta tela
                  muda sozinha.
                </p>
                {pix.expires_at && (
                  <p className="mt-1 text-center text-xs text-muted-foreground">
                    Válido até{" "}
                    {new Date(pix.expires_at).toLocaleTimeString("pt-BR", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                )}
              </>
            ) : error ? (
              <p role="alert" className="mt-4 text-sm text-destructive">
                {error}
              </p>
            ) : (
              <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Gerando o Pix…
              </p>
            )}
            {otherUrl && (
              <a
                href={otherUrl}
                className="mt-6 flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold hover:bg-muted/50"
              >
                <CreditCard className="size-4" /> Prefiro cartão ou outra forma
              </a>
            )}
          </section>
        )}
      </div>
    </SiteShell>
  );
}
