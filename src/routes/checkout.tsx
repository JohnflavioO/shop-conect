import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState, useRef } from "react";
import { ArrowRight, CheckCircle2, Coins, LockKeyhole, UserRound } from "lucide-react";
import { SiteShell } from "@/components/shop/SiteShell";
import { EmptyState, ErrorState } from "@/components/shop/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cartKey, useCart } from "@/lib/cart";
import { sumByProduct } from "@/lib/quoteItems";
import { orderService } from "@/services";
import { getSupabase } from "@/lib/supabase";
import { useCartPricing } from "@/lib/useCartPricing";
import { useLoyalty } from "@/hooks/useLoyalty";
import { pointsForAmount } from "@/lib/loyalty";
import { ProductImage } from "@/components/shop/ProductCard";
import { formatPrice } from "@/services/catalog";
import {
  trackAddPaymentInfo,
  trackAddShippingInfo,
  trackBeginCheckout,
  type AnalyticsItem,
} from "@/lib/analytics";
import { pageTitle } from "@/services/storeIdentity";
import { currentStoreId } from "@/lib/currentStore";
import { fillFromLastOrder, needsLastOrder, profileFromMetadata } from "@/lib/checkoutProfile";
import { ensureCheckoutSession, isGuest } from "@/lib/checkoutSession";
import { lookupCep } from "@/lib/cep";
import { LoyaltyName, StoreName } from "@/services/storeIdentity";

