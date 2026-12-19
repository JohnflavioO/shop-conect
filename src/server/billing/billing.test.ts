import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  semiannualCents,
  buildPlanPayload,
  buildRenewalLink,
  buildSetupLink,
  renewalCents,
  renewalOrderCode,
  renewalOrderId,
  verifyRenewalOrder,
  buildSubscriptionLink,
  extractSubscriptionId,
  nextStatus,
  processEvent,
  readSubscription,
  setupOrderCode,
  setupOrderId,
  verifySetupOrder,
} from "./billing";
import { validateSecretKey } from "./pagarme";

const STORE = "12121212-1212-4121-8121-121212121212";
const paidOrder = {
  status: "paid",
  code: setupOrderCode(STORE),
  amount: 14900,
  customer: { code: STORE },
  items: [{ amount: 14900, quantity: 1 }],
};

describe("cobrança Shopconect", () => {
  it("confere a implantação pela loja e pelo valor", () => {
    expect(verifySetupOrder(paidOrder, { storeId: STORE, cents: 14900 })).toBe(true);
    expect(
      verifySetupOrder({ ...paidOrder, status: "pending" }, { storeId: STORE, cents: 14900 }),
    ).toBe(false);
    expect(
      verifySetupOrder(
        { ...paidOrder, amount: 100, items: [{ amount: 100, quantity: 1 }] },
        { storeId: STORE, cents: 14900 },
      ),
    ).toBe(false);
    // O formulário da Stone pode recriar o cliente: vale o código do pedido.
    expect(
      verifySetupOrder(
        { ...paidOrder, customer: { code: "outra" } },
        { storeId: STORE, cents: 14900 },
      ),
    ).toBe(true);
    expect(
      verifySetupOrder(
        { ...paidOrder, code: "SC-SETUP-outra-loja" },
        { storeId: STORE, cents: 14900 },
      ),
    ).toBe(false);
  });

  it("reconhece só os pedidos de implantação da Shopconect", () => {
    expect(setupOrderId("order.paid", { id: "or_abc123", code: setupOrderCode(STORE) })).toBe(
      "or_abc123",
    );
    expect(setupOrderId("order.paid", { id: "or_abc123", code: "TENDI-SETUP-x" })).toBeNull();
    expect(
      setupOrderId("order.created", { id: "or_abc123", code: setupOrderCode(STORE) }),
    ).toBeNull();
  });

  it("acha a assinatura em avisos de assinatura, fatura e cobrança", () => {
    expect(extractSubscriptionId("subscription.created", { id: "sub_1" })).toBe("sub_1");
    expect(extractSubscriptionId("invoice.paid", { subscription_id: "sub_2" })).toBe("sub_2");
    expect(
      extractSubscriptionId("charge.paid", { invoice: { subscription: { id: "sub_3" } } }),
    ).toBe("sub_3");
    expect(extractSubscriptionId("charge.paid", { id: "ch_1" })).toBeNull();
  });

  it("situação da loja segue a assinatura", () => {
    expect(nextStatus("active", "invoice.paid", "trialing")).toBe("active");
    expect(nextStatus("active", "invoice.payment_failed", "active")).toBe("past_due");
    expect(nextStatus("canceled", "subscription.updated", "active")).toBe("canceled");
    expect(nextStatus("future", "subscription.created", "trialing")).toBe("trialing");
    expect(nextStatus("active", "subscription.updated", "past_due")).toBe("past_due");
  });

  it("lê a loja, o plano e o cartão da assinatura", () => {
    expect(
      readSubscription({
        id: "sub_1",
        status: "active",
        customer: { id: "cus_1", code: STORE },
        plan: { id: "plan_1" },
        card: { brand: "visa", last_four_digits: "4242" },
        current_cycle: { end_at: "2027-01-10T00:00:00Z" },
      }),
    ).toMatchObject({
      storeId: STORE,
      planId: "plan_1",
      cardLastDigits: "4242",
      currentPeriodEnd: "2027-01-10T00:00:00Z",
    });
  });

  it("links: teste grátis adia a primeira cobrança; implantação no valor do plano", () => {
    const common = {
      storeId: STORE,
      storeName: "Loja",
      customer: { name: "Ana", email: "a@x.test" },
      successUrl: "https://x/admin",
      logoUrl: "https://x/logo.png",
    };
    const sub = buildSubscriptionLink({
      ...common,
      planName: "Essencial",
      pagarmePlanId: "plan_1",
      startInDays: 10,
      now: new Date("2026-12-11T15:00:00Z"),
    });
    expect(sub.cart_settings.recurrences).toEqual([{ plan_id: "plan_1", start_at: "2026-12-21" }]);
    expect(sub).not.toHaveProperty("expires_in");
    expect(sub.customer_settings.customer.code).toBe(STORE);
    const setup = buildSetupLink({ ...common, cents: 14900 });
    expect(setup.order_code).toBe(setupOrderCode(STORE));
    expect(setup.cart_settings.items[0]).toMatchObject({ amount: 14900, default_quantity: 1 });
    expect(setup.order_code.length).toBeLessThanOrEqual(52);
    expect(setup.payment_settings.credit_card_settings.installments).toEqual([
      { number: 1, total: 14900 },
      { number: 2, total: 14900 },
    ]);
  });

  it("aviso do Tendidesk (mesma conta Stone) é ignorado sem tocar no banco", async () => {
    const db = new Proxy(
      {},
      {
        get: () => {
          throw new Error("não devia usar o banco");
        },
      },
    ) as SupabaseClient;
    const api = () => Promise.reject(new Error("não devia chamar a Stone"));
    expect(
      await processEvent(db, api, {
        id: "hook_1",
        type: "order.paid",
        data: { id: "or_1", code: "TENDI-SETUP-x" },
      }),
    ).toEqual({ status: 200, body: { ok: true, ignored: true } });
    expect((await processEvent(db, api, { type: "x" })).status).toBe(400);
  });

  it("valida o formato da chave secreta", () => {
    expect(validateSecretKey("pk_test_123456789012345")).toMatch(/pública/);
    expect(validateSecretKey("sk_test_123456789012345")).toBeNull();
  });
});

