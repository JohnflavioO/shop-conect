import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Mail, MessageCircle, ShoppingBag } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SeePlansLink } from "@/components/portal/SeePlansLink";
import { Switch } from "@/components/ui/switch";
import { PaymentRecoveryPanel } from "@/components/portal/PaymentRecoveryPanel";
import { adminStoreId } from "@/lib/currentStore";
import { useMyStorePlan } from "@/lib/myStorePlan";
import { storeAddress } from "@/lib/platformHost";
import { getSupabase } from "@/lib/supabase";
import {
  RECOVERY_MAX_AGE_DAYS,
  UNFINISHED_ORDER_STATUSES,
  savedCartMessage,
  whatsappSavedCartLink,
  type RecoverableOrder,
  type SavedCart,
} from "@/lib/orders";

const REMINDERS_KEY = "bewe-admin-cart-reminders";

function timeAgo(iso: string, now: number) {
  const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `há ${hours} h`;
  return `há ${Math.round(hours / 24)} dias`;
}

/** Lembretes abertos ficam salvos só neste navegador, para a equipe não repetir o contato. */
function loadReminders(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(REMINDERS_KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

/** Quem chegou ao pagamento e não pagou, e quem deixou itens no carrinho (clientes logados). */
export function AdminAbandonedCarts() {
  const ordersQuery = useQuery({
    queryKey: ["admin", "abandoned", "orders"],
    queryFn: async () => {
      const since = new Date(Date.now() - RECOVERY_MAX_AGE_DAYS * 86_400_000).toISOString();
      const { data, error } = await getSupabase()
        .from("orders")
        .select(
          "id,status,total,created_at,provider_charge_id,provider_checkout_url,payment_link_created_at,customer_name,customer_phone,order_items(name_snapshot,qty,color)",
        )
        .eq("store_id", await adminStoreId())
        .in("status", [...UNFINISHED_ORDER_STATUSES])
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(250);
      if (error) throw error;
      return (data ?? []) as unknown as RecoverableOrder[];
    },
    staleTime: 30_000,
  });

  return (
    <div className="space-y-6">
      <section>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-sidebar-primary">
          Marketing
        </p>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight">Carrinhos abandonados</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Quem não finalizou a compra. Abra o WhatsApp com a mensagem pronta e revise antes de
          enviar. Quando o cliente volta à loja, ele também vê um aviso de que deixou itens no
          carrinho.
        </p>
      </section>
      <AutoEmailCard />
      {ordersQuery.isError ? (
        <p className="rounded-xl border p-4 text-sm text-destructive">
          Não foi possível carregar os pagamentos não concluídos.
        </p>
      ) : (
        !ordersQuery.isPending && <PaymentRecoveryPanel orders={ordersQuery.data ?? []} />
      )}
      <SavedCartsPanel />
    </div>
  );
}

/** Liga o e-mail automático: 3 horas depois, um por carrinho, só para clientes com conta. */
function AutoEmailCard() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["admin", "abandoned", "auto-email"],
    queryFn: async () => {
      const sb = getSupabase();
      const [available, current] = await Promise.all([
        sb.rpc("admin_cart_email_available"),
        sb.rpc("admin_abandoned_cart_email"),
      ]);
      if (available.error) throw available.error;
      if (current.error) throw current.error;
      return { available: available.data === true, on: current.data === true };
    },
    staleTime: 60_000,
  });
  const save = useMutation({
    mutationFn: async (on: boolean) => {
      const { error } = await getSupabase().rpc("admin_set_abandoned_cart_email", { p_on: on });
      if (error) throw error;
      return on;
    },
    onSuccess: (on) => {
      queryClient.setQueryData(["admin", "abandoned", "auto-email"], { available: true, on });
      toast.success(on ? "E-mail automático ligado." : "E-mail automático desligado.");
    },
    onError: () => toast.error("Não foi possível salvar. Tente de novo."),
  });
  const available = query.data?.available === true;
  // Ligado mas fora do plano (revogado): nada é enviado, então mostra desligado.
  const on = available && query.data?.on === true;
  return (
    <section className="flex flex-wrap items-start justify-between gap-4 rounded-xl border bg-card p-4 shadow-sm">
      <div className="max-w-2xl">
        <h3 className="flex items-center gap-2 font-semibold">
          <Mail className="size-4 text-sidebar-primary" aria-hidden />
          E-mail automático
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Envia um e-mail 3 horas depois para o cliente com conta que deixou itens no carrinho, com
          os produtos e o botão para finalizar. Um e-mail por carrinho; o cliente pode pedir para
          não receber mais.
        </p>
        {query.isSuccess && !available ? (
          <p className="mt-2 text-xs font-medium text-amber-700">
            Faz parte do plano Venda+. <SeePlansLink />
          </p>
        ) : null}
      </div>
      <label className="flex items-center gap-2 text-sm font-medium">
        <Switch
          checked={on}
          disabled={query.isPending || query.isError || !available || save.isPending}
          onCheckedChange={(value) => save.mutate(value)}
          aria-label="E-mail automático de carrinho abandonado"
        />
        {query.isError
          ? "Indisponível"
          : !query.isPending && !available
            ? "Venda+"
            : on
              ? "Ligado"
              : "Desligado"}
      </label>
    </section>
  );
}

