import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  ClipboardList,
  MessageCircle,
  PackageCheck,
  UserRound,
  Trash2,
} from "lucide-react";
import { SiteShell } from "@/components/shop/SiteShell";
import { EmptyState, ErrorState } from "@/components/shop/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api";
import { getSupabase } from "@/lib/supabase";
import { ORDER_STATUS_LABEL, orderService } from "@/services";
import { pageTitle } from "@/services/storeIdentity";
import { fetchStoreContact, STORE_CONTACT_KEY } from "@/services/storeContact";
import { deliveryChatUrl } from "@/lib/deliveryChat";

export const Route = createFileRoute("/meus-pedidos")({
  head: ({ matches }) => ({
    meta: [
      { title: pageTitle("Minha conta", matches) },
      {
        name: "description",
        content: "Consulte seus pedidos e mantenha seus dados de contato atualizados.",
      },
      { property: "og:title", content: pageTitle("Minha conta", matches) },
      {
        property: "og:description",
        content: "Consulte seus pedidos e mantenha seus dados de contato atualizados.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CustomerAccount,
});

/** Só abre links de pagamento https; qualquer outro valor é tratado como ausente. */
const isHttps = (url: string | null): url is string => {
  if (!url) return false;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
};
const brl = (n: number) =>
  Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function CustomerAccount() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const account = useQuery({
    queryKey: ["customer-account"],
    queryFn: async () => {
      const supabase = getSupabase();
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) return null;
      const { data, error } = await supabase.auth.getUser();
      if (error) throw error;
      if (!data.user) return null;
      return {
        email: data.user.email ?? "",
        name: String(data.user.user_metadata?.["full_name"] ?? ""),
        phone: String(data.user.user_metadata?.["phone"] ?? ""),
      };
    },
    retry: false,
  });
  const contact = useQuery({ queryKey: STORE_CONTACT_KEY, queryFn: fetchStoreContact });
  const orders = useQuery({
    queryKey: ["my-orders"],
    queryFn: orderService.list,
    retry: false,
    enabled: Boolean(account.data),
  });

  const [showAllOrders, setShowAllOrders] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  useEffect(() => {
    if (account.data) {
      setName(account.data.name);
      setPhone(account.data.phone);
    }
  }, [account.data]);
  const deleteOrder = useMutation({
    mutationFn: (orderId: string) => orderService.deleteUnpaid(orderId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["my-orders"] });
      await queryClient.invalidateQueries({ queryKey: ["admin-dashboard", "orders-count"] });
    },
  });

  const saveProfile = useMutation({
    mutationFn: async () => {
      const cleanName = name.trim();
      const cleanPhone = phone.trim();
      if (cleanName.length < 2) throw new Error("Informe seu nome completo.");
      if (cleanPhone.replace(/\\D/g, "").length < 10)
        throw new Error("Informe um telefone com DDD.");
      const { error } = await getSupabase().auth.updateUser({
        data: { full_name: cleanName, phone: cleanPhone },
      });
      if (error) throw new Error("Não foi possível salvar seus dados. Tente novamente.");
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["customer-account"] }),
  });

  const signedOut =
    account.data === null ||
    (account.isError && account.error instanceof ApiError && account.error.status === 401);
  return (
    <SiteShell>
      <div className="mx-auto max-w-5xl px-4 py-10 sm:py-14">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.22em] text-brand">
              Área do cliente
            </p>
            <h1 className="mt-2 font-display text-3xl font-bold sm:text-4xl">Minha conta</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Seus dados e suas compras em um só lugar.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link to="/catalogo">
              Continuar comprando <ArrowRight className="ml-2 size-4" />
            </Link>
          </Button>
        </div>

        {account.isPending ? (
          <p className="mt-8 text-sm text-muted-foreground">Carregando sua conta…</p>
        ) : signedOut ? (
          <div className="mt-8 rounded-xl border bg-card p-6">
            <h2 className="font-display text-xl font-semibold">Entre para acessar sua conta</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Faça login para consultar pedidos e atualizar seus dados.
            </p>
            <Button asChild className="mt-4">
              <Link to="/entrar">Entrar</Link>
            </Button>
          </div>
        ) : account.isError ? (
          <div className="mt-8">
            <ErrorState message="Não foi possível carregar sua conta. Atualize a página e tente novamente." />
          </div>
        ) : (
          <>
            <div className="mt-8 grid gap-4 md:grid-cols-3">
              <div className="rounded-xl border bg-card p-5">
                <div className="flex size-10 items-center justify-center rounded-lg bg-secondary">
                  <UserRound className="size-5" />
                </div>
                <p className="mt-4 text-sm text-muted-foreground">Perfil</p>
                <p className="mt-1 font-semibold">{account.data?.name || "Complete seu nome"}</p>
                <p className="mt-1 truncate text-sm text-muted-foreground">{account.data?.email}</p>
              </div>
              <div className="rounded-xl border bg-card p-5">
                <div className="flex size-10 items-center justify-center rounded-lg bg-secondary">
                  <ClipboardList className="size-5" />
                </div>
                <p className="mt-4 text-sm text-muted-foreground">Histórico</p>
                <p className="mt-1 font-semibold">
                  {orders.data ? `${orders.data.length} pedido(s)` : "Pedidos"}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Consulte aqui as compras da sua conta.
                </p>
              </div>
              <div className="rounded-xl border bg-card p-5">
                <div className="flex size-10 items-center justify-center rounded-lg bg-secondary">
                  <PackageCheck className="size-5" />
                </div>
                <p className="mt-4 text-sm text-muted-foreground">Acompanhamento</p>
                <p className="mt-1 font-semibold">Status dos pedidos</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Acompanhe ao lado a situação de cada compra e conclua pagamentos pendentes.
                </p>
              </div>
            </div>

            <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(280px,0.72fr)_minmax(0,1.6fr)]">
              <section className="rounded-xl border bg-card p-6">
                <h2 className="font-display text-xl font-semibold">Dados pessoais</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Mantenha seu nome e telefone atualizados para facilitar o atendimento.
                </p>
                <form
                  className="mt-6 space-y-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveProfile.mutate();
                  }}
                >
                  <div>
                    <Label htmlFor="customer-name">Nome completo</Label>
                    <Input
                      id="customer-name"
                      autoComplete="name"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label htmlFor="customer-email">E-mail</Label>
                    <Input
                      id="customer-email"
                      type="email"
                      value={account.data?.email ?? ""}
                      readOnly
                      disabled
                      className="mt-1 bg-muted"
                    />
                    <p className="mt-1 text-xs text-muted-foreground">
                      Para alterar o e-mail, será necessário confirmar o novo endereço.
                    </p>
                  </div>
                  <div>
                    <Label htmlFor="customer-phone">Telefone / WhatsApp</Label>
                    <Input
                      id="customer-phone"
                      autoComplete="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="mt-1"
                    />
                  </div>
                  {saveProfile.isError && (
                    <p role="alert" className="text-sm text-destructive">
                      {saveProfile.error.message}
                    </p>
                  )}
                  {saveProfile.isSuccess && (
                    <p role="status" className="text-sm text-green-700">
                      Dados atualizados.
                    </p>
                  )}
                  <Button type="submit" disabled={saveProfile.isPending}>
                    {saveProfile.isPending ? "Salvando…" : "Salvar alterações"}
                  </Button>
                </form>
              </section>

              <section className="rounded-xl border bg-card p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-xl font-semibold">Meus pedidos</h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Histórico e situação das suas compras.
                    </p>
                  </div>
                </div>
                {deleteOrder.isError && (
                  <p role="alert" className="mt-3 text-sm text-destructive">
                    {deleteOrder.error.message}
                  </p>
                )}
                {deleteOrder.isSuccess && (
                  <p role="status" className="mt-3 text-sm text-green-700">
                    Pedido cancelado e removido da sua lista.
                  </p>
                )}
                <div className="mt-5">
                  {orders.isPending ? (
                    <p className="text-sm text-muted-foreground">Consultando pedidos…</p>
                  ) : orders.isError ? (
                    <div className="rounded-lg border border-dashed p-4">
                      <p className="font-medium">Histórico indisponível no momento</p>
                      <p className="mt-1 text-sm text-muted-foreground">{orders.error.message}</p>
                    </div>
                  ) : orders.data.length === 0 ? (
                    <EmptyState title="Você ainda não fez pedidos">
                      <Link to="/catalogo" className="underline">
                        Explorar produtos
                      </Link>
                    </EmptyState>
                  ) : (
                    <div>
                      <ul className="grid gap-3 xl:grid-cols-2">
                        {orders.data.slice(0, showAllOrders ? orders.data.length : 4).map((o) => (
                          <li key={o.id} className="rounded-lg border p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-sm text-muted-foreground">
                                <strong className="font-mono text-foreground">
                                  #{o.id.slice(0, 8).toUpperCase()}
                                </strong>{" "}
                                · {new Date(o.created_at).toLocaleDateString("pt-BR")}
                              </span>
                              <span className="rounded-full bg-secondary px-3 py-1 text-xs font-semibold">
                                {ORDER_STATUS_LABEL[o.status] ?? o.status}
                              </span>
                            </div>
                            <ul className="mt-3 space-y-1 text-sm">
                              {o.order_items.map((i, k) => (
                                <li key={k}>
                                  {i.qty}× {i.name_snapshot}
                                  {i.color ? ` (cor ${i.color})` : ""} — {brl(i.unit_price)}
                                </li>
                              ))}
                            </ul>
                            {Number(o.shipping_amount) > 0 && (
                              <p className="mt-2 text-sm text-muted-foreground">
                                Entrega: {brl(Number(o.shipping_amount))}
                              </p>
                            )}
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                              <p className="font-semibold">Total: {brl(o.total)}</p>
                              <div className="flex flex-wrap items-center gap-2">
                                {(() => {
                                  const chat = deliveryChatUrl(contact.data?.whatsapp ?? "", o);
                                  return chat ? (
                                    <Button
                                      asChild
                                      size="sm"
                                      className="bg-[#1f7a4d] text-white hover:bg-[#17613d]"
                                    >
                                      <a href={chat} target="_blank" rel="noreferrer">
                                        <MessageCircle className="mr-1.5 size-4" />
                                        {o.shipping_snapshot?.kind === "pickup"
                                          ? "Combinar retirada pelo WhatsApp"
                                          : "Combinar entrega pelo WhatsApp"}
                                      </a>
                                    </Button>
                                  ) : null;
                                })()}
                                {o.status === "pending_payment" &&
                                  (isHttps(o.provider_checkout_url) ? (
                                    <Button
                                      asChild
                                      size="sm"
                                      className="bg-brand text-white hover:bg-brand-strong"
                                    >
                                      <a href={o.provider_checkout_url}>
                                        Pagar agora <ArrowRight className="ml-1.5 size-4" />
                                      </a>
                                    </Button>
                                  ) : (
                                    <span className="text-xs text-muted-foreground">
                                      Pagamento não iniciado.
                                    </span>
                                  ))}
                                {(o.status === "pending_payment" || o.status === "rejected") && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                    disabled={deleteOrder.isPending}
                                    onClick={() => {
                                      if (
                                        window.confirm(
                                          "Cancelar e remover este pedido da sua lista? O link externo de pagamento pode continuar acessível. Se um pagamento for confirmado após o cancelamento, ele será encaminhado para análise de reembolso.",
                                        )
                                      )
                                        deleteOrder.mutate(o.id);
                                    }}
                                  >
                                    <Trash2 className="mr-1.5 size-4" /> Excluir pedido
                                  </Button>
                                )}
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                      {orders.data.length > 4 && (
                        <button
                          type="button"
                          onClick={() => setShowAllOrders((value) => !value)}
                          className="mt-4 text-sm font-semibold text-brand hover:underline"
                        >
                          {showAllOrders
                            ? "Recolher histórico"
                            : "Ver todos os pedidos (" + (orders.data.length - 4) + " anteriores)"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </section>
            </div>
          </>
        )}
      </div>
    </SiteShell>
  );
}