describe("cliente da Stone", () => {
  it("chave de teste recusada no endereço principal tenta o ambiente de testes", async () => {
    const { createPagarmeClient } = await import("./pagarme");
    const calls: string[] = [];
    const fake = (async (url: string) => {
      calls.push(url);
      return url.includes("sdx-api")
        ? new Response(JSON.stringify({ id: "pl_1", url: "https://link" }), { status: 200 })
        : new Response(JSON.stringify({ message: "Unauthorized" }), { status: 401 });
    }) as unknown as typeof fetch;
    const out = await createPagarmeClient("sk_test_1234567890abcdef", fake)<{ id: string }>(
      "/paymentlinks",
      { method: "POST", body: {} },
    );
    expect(out.id).toBe("pl_1");
    expect(calls).toEqual([
      "https://api.pagar.me/core/v5/paymentlinks",
      "https://sdx-api.pagar.me/core/v5/paymentlinks",
    ]);
  });

  it("chave de produção não tenta o ambiente de testes", async () => {
    const { createPagarmeClient, PagarmeError } = await import("./pagarme");
    const calls: string[] = [];
    const fake = (async (url: string) => {
      calls.push(url);
      return new Response("{}", { status: 401 });
    }) as unknown as typeof fetch;
    await expect(
      createPagarmeClient("sk_live1234567890abcdef", fake)("/paymentlinks"),
    ).rejects.toBeInstanceOf(PagarmeError);
    expect(calls).toHaveLength(1);
  });
});

describe("conferência direta na Stone", () => {
  it("acha a implantação paga pelo código do pedido e marca como paga", async () => {
    const { syncStore } = await import("./billing");
    const updates: unknown[] = [];
    const row = {
      setup_fee_status: "pending",
      setup_fee_amount: 149,
      pagarme_subscription_id: "sub_x",
    };
    const chain = (result: unknown) => {
      const q: Record<string, unknown> = {};
      q["eq"] = () => q;
      q["gte"] = () => q;
      q["maybeSingle"] = async () => ({ data: result, error: null });
      q["then"] = (ok: (v: unknown) => unknown) => ok({ error: null });
      return q;
    };
    const db = {
      from: () => ({
        select: () => chain(row),
        update: (v: unknown) => {
          updates.push(v);
          return chain(null);
        },
      }),
    } as unknown as SupabaseClient;
    const paths: string[] = [];
    const api = (async (path: string) => {
      paths.push(path);
      return { data: [{ ...paidOrder, id: "or_123" }] };
    }) as never;
    expect(await syncStore(db, [api], STORE)).toEqual({
      setup: "paid",
      subscription: null,
      renewal: null,
    });
    expect(paths[0]).toBe(`/orders?code=${encodeURIComponent(setupOrderCode(STORE))}&size=10`);
    expect(updates[0]).toMatchObject({ setup_fee_status: "paid", setup_order_id: "or_123" });
  });
});