function SavedCartsPanel() {
  const plan = useMyStorePlan().data;
  const storeName = plan?.store_name ?? "";
  const storeUrl = plan?.store_slug ? `https://${storeAddress(plan.store_slug)}/carrinho` : "";
  const [reminders, setReminders] = useState<Record<string, string>>({});
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setReminders(loadReminders());
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const cartsQuery = useQuery({
    queryKey: ["admin", "abandoned", "carts"],
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("admin_abandoned_carts");
      if (error) throw error;
      return (data ?? []) as SavedCart[];
    },
    staleTime: 30_000,
  });
  const carts = cartsQuery.data ?? [];

  // A chave inclui a data: o carrinho mudou, o lembrete volta a valer.
  const reminderKey = (cart: SavedCart) => `${cart.user_id}|${cart.updated_at}`;
  const markReminder = (cart: SavedCart) => {
    const next = { ...reminders, [reminderKey(cart)]: new Date().toISOString() };
    setReminders(next);
    try {
      localStorage.setItem(REMINDERS_KEY, JSON.stringify(next));
    } catch {
      /* ignora */
    }
  };
  const copyMessage = async (cart: SavedCart) => {
    try {
      await navigator.clipboard.writeText(savedCartMessage(cart, storeName, storeUrl));
      toast.success("Mensagem copiada.");
      markReminder(cart);
    } catch {
      toast.error("Não foi possível copiar. Selecione o texto manualmente.");
    }
  };

  return (
    <section
      className="overflow-hidden rounded-xl border bg-card shadow-sm"
      aria-label="Itens deixados no carrinho"
    >
      <div className="border-b p-4">
        <h3 className="flex items-center gap-2 font-semibold">
          <ShoppingBag className="size-4 text-sidebar-primary" aria-hidden />
          Itens deixados no carrinho
        </h3>
        <p className="mt-1 max-w-2xl text-xs text-muted-foreground">
          Clientes com conta que colocaram produtos no carrinho há mais de 1 hora (até 30 dias) e
          não foram ao pagamento. Visitantes sem conta não aparecem aqui: eles veem o aviso na loja.
        </p>
      </div>
      {cartsQuery.isPending ? (
        <p className="p-6 text-center text-sm text-muted-foreground">Carregando…</p>
      ) : cartsQuery.isError ? (
        <p className="p-6 text-center text-sm text-destructive">
          Não foi possível carregar os carrinhos.
        </p>
      ) : carts.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">
          Nenhum carrinho abandonado agora.
        </p>
      ) : (
        <ul className="divide-y">
          {carts.map((cart) => {
            const link = whatsappSavedCartLink(cart, storeName, storeUrl);
            const remindedAt = reminders[reminderKey(cart)];
            const items = cart.items
              .map((item) => `${item.qty}× ${item.name || item.slug}`)
              .join(", ");
            return (
              <li key={cart.user_id} className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{cart.name || cart.email || "Cliente sem nome"}</p>
                  <p className="mt-0.5 truncate text-sm text-muted-foreground">{items}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {timeAgo(cart.updated_at, now)}
                    {cart.email && cart.name ? ` · ${cart.email}` : ""}
                    {remindedAt ? ` · lembrete aberto ${timeAgo(remindedAt, now)}` : ""}
                    {!link ? " · sem telefone válido" : ""}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" variant="outline" onClick={() => void copyMessage(cart)}>
                    <Copy className="mr-1.5 size-3.5" />
                    Copiar mensagem
                  </Button>
                  {link ? (
                    <Button
                      asChild
                      size="sm"
                      className="bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                      <a
                        href={link}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => markReminder(cart)}
                      >
                        <MessageCircle className="mr-1.5 size-3.5" />
                        {remindedAt ? "Abrir de novo" : "Lembrar no WhatsApp"}
                      </a>
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