export const Route = createFileRoute("/checkout")({
  head: ({ matches }) => ({
    meta: [
      { title: pageTitle("Checkout", matches) },
      {
        name: "description",
        content: "Informe entrega e pagamento para finalizar seu pedido.",
      },
      { property: "og:title", content: pageTitle("Checkout", matches) },
      {
        property: "og:description",
        content: "Informe entrega e pagamento para finalizar seu pedido.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Checkout,
});

function Checkout() {
  const { items } = useCart();
  const profile = useQuery({
    queryKey: ["checkout-profile"],
    queryFn: async () => {
      const { data, error } = await getSupabase().auth.getSession();
      if (error) throw error;
      const user = data.session?.user ?? null;
      if (!user)
        return {
          authenticated: false,
          name: "",
          document: "",
          phone: "",
          email: "",
          cep: "",
          street: "",
          number: "",
          complement: "",
          district: "",
          city: "",
          state: "",
        };
      // getUser: dados atuais do cadastro (a sessão guardada pode estar com dados antigos).
      const fresh = await getSupabase()
        .auth.getUser()
        .catch(() => null);
      const meta = (fresh?.data.user ?? user).user_metadata ?? {};
      let saved = profileFromMetadata(meta);
      if (needsLastOrder(saved)) {
        try {
          const { data: last } = await getSupabase()
            .from("orders")
            .select(
              "customer_name,customer_document,customer_phone,shipping_cep,shipping_street,shipping_number,shipping_complement,shipping_district,shipping_city,shipping_state",
            )
            .eq("user_id", user.id)
            .eq("store_id", await currentStoreId())
            .not("customer_document", "is", null)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          saved = fillFromLastOrder(saved, last);
        } catch {
          // Sem pedido anterior: segue com o cadastro.
        }
      }
      return { authenticated: !isGuest(user), email: user.email ?? "", ...saved };
    },
    staleTime: 60_000,
    retry: false,
  });
  const [delivery, setDelivery] = useState({
    name: "",
    document: "",
    phone: "",
    email: "",
    cep: "",
    street: "",
    number: "",
    complement: "",
    district: "",
    city: "",
    state: "",
  });
  const [shippingOptions, setShippingOptions] = useState<
    Array<{
      id: string;
      provider: string;
      service: string;
      price: number;
      kind?: "pickup" | "local_delivery" | "carrier";
      delivery_days: number | null;
      estimated_date?: string;
      description: string;
      requires_cpf?: boolean;
      requires_plate?: boolean;
      quote_token: string;
    }>
  >([]);
  const [productsSubtotal, setProductsSubtotal] = useState<number | null>(null);
  const [selectedShipping, setSelectedShipping] = useState<{
    provider: string;
    service: string;
    quote_token: string;
  } | null>(null);
  const [pickupAuthorization, setPickupAuthorization] = useState({ name: "", cpf: "", plate: "" });
  const [shippingNotices, setShippingNotices] = useState<string[]>([]);
  const [shippingProviders, setShippingProviders] = useState<{
    melhor_envio?: string;
    pickup?: string;
  }>({});
  const loyaltyDiscountRef = useRef(0);
  const shippingMutation = useMutation({
    mutationFn: async () => {
      const sb = getSupabase();
      const session = await ensureCheckoutSession(sb);
      const response = await fetch("/api/shipping", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + session.access_token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          cep: delivery.cep,
          discount: loyaltyDiscountRef.current,
          items: sumByProduct(items.map((i) => ({ id: i.slug, qty: i.qty }))).map((i) => ({
            product_id: i.id,
            qty: i.qty,
          })),
        }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        options?: typeof shippingOptions;
        products_subtotal?: number;
        providers?: { melhor_envio?: string; pickup?: string };
        notices?: string[];
        error?: string;
      };
      if (!response.ok) throw new Error(result.error || "Não foi possível calcular o frete.");
      return result;
    },
    onSuccess: (result) => {
      setShippingOptions(result.options || []);
      setProductsSubtotal(
        Number.isFinite(result.products_subtotal) ? Number(result.products_subtotal) : null,
      );
      setShippingProviders(result.providers || {});
      setShippingNotices(result.notices || []);
      setSelectedShipping(null);
    },
  });
  const pricing = useCartPricing(items);
  const analyticsItems = (): AnalyticsItem[] =>
    items.map((item) => ({
      id: item.slug,
      name: item.name,
      price: pricing.lineFor(item)?.unitPrice ?? null,
      quantity: item.qty,
    }));
  // begin_checkout uma vez por visita ao checkout, quando os preços do carrinho já estão disponíveis.
  const [checkoutTracked, setCheckoutTracked] = useState(false);
  useEffect(() => {
    if (checkoutTracked || items.length === 0 || pricing.isPending) return;
    trackBeginCheckout(analyticsItems(), pricing.currency);
    setCheckoutTracked(true);
  }, [checkoutTracked, items.length, pricing.isPending]); // eslint-disable-line react-hooks/exhaustive-deps
  // Subtotal devolvido pela cotação de frete (preço de cliente final).
  const summarySubtotal = productsSubtotal;
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  // Programa de pontos: o servidor recalcula e aplica; aqui é a prévia do desconto.
  const [usePoints, setUsePoints] = useState(false);
  const loyalty = useLoyalty(summarySubtotal ?? pricing.subtotal);
  const loyaltyQuote =
    loyalty.data?.eligible && (loyalty.data.redeem?.maxPoints ?? 0) > 0
      ? loyalty.data.redeem!
      : null;
  const loyaltyPoints = usePoints && loyaltyQuote ? loyaltyQuote.maxPoints : 0;
  const loyaltyDiscount = usePoints && loyaltyQuote ? loyaltyQuote.maxDiscount : 0;
  const loyaltyRate = loyalty.data?.settings?.points_per_real ?? 0;
  // Frete grátis / pedido mínimo usam o subtotal já com desconto.
  loyaltyDiscountRef.current = loyaltyDiscount;
  const m = useMutation({
    mutationFn: async () => {
      const supabase = getSupabase();
      const data = { session: await ensureCheckoutSession(supabase) };
      const cleaned = Object.fromEntries(
        Object.entries(delivery).map(([k, v]) => [k, typeof v === "string" ? v.trim() : ""]),
      ) as typeof delivery;
      if (!selectedShipping)
        throw new Error("Calcule e selecione o frete antes de continuar para o pagamento.");
      const pickup = selectedShipping.provider === "pickup";
      const chosenOption = shippingOptions.find(
        (option) => option.quote_token === selectedShipping.quote_token,
      );
      // Retirada não exige endereço; entrega exige endereço completo e telefone.
      const missing = [
        "name",
        "document",
        "phone",
        "email",
        ...(pickup ? [] : ["cep", "street", "number", "district", "city", "state"]),
      ].find((k) => !cleaned[k as keyof typeof cleaned]);
      if (missing)
        throw new Error("Preencha todos os campos obrigatórios de entrega e identificação.");
      const pickupData = {
        name: pickupAuthorization.name.trim(),
        cpf: pickupAuthorization.cpf.replace(/\D/g, ""),
        plate: pickupAuthorization.plate.trim().toUpperCase(),
      };
      const needCpf = pickup && chosenOption?.requires_cpf === true;
      const needPlate = pickup && chosenOption?.requires_plate === true;
      if (pickup && !pickupData.name)
        throw new Error("Para retirar o pedido, informe o nome completo de quem vai retirar.");
      if (needCpf && pickupData.cpf.length !== 11)
        throw new Error("Para retirar o pedido, informe um CPF válido.");
      if (
        needPlate &&
        !/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$|^[A-Z]{3}-?[0-9]{4}$/.test(pickupData.plate)
      )
        throw new Error("Para retirar o pedido, informe a placa do veículo.");
      if (!data.session?.user)
        throw new Error(
          "Não foi possível iniciar sua sessão de compra. Entre ou crie uma conta para continuar.",
        );
      // O pedido recebe uma cópia permanente dos dados no servidor para faturamento e expedição.
      await supabase.auth.updateUser({
        data: {
          full_name: cleaned.name,
          cpf: cleaned.document,
          phone: cleaned.phone,
          shipping_cep: cleaned.cep,
          shipping_street: cleaned.street,
          shipping_number: cleaned.number,
          shipping_complement: cleaned.complement,
          shipping_district: cleaned.district,
          shipping_city: cleaned.city,
          shipping_state: cleaned.state,
        },
      });
      return orderService.create(
        items.map((i) => ({ slug: i.slug, qty: i.qty })),
        cleaned as typeof delivery,
        idempotencyKey,
        selectedShipping,
        pickup
          ? {
              name: pickupData.name,
              cpf: needCpf ? pickupData.cpf : "",
              plate: needPlate ? pickupData.plate : "",
            }
          : null,
        loyaltyPoints,
      );
    },
    // Cotação vencida, carrinho alterado ou opção desativada: cota de novo e mostra o novo preço.
    onError: (error) => {
      if ((error as { status?: number }).status === 409 && delivery.cep) shippingMutation.mutate();
    },
    onSuccess: (result) => {
      trackAddPaymentInfo(analyticsItems(), result.total, pricing.currency);
      // Mercado Pago com Pix: QR na própria loja (cartão e boleto seguem pelo link).
      if (result.pix_here) {
        window.location.assign(`/pix?pedido=${encodeURIComponent(result.order_id)}`);
        return;
      }
      window.location.assign(result.checkout_url);
    },
  });
  // CEP completo: preenche o endereço e já consulta o frete, sem clique extra.
  const cepDigits = delivery.cep.replace(/\D/g, "");
  const lastCep = useRef("");
  const [cepStatus, setCepStatus] = useState<"idle" | "loading" | "notfound" | "offline">("idle");
  useEffect(() => {
    if (cepDigits.length !== 8 || cepDigits === lastCep.current || items.length === 0) return;
    lastCep.current = cepDigits;
    let alive = true;
    setCepStatus("loading");
    lookupCep(cepDigits)
      .then((address) => {
        if (!alive) return;
        setCepStatus(address ? "idle" : "notfound");
        if (address)
          setDelivery((p) => ({
            ...p,
            street: address.street || p.street,
            district: address.district || p.district,
            city: address.city || p.city,
            state: address.state || p.state,
          }));
      })
      .catch(() => alive && setCepStatus("offline"));
    if (!shippingMutation.isPending) shippingMutation.mutate();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cepDigits]);
  useEffect(() => {
    if (!profile.data) return;
    const { name, document, phone, email, cep, street, number, complement, district, city, state } =
      profile.data;
    setDelivery({
      name,
      document,
      phone,
      email,
      cep,
      street,
      number,
      complement,
      district,
      city,
      state,
    });
  }, [profile.data]);
  return (
    <SiteShell>
      <div className="min-h-screen bg-secondary">
        <div className="mx-auto max-w-5xl px-4 py-8 sm:py-10">
          <div className="mb-7 rounded-2xl bg-gradient-to-r from-sand to-brand-soft px-6 py-6 text-graphite shadow-lg sm:flex sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-strong">
                <StoreName /> · Compra segura
              </p>
              <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">
                Finalizar sua compra
              </h1>
              <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
                Falta pouco! Confirme seus dados, escolha como receber e revise o valor antes de
                pagar.
              </p>
            </div>
            <div className="mt-4 flex items-center gap-2 text-xs font-semibold text-graphite/80 sm:mt-0">
              <span className="grid size-7 place-items-center rounded-full bg-brand text-brand-foreground">
                1
              </span>
              Seus dados <span className="h-px w-6 bg-border" />
              <span className="grid size-7 place-items-center rounded-full border border-border">
                2
              </span>{" "}
              Pagamento
            </div>
          </div>
          {profile.isPending ? (
            <p className="mt-8 text-sm text-muted-foreground">Carregando seus dados…</p>
          ) : items.length === 0 ? (
            <div className="mt-8">
              <EmptyState title="Nenhum item para finalizar" />
            </div>
          ) : (
            <>
              {!profile.data?.authenticated && (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 text-sm">
                  <span className="text-muted-foreground">
                    Pode comprar sem cadastro. Quer agilizar as próximas compras?
                  </span>
                  <span className="flex gap-3 font-semibold">
                    <Link to="/entrar" className="text-brand underline underline-offset-4">
                      Entrar
                    </Link>
                    <Link to="/cadastro" className="text-brand underline underline-offset-4">
                      Criar conta
                    </Link>
                  </span>
                </div>
              )}
              <form
                className="space-y-5 pb-24 sm:pb-0"
                onSubmit={(e) => {
                  e.preventDefault();
                  m.mutate();
                }}
              >
                {profile.isError && (
                  <p role="status" className="text-sm text-muted-foreground">
                    Não foi possível carregar seus dados salvos. Você pode preencher os campos
                    manualmente.
                  </p>
                )}
                <section
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
                  aria-label="Itens do pedido"
                >
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h2 className="font-display text-lg font-semibold">Itens do pedido</h2>
                    <Link
                      to="/carrinho"
                      className="text-xs font-semibold text-brand underline-offset-4 hover:underline"
                    >
                      Editar carrinho
                    </Link>
                  </div>
                  <ul className="divide-y">
                    {items.map((item) => {
                      const line = pricing.lineFor(item);
                      return (
                        <li key={cartKey(item)} className="flex items-center gap-3 py-3">
                          <div className="size-14 shrink-0 overflow-hidden rounded-lg border bg-white">
                            <ProductImage
                              src={pricing.imageFor(item)}
                              alt=""
                              className="size-full object-contain"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="line-clamp-2 text-sm font-semibold leading-5">
                              {item.name}
                            </p>
                            {item.color && (
                              <p className="text-xs text-muted-foreground">Cor: {item.color}</p>
                            )}
                            <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                              {item.qty} × {line ? formatPrice(line.unitPrice, line.currency) : "—"}
                            </p>
                          </div>
                          <strong className="shrink-0 text-sm tabular-nums">
                            {line
                              ? formatPrice(line.lineTotal, line.currency)
                              : pricing.isPending
                                ? "…"
                                : "—"}
                          </strong>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="flex items-center justify-between gap-3 border-t pt-3 text-sm">
                    <span className="text-muted-foreground">Subtotal dos produtos</span>
                    <strong className="text-base tabular-nums">
                      {pricing.subtotal != null
                        ? formatPrice(pricing.subtotal, pricing.currency)
                        : pricing.isPending
                          ? "Calculando…"
                          : "Confirmado após o frete"}
                    </strong>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    O frete é somado depois que você escolher a entrega.
                  </p>
                </section>
                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md sm:p-6">
                  <div className="mb-4">
                    <h2 className="font-display text-lg font-semibold">Identificação e contato</h2>
                    <p className="text-sm text-muted-foreground">
                      Esses dados serão usados no pedido e na emissão da nota fiscal.
                    </p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {(
                      [
                        ["name", "Nome completo", true],
                        ["document", "CPF ou CNPJ", true],
                        ["email", "E-mail", true],
                        ["phone", "Telefone/WhatsApp", true],
                      ] as const
                    ).map(([key, label, required]) => (
                      <div key={key}>
                        <Label htmlFor={key}>{label}</Label>
                        <Input
                          id={key}
                          type={key === "email" ? "email" : "text"}
                          autoComplete={key === "name" ? "name" : key === "email" ? "email" : "off"}
                          required={required}
                          value={delivery[key]}
                          onChange={(e) => setDelivery((p) => ({ ...p, [key]: e.target.value }))}
                          className="mt-1"
                        />
                      </div>
                    ))}
                  </div>
                </section>
                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md sm:p-6">
                  <div className="mb-4">
                    <h2 className="font-display text-lg font-semibold">Endereço de entrega</h2>
                    <p className="text-sm text-muted-foreground">
                      Informe onde deseja receber sua compra.
                    </p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {(
                      [
                        ["cep", "CEP", true],
                        ["street", "Rua / Avenida", true],
                        ["number", "Número", true],
                        ["complement", "Complemento", false],
                        ["district", "Bairro", true],
                        ["city", "Cidade", true],
                        ["state", "Estado (UF)", true],
                      ] as const
                    ).map(([key, label, required]) => (
                      <div key={key}>
                        <Label htmlFor={key}>
                          {label}
                          {!required ? " (opcional)" : ""}
                        </Label>
                        <Input
                          id={key}
                          required={required && selectedShipping?.provider !== "pickup"}
                          maxLength={key === "state" ? 2 : undefined}
                          autoComplete={
                            key === "cep"
                              ? "postal-code"
                              : key === "street"
                                ? "street-address"
                                : undefined
                          }
                          value={delivery[key]}
                          onChange={(e) => {
                            setDelivery((p) => ({ ...p, [key]: e.target.value }));
                            if (key === "cep") {
                              setShippingOptions([]);
                              setProductsSubtotal(null);
                              setSelectedShipping(null);
                              setShippingProviders({});
                            }
                          }}
                          className="mt-1"
                        />
                        {key === "cep" && cepStatus !== "idle" && (
                          <p className="mt-1 text-xs text-muted-foreground" aria-live="polite">
                            {cepStatus === "loading"
                              ? "Buscando endereço…"
                              : cepStatus === "notfound"
                                ? "CEP não encontrado. Confira os números ou preencha o endereço."
                                : "Não deu para buscar o endereço agora. Preencha manualmente."}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
                <section className="rounded-2xl border border-orange-200 bg-gradient-to-br from-white to-orange-50/50 p-5 shadow-sm sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-lg font-semibold">Frete e entrega</h2>
                      <p className="text-sm text-muted-foreground">
                        Informe o CEP para ver entregas; sem CEP aparece só a retirada.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="default"
                      className="min-w-52 bg-brand text-white shadow-md shadow-orange-200 transition hover:bg-brand-strong"
                      disabled={
                        shippingMutation.isPending ||
                        ![0, 8].includes(delivery.cep.replace(/[^0-9]/g, "").length)
                      }
                      onClick={() => shippingMutation.mutate()}
                    >
                      {shippingMutation.isPending
                        ? "Consultando opções…"
                        : "Consultar opções de frete"}
                    </Button>
                  </div>
                  {shippingMutation.isError && (
                    <p role="alert" className="mt-3 text-sm text-destructive">
                      {shippingMutation.error.message}
                    </p>
                  )}
                  <div className="mt-4 grid gap-3">
                    {shippingOptions.map((option) => {
                      const selected = selectedShipping?.quote_token === option.quote_token;
                      const isPickup = option.provider === "pickup";
                      return (
                        <label
                          key={option.id}
                          className={
                            "flex cursor-pointer items-center gap-3 rounded-xl border p-4 transition-colors " +
                            (selected
                              ? "border-brand bg-orange-50 ring-2 ring-brand/25 shadow-sm"
                              : "border-slate-200 bg-white hover:border-orange-300 hover:bg-orange-50/40")
                          }
                        >
                          <input
                            type="radio"
                            name="shipping"
                            className="size-4 accent-primary"
                            checked={selected}
                            onChange={() => {
                              setSelectedShipping({
                                provider: option.provider,
                                service: option.service,
                                quote_token: option.quote_token,
                              });
                              trackAddShippingInfo(
                                analyticsItems(),
                                option.provider === "pickup"
                                  ? "Retirada no local"
                                  : option.provider + " " + option.service,
                                pricing.currency,
                              );
                            }}
                          />
                          <span
                            className={
                              "grid size-11 shrink-0 place-items-center rounded-xl " +
                              (selected ? "bg-brand text-white" : "bg-orange-100 text-brand-strong")
                            }
                          >
                            {isPickup ? "⌂" : "↗"}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block font-semibold">
                              {option.provider === "pickup"
                                ? option.service || "Retirada no local"
                                : option.kind === "local_delivery"
                                  ? option.service
                                  : `${option.provider} ${option.service.replace(/^\./, "")}`}
                            </span>
                            <span className="mt-0.5 block text-xs text-muted-foreground">
                              {option.description}
                            </span>
                            {option.estimated_date ? (
                              <span className="mt-1 block text-xs text-muted-foreground">
                                {option.kind === "pickup"
                                  ? "Pronto para retirar em "
                                  : "Previsão: "}
                                {new Date(`${option.estimated_date}T12:00:00`).toLocaleDateString(
                                  "pt-BR",
                                  { weekday: "short", day: "2-digit", month: "2-digit" },
                                )}
                              </span>
                            ) : null}
                          </span>
                          <span className="shrink-0 text-right font-semibold tabular-nums">
                            {option.price === 0
                              ? "Grátis"
                              : option.price.toLocaleString("pt-BR", {
                                  style: "currency",
                                  currency: "BRL",
                                })}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  {summarySubtotal !== null &&
                    (() => {
                      const chosen = selectedShipping
                        ? shippingOptions.find(
                            (option) => option.quote_token === selectedShipping.quote_token,
                          )
                        : null;
                      const total = chosen
                        ? Number((summarySubtotal - loyaltyDiscount + chosen.price).toFixed(2))
                        : null;
                      const money = (value: number) =>
                        value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
                      return (
                        <div
                          aria-live="polite"
                          className="mt-5 overflow-hidden rounded-2xl border border-orange-200 bg-white shadow-md"
                        >
                          <div className="border-b border-orange-100 bg-gradient-to-r from-orange-50 to-white px-5 py-4 sm:px-6">
                            <h3 className="font-semibold">Resumo do pedido</h3>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              Confira os valores antes de seguir para o pagamento.
                            </p>
                          </div>
                          <div className="space-y-3 px-4 py-4 sm:px-5">
                            <div className="flex items-center justify-between gap-4 text-sm">
                              <span className="text-muted-foreground">
                                Produtos ({items.reduce((n, i) => n + i.qty, 0)} item(ns))
                              </span>
                              <span className="font-medium tabular-nums">
                                {money(summarySubtotal)}
                              </span>
                            </div>
                            {loyaltyDiscount > 0 && (
                              <div className="flex items-center justify-between gap-4 text-sm">
                                <span className="text-muted-foreground">
                                  <LoyaltyName /> ({loyaltyPoints.toLocaleString("pt-BR")} pts)
                                </span>
                                <span className="font-medium tabular-nums text-emerald-700">
                                  −{money(loyaltyDiscount)}
                                </span>
                              </div>
                            )}
                            <div className="flex items-center justify-between gap-4 text-sm">
                              <span className="text-muted-foreground">
                                Entrega
                                {chosen
                                  ? " · " +
                                    (chosen.provider === "pickup"
                                      ? "Retirada no local"
                                      : chosen.service)
                                  : ""}
                              </span>
                              <span className="font-medium tabular-nums">
                                {chosen
                                  ? chosen.price === 0
                                    ? "Grátis"
                                    : money(chosen.price)
                                  : "Selecione uma modalidade"}
                              </span>
                            </div>
                            <div className="border-t border-border pt-3">
                              <div className="flex items-center justify-between gap-4">
                                <span className="font-semibold">
                                  {chosen ? "Total estimado" : "Total parcial"}
                                </span>
                                <span className="text-2xl font-extrabold tabular-nums text-brand-strong">
                                  {total === null
                                    ? money(summarySubtotal - loyaltyDiscount)
                                    : money(total)}
                                </span>
                              </div>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {chosen
                                  ? "Frete incluído no total estimado. O valor será confirmado ao criar o pedido."
                                  : "O valor da entrega será somado assim que você selecionar uma modalidade."}
                              </p>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  {selectedShipping?.provider === "pickup" && (
                    <div className="mt-4 rounded-xl border border-amber-300/70 bg-amber-50/60 p-4 dark:bg-amber-950/20">
                      <h3 className="font-semibold">Autorização de retirada</h3>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Informe quem vai retirar o pedido.
                      </p>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                          <Label htmlFor="pickup-name">Nome completo do responsável</Label>
                          <Input
                            id="pickup-name"
                            autoComplete="name"
                            value={pickupAuthorization.name}
                            onChange={(e) =>
                              setPickupAuthorization((p) => ({ ...p, name: e.target.value }))
                            }
                            className="mt-1"
                            required
                          />
                        </div>
                        {shippingOptions.find(
                          (o) => o.quote_token === selectedShipping?.quote_token,
                        )?.requires_cpf && (
                          <div>
                            <Label htmlFor="pickup-cpf">CPF do responsável</Label>
                            <Input
                              id="pickup-cpf"
                              inputMode="numeric"
                              maxLength={14}
                              placeholder="000.000.000-00"
                              value={pickupAuthorization.cpf}
                              onChange={(e) =>
                                setPickupAuthorization((p) => ({
                                  ...p,
                                  cpf: e.target.value.replace(/\D/g, "").slice(0, 11),
                                }))
                              }
                              className="mt-1"
                              required
                            />
                          </div>
                        )}
                        {shippingOptions.find(
                          (o) => o.quote_token === selectedShipping?.quote_token,
                        )?.requires_plate && (
                          <div>
                            <Label htmlFor="pickup-plate">Placa do veículo</Label>
                            <Input
                              id="pickup-plate"
                              maxLength={7}
                              placeholder="ABC1D23"
                              value={pickupAuthorization.plate}
                              onChange={(e) =>
                                setPickupAuthorization((p) => ({
                                  ...p,
                                  plate: e.target.value
                                    .toUpperCase()
                                    .replace(/[^A-Z0-9]/g, "")
                                    .slice(0, 7),
                                }))
                              }
                              className="mt-1"
                              required
                            />
                          </div>
                        )}
                      </div>
                      <p className="mt-3 text-xs text-muted-foreground">
                        Esses dados serão enviados à equipe do local de retirada para autorização de
                        acesso e conferência da retirada.
                      </p>
                    </div>
                  )}
                  {shippingMutation.isSuccess && shippingNotices.length > 0 && (
                    <div className="mt-4 space-y-1 rounded-lg bg-muted/50 p-3 text-sm">
                      {shippingNotices.map((notice) => (
                        <p key={notice} className="text-muted-foreground">
                          {notice}
                        </p>
                      ))}
                    </div>
                  )}
                  {!shippingOptions.length && !shippingMutation.isPending && (
                    <p className="mt-3 text-sm text-muted-foreground">
                      Informe o CEP e consulte as opções de entrega disponíveis.
                    </p>
                  )}
                </section>
                {loyalty.data?.signedIn && loyalty.data.eligible && (
                  <section className="rounded-2xl border border-orange-200 bg-white p-5 shadow-sm sm:p-6">
                    <div className="flex items-start gap-3">
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-orange-50 text-brand">
                        <Coins className="size-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h2 className="font-display font-semibold">
                          <LoyaltyName />
                        </h2>
                        <p className="mt-1 text-sm text-muted-foreground">
                          Você tem{" "}
                          <strong className="text-foreground">
                            {(loyalty.data.balance?.available ?? 0).toLocaleString("pt-BR")} pts
                          </strong>{" "}
                          disponíveis
                          {(loyalty.data.balance?.pending ?? 0) > 0
                            ? ` e ${(loyalty.data.balance?.pending ?? 0).toLocaleString("pt-BR")} pts em liberação`
                            : ""}
                          .
                        </p>
                        {loyaltyQuote ? (
                          <label className="mt-3 flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm hover:bg-secondary/40">
                            <input
                              type="checkbox"
                              checked={usePoints}
                              onChange={(e) => setUsePoints(e.target.checked)}
                              className="size-4 accent-orange-600"
                            />
                            <span>
                              Usar{" "}
                              <strong>{loyaltyQuote.maxPoints.toLocaleString("pt-BR")} pts</strong>{" "}
                              e pagar{" "}
                              <strong className="text-emerald-700">
                                {loyaltyQuote.maxDiscount.toLocaleString("pt-BR", {
                                  style: "currency",
                                  currency: "BRL",
                                })}{" "}
                                a menos
                              </strong>{" "}
                              neste pedido
                            </span>
                          </label>
                        ) : (
                          <p className="mt-2 text-xs text-muted-foreground">
                            A partir de{" "}
                            {(loyalty.data.settings?.min_redeem_points ?? 100).toLocaleString(
                              "pt-BR",
                            )}{" "}
                            pts disponíveis você pode usar como desconto, até{" "}
                            {loyalty.data.settings?.max_redeem_pct ?? 20}% do valor dos produtos.
                          </p>
                        )}
                        {(summarySubtotal ?? pricing.subtotal) != null && loyaltyRate > 0 && (
                          <p className="mt-2 text-xs text-muted-foreground">
                            Esta compra rende cerca de{" "}
                            <strong className="text-foreground">
                              {pointsForAmount(
                                Number(summarySubtotal ?? pricing.subtotal) - loyaltyDiscount,
                                loyaltyRate,
                              ).toLocaleString("pt-BR")}{" "}
                              pts
                            </strong>
                            , liberados {loyalty.data.settings?.grace_days} dias após a confirmação
                            do pagamento.
                          </p>
                        )}
                      </div>
                    </div>
                  </section>
                )}
                <section className="rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-white p-5 shadow-sm sm:p-6">
                  <h2 className="font-display font-semibold">Pagamento protegido</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Você concluirá o pagamento no ambiente seguro do meio de pagamento da loja. Os
                    dados do pedido ficam registrados na loja.
                  </p>
                </section>
                <div className="sticky bottom-0 z-20 -mx-4 flex flex-col gap-3 border-t border-slate-200 bg-white/95 px-4 py-4 shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur sm:static sm:mx-0 sm:flex-row sm:items-center sm:justify-between sm:rounded-2xl sm:border sm:px-5">
                  <div className="text-sm">
                    <p className="text-muted-foreground">
                      {items.reduce((n, i) => n + i.qty, 0)} item(ns)
                      {!selectedShipping && pricing.subtotal != null
                        ? " · " + formatPrice(pricing.subtotal, pricing.currency) + " + frete"
                        : ""}
                    </p>
                    {selectedShipping &&
                      summarySubtotal !== null &&
                      (() => {
                        const chosen = shippingOptions.find(
                          (option) => option.quote_token === selectedShipping.quote_token,
                        );
                        return chosen ? (
                          <p className="mt-1 font-semibold">
                            Total com entrega:{" "}
                            {(summarySubtotal - loyaltyDiscount + chosen.price).toLocaleString(
                              "pt-BR",
                              { style: "currency", currency: "BRL" },
                            )}
                          </p>
                        ) : null;
                      })()}
                  </div>
                  <Button
                    type="submit"
                    size="lg"
                    disabled={m.isPending || !selectedShipping}
                    className="min-h-12 min-w-64 bg-brand text-white shadow-lg shadow-orange-200 hover:bg-brand-strong"
                  >
                    {m.isPending ? "Preparando seu pagamento…" : "Continuar para pagamento"}
                  </Button>
                </div>
                {m.isError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-destructive/30 bg-destructive/5 p-4"
                  >
                    <p className="font-semibold text-foreground">
                      Não foi possível continuar agora
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">{m.error.message}</p>
                    {!profile.data?.authenticated && (
                      <div className="mt-3 flex flex-wrap gap-3 text-sm font-semibold">
                        <Link to="/entrar" className="text-brand underline underline-offset-4">
                          Entrar na minha conta
                        </Link>
                        <Link to="/cadastro" className="text-brand underline underline-offset-4">
                          Criar conta gratuitamente
                        </Link>
                      </div>
                    )}
                    <p className="mt-2 text-xs text-muted-foreground">
                      Seus dados preenchidos permanecem nesta tela. Você não precisa recomeçar o
                      pedido.
                    </p>
                  </div>
                )}
                <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 p-3 pb-[calc(.75rem+env(safe-area-inset-bottom))] shadow-[0_-10px_30px_-18px_rgba(0,0,0,.35)] backdrop-blur-md sm:hidden">
                  <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] text-muted-foreground">
                        {selectedShipping ? "Total com entrega" : "Escolha a entrega"}
                      </p>
                      <p className="text-sm font-bold tabular-nums">
                        {(() => {
                          const base = summarySubtotal ?? pricing.subtotal;
                          if (base == null) return "—";
                          const chosen = selectedShipping
                            ? shippingOptions.find(
                                (o) => o.quote_token === selectedShipping.quote_token,
                              )
                            : null;
                          const value = chosen
                            ? base - loyaltyDiscount + chosen.price
                            : base - loyaltyDiscount;
                          return value.toLocaleString("pt-BR", {
                            style: "currency",
                            currency: "BRL",
                          });
                        })()}
                      </p>
                    </div>
                    <Button
                      type="submit"
                      disabled={m.isPending || !selectedShipping}
                      className="h-11 shrink-0 rounded-xl bg-brand px-5 font-semibold text-white hover:bg-brand-strong"
                    >
                      {m.isPending ? "Preparando…" : "Ir para pagamento"}
                    </Button>
                  </div>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </SiteShell>
  );
}