describe("documento do lojista no pagamento", () => {
  it("CPF vai como pessoa física e CNPJ como empresa", async () => {
    const { buildSetupLink } = await import("./billing");
    const base = {
      storeId: STORE,
      storeName: "Loja",
      cents: 14900,
      successUrl: "https://x",
      logoUrl: "https://x/l.png",
    };
    const cpf = buildSetupLink({
      ...base,
      customer: { name: "Ana", email: null, document: "52998224725" },
    });
    expect(cpf.customer_settings.customer).toMatchObject({
      document: "52998224725",
      document_type: "CPF",
      type: "individual",
    });
    const cnpj = buildSetupLink({
      ...base,
      customer: { name: "Ana", email: null, document: "11222333000181" },
    });
    expect(cnpj.customer_settings.customer).toMatchObject({
      document_type: "CNPJ",
      type: "company",
    });
    const none = buildSetupLink({ ...base, customer: { name: "Ana", email: null } });
    expect(none.customer_settings.customer).not.toHaveProperty("document");
  });
});

describe("assinatura semestral", () => {
  it("cobra 6 mensalidades com o desconto do plano, em centavos", () => {
    expect(semiannualCents(139, 25)).toBe(62550);
    expect(semiannualCents(59.9, 0)).toBe(35940);
  });

  it("plano semestral na Stone repete a cada 6 meses e tem nome próprio", () => {
    const body = buildPlanPayload(
      { id: "p1", name: "Venda+", description: "" },
      62550,
      "semiannual",
    );
    expect(body.interval).toBe("month");
    expect(body.interval_count).toBe(6);
    expect(body.name).toBe("Shopconect Venda+ Semestral");
    expect(body.items[0]!.pricing_scheme.price).toBe(62550);
    expect(body.metadata).toEqual({ shopconect_plan_id: "p1", shopconect_cycle: "semiannual" });
    expect(
      buildPlanPayload({ id: "p1", name: "Venda+", description: "" }, 13900).interval_count,
    ).toBe(1);
  });
});

describe("renovação por Pix ou boleto", () => {
  const RID = "34343434-3434-4343-8343-343434343434";
  it("1 mês cheio; 6 meses com o desconto do semestral", () => {
    expect(renewalCents(59.9, 1, 0)).toBe(5990);
    expect(renewalCents(59.9, 6, 0)).toBe(35940);
    expect(renewalCents(139, 6, 25)).toBe(62550);
  });
  it("link só aceita Pix e boleto, com o código da renovação", () => {
    const link = buildRenewalLink({
      renewalId: RID,
      storeId: STORE,
      storeName: "Loja",
      planName: "Venda+",
      months: 6,
      cents: 62550,
      customer: { name: "Ana", email: null },
      successUrl: "https://x/admin",
      logoUrl: "https://x/logo.png",
    });
    expect(link.payment_settings.accepted_payment_methods).toEqual(["pix", "boleto"]);
    expect(link.order_code).toBe(renewalOrderCode(RID));
    expect(link.order_code.length).toBeLessThanOrEqual(52);
    expect(link.cart_settings.items[0]!.amount).toBe(62550);
  });
  it("confere o pedido pago pelo código e pelo valor", () => {
    const order = { status: "paid", code: renewalOrderCode(RID), amount: 62550 };
    expect(verifyRenewalOrder(order, { renewalId: RID, cents: 62550 })).toBe(true);
    expect(verifyRenewalOrder({ ...order, amount: 100 }, { renewalId: RID, cents: 62550 })).toBe(
      false,
    );
    expect(
      verifyRenewalOrder({ ...order, status: "pending" }, { renewalId: RID, cents: 62550 }),
    ).toBe(false);
    expect(renewalOrderId("order.paid", { id: "or_abc", code: renewalOrderCode(RID) })).toBe(
      "or_abc",
    );
    expect(renewalOrderId("order.paid", { id: "or_abc", code: setupOrderCode(STORE) })).toBeNull();
  });
});
