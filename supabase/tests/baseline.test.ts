// @vitest-environment node
// Aplica a migration base num Postgres em memória (PGlite) e testa os fluxos principais da loja.
// Não toca em banco real. Os "stubs" imitam o mínimo do Supabase (roles, auth, storage).
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATIONS = path.resolve(__dirname, "../migrations");

const SUPABASE_STUB = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; create schema storage;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text,
    raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now(),
    last_sign_in_at timestamptz, email_confirmed_at timestamptz, banned_until timestamptz);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table storage.buckets (id text primary key, name text not null, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[], owner uuid,
    created_at timestamptz default now(), updated_at timestamptz default now());
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
    name text, owner uuid, metadata jsonb, created_at timestamptz default now(), updated_at timestamptz default now());
  alter table storage.objects enable row level security;
  grant usage on schema auth, storage, public to anon, authenticated, service_role;
  -- Sem privilégios automáticos no schema public, como nos projetos Supabase novos:
  -- cada tabela precisa de GRANT explícito na migration.
`;

const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CUSTOMER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const OTHER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

let db: PGlite;

/** Executa como um usuário logado (role authenticated + auth.uid()) ou como visitante (anon). */
async function as<T>(who: string | "anon", sql: string, params: unknown[] = []) {
  await db.exec(
    who === "anon"
      ? "set role anon; select set_config('request.jwt.claim.sub', '', false);"
      : `set role authenticated; select set_config('request.jwt.claim.sub', '${who}', false);`,
  );
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);");
  }
}

const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];

async function saveProduct(who: string, name: string, price: number) {
  const rows = await as<{ id: string }>(
    who,
    `select public.admin_save_product(null, $1, 'Bewe', null, 'Óculos', null, 'published', $2, null, 0.2, 5, 15, 5) as id`,
    [name, price],
  );
  return rows[0]!.id;
}

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(SUPABASE_STUB);
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) await db.exec(readFileSync(path.join(MIGRATIONS, f), "utf8"));
  await db.exec(`
    insert into auth.users (id, email) values ('${ADMIN}', 'admin@bewe.test'), ('${CUSTOMER}', 'cliente@bewe.test'), ('${OTHER}', 'outro@bewe.test');
    insert into public.user_roles (user_id, role) values ('${ADMIN}', 'admin');
    -- A Bewê segue o plano como qualquer loja: nos testes ela fica num plano com tudo liberado.
    with p as (
      insert into public.plans (name, price_monthly, allow_templates, allow_loyalty, is_active)
      values ('Plano da Bewê (teste)', 0, true, true, false) returning id
    )
    insert into public.store_subscriptions (store_id, plan_id, status)
    select '00000000-0000-4000-8000-000000000001', id, 'courtesy' from p
    on conflict (store_id) do update set plan_id = excluded.plan_id;
  `);
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("migration base da Bewe", () => {
  it("não tem nenhum objeto de afiliado ou revenda", async () => {
    const leftovers = await db.query<{ name: string }>(`
      select table_name as name from information_schema.tables where table_schema = 'public'
        and table_name ~* '(affiliate|reseller|revend|afiliad|link_clicks)'
      union all
      select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and (p.proname ~* '(affiliate|reseller)' or p.prosrc ~* '(affiliate|reseller|revendedor)')
      union all
      select e.enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'app_role' and e.enumlabel <> 'admin'
    `);
    expect(leftovers.rows).toEqual([]);
  });

  it("cria os buckets de imagem e as configurações iniciais", async () => {
    const buckets = await db.query<{ id: string }>("select id from storage.buckets order by id");
    expect(buckets.rows.map((b) => b.id)).toEqual(["homepage-banners", "panel-campaigns", "partner-avatars", "partner-kit", "product-images"]);
    const company = await one<{ trade_name: string }>("select trade_name from public.platform_company_profile");
    expect(company?.trade_name).toBe("Bewe Acessórios");
    const loyalty = await one<{ enabled: boolean }>("select enabled from public.loyalty_settings");
    expect(loyalty?.enabled).toBe(true);
  });

  it("só admin cadastra produto, e o visitante vê o produto publicado com preço", async () => {
    await expect(saveProduct(CUSTOMER, "Tentativa", 10)).rejects.toThrow(/administrativo/);
    const id = await saveProduct(ADMIN, "Óculos Aurora", 129.9);
    await as(ADMIN, "select public.set_product_stock($1, 5, true)", [id]);
    const visible = await as<{ name: string; customer_price: string }>(
      "anon",
      `select p.name, pr.customer_price from public.products p join public.product_prices pr on pr.product_id = p.id where p.id = $1`,
      [id],
    );
    expect(visible).toEqual([{ name: "Óculos Aurora", customer_price: "129.90" }]);
  });

  it("cria pedido pelo preço ao cliente, paga, baixa estoque e gera pontos", async () => {
    const productId = await saveProduct(ADMIN, "Óculos Brisa", 100);
    await as(ADMIN, "select public.set_product_stock($1, 3, true)", [productId]);
    const items = JSON.stringify([{ product_id: productId, qty: 2 }]);
    const key = "11111111-1111-4111-8111-111111111111";

    const order = await one<{ id: string }>("select public.create_order($1, $2, $3::jsonb) as id", [CUSTOMER, key, items]);
    const again = await one<{ id: string }>("select public.create_order($1, $2, $3::jsonb) as id", [CUSTOMER, key, items]);
    expect(again?.id).toBe(order?.id);
    const created = await one<{ total: string; status: string }>("select total, status from public.orders where id = $1", [order?.id]);
    expect(created).toEqual({ total: "200.00", status: "pending_payment" });

    await expect(
      one("select public.create_order($1, gen_random_uuid(), $2::jsonb)", [CUSTOMER, JSON.stringify([{ product_id: productId, qty: 9 }])]),
    ).rejects.toThrow(/estoque insuficiente/);

    const paid = await one<{ s: string }>(
      "select public.apply_payment_status($1, 'infinitepay', 'charge-1', 'paid', 'event-1', 200) as s",
      [order?.id],
    );
    expect(paid?.s).toBe("paid");
    const stock = await one<{ stock_quantity: number }>("select stock_quantity from public.products where id = $1", [productId]);
    expect(stock?.stock_quantity).toBe(1);
    const earned = await one<{ points: number }>(
      "select points from public.loyalty_points_ledger where order_id = $1 and kind = 'earn'",
      [order?.id],
    );
    expect(earned?.points).toBe(200);

    // RLS: o cliente vê o próprio pedido; outro cliente e visitantes não veem nada.
    expect(await as(CUSTOMER, "select id from public.orders where id = $1", [order?.id])).toHaveLength(1);
    expect(await as(OTHER, "select id from public.orders where id = $1", [order?.id])).toHaveLength(0);
    await expect(as("anon", "select id from public.orders")).rejects.toThrow(/permission denied/);
  });

  it("promoção ativa baixa o preço na vitrine e no pedido; vencida ou desligada não", async () => {
    const productId = await saveProduct(ADMIN, "Óculos Promo", 200);
    const otherId = await saveProduct(ADMIN, "Óculos Sem Promo", 80);
    await as(ADMIN, "select public.set_product_stock($1, 5, true)", [productId]);
    const store = "00000000-0000-4000-8000-000000000001";
    const promo = await one<{ id: string }>(
      `insert into public.marketing_promotions (store_id, title, discount_type, discount_value, is_active, target_mode)
       values ($1, 'Semana do óculos', 'percentage', 25, true, 'products') returning id`,
      [store],
    );
    await db.query("insert into public.marketing_promotion_products (promotion_id, product_id) values ($1, $2)", [promo?.id, productId]);
    // Vencida e desligada não contam, mesmo com desconto maior.
    await db.query(
      `insert into public.marketing_promotions (store_id, title, discount_type, discount_value, is_active, target_mode, starts_at, ends_at)
       values ($1, 'Vencida', 'fixed', 150, true, 'all', now() - interval '2 days', now() - interval '1 day'),
              ($1, 'Desligada', 'percentage', 90, false, 'all', null, null)`,
      [store],
    );

    const prices = await as<{ product_id: string; promo_price: string }>(
      "anon",
      "select product_id, promo_price from public.storefront_promotion_prices($1)",
      [store],
    );
    expect(prices).toEqual([{ product_id: productId, promo_price: "150.00" }]);
    expect(prices.some((p) => p.product_id === otherId)).toBe(false);

    const order = await one<{ id: string }>("select public.create_order($1, gen_random_uuid(), $2::jsonb) as id", [
      CUSTOMER,
      JSON.stringify([{ product_id: productId, qty: 2 }]),
    ]);
    const created = await one<{ total: string }>("select total from public.orders where id = $1", [order?.id]);
    expect(created?.total).toBe("300.00");
    await db.query("update public.marketing_promotions set is_active = false where id = $1", [promo?.id]);
    expect(await as("anon", "select * from public.storefront_promotion_prices($1)", [store])).toEqual([]);
  });

  it("financeiro: o plano com allow_finance libera sem liberação na Central; cliente nunca", async () => {
    const store = "00000000-0000-4000-8000-000000000001";
    const can = async (who: string) =>
      (await as<{ ok: boolean }>(who, "select public.can_manage_finance($1) as ok", [store]))[0]!.ok;
    expect(await can(ADMIN)).toBe(false);
    const setPlan = (on: boolean) =>
      db.query(
        "update public.plans set allow_finance = $1 where id = (select plan_id from public.store_subscriptions where store_id = $2)",
        [on, store],
      );
    await setPlan(true);
    expect(await can(ADMIN)).toBe(true);
    expect(await can(CUSTOMER)).toBe(false);
    await setPlan(false);
    expect(await can(ADMIN)).toBe(false);
  });

  it("financeiro: clientes do site aparecem e viram cliente do balcão uma vez só", async () => {
    const store = "00000000-0000-4000-8000-000000000001";
    const site = "eeeeeeee-eeee-4eee-8eee-000000000001";
    const elsewhere = "eeeeeeee-eeee-4eee-8eee-000000000002";
    await db.query(
      `insert into auth.users (id, email, raw_user_meta_data) values
        ($1, 'maria@site.test', $3::jsonb), ($2, 'outra@loja.test', $4::jsonb)`,
      [
        site,
        elsewhere,
        JSON.stringify({
          registration_type: "cliente",
          signup_store_id: store,
          full_name: "Maria Lima",
          cpf: "987.654.321-00",
          phone: "(85) 99999-0000",
          shipping_street: "Rua A",
          shipping_number: "10",
          shipping_city: "Fortaleza",
          shipping_state: "CE",
          shipping_cep: "60000000",
        }),
        JSON.stringify({ registration_type: "cliente", signup_store_id: "11111111-1111-4111-8111-111111111111" }),
      ],
    );
    const list = () => as<{ user_id: string }>(ADMIN, "select * from public.admin_finance_site_customers()");
    await expect(list()).rejects.toThrow(/não está liberado/);
    await db.query("insert into public.store_feature_grants (store_id, feature, reason) values ($1, 'finance', 'teste')", [
      store,
    ]);
    const rows = await as<{ user_id: string; name: string; document: string; phone: string; address: string }>(
      ADMIN,
      "select * from public.admin_finance_site_customers() where user_id = any($1::uuid[])",
      [[site, elsewhere]],
    );
    expect(rows).toEqual([
      expect.objectContaining({
        user_id: site,
        name: "Maria Lima",
        document: "98765432100",
        phone: "85999990000",
        address: "Rua A 10, Fortaleza/CE, 60000000",
      }),
    ]);
    const link = () =>
      as<{ id: string }>(ADMIN, "select public.admin_finance_link_site_customer($1) as id", [site]);
    const first = (await link())[0]!.id;
    expect((await link())[0]!.id).toBe(first);
    await expect(
      as(ADMIN, "select public.admin_finance_link_site_customer($1)", [elsewhere]),
    ).rejects.toThrow(/não encontrado/);
    await expect(as(CUSTOMER, "select * from public.admin_finance_site_customers()")).rejects.toThrow(
      /não está liberado/,
    );
    await db.query("update public.store_feature_grants set revoked_at = now() where feature = $1", ["finance"]);
  });

  it("carrinhos abandonados: cliente salva o próprio carrinho; lojista vê depois de 1 hora; pagar limpa", async () => {
    const store = "00000000-0000-4000-8000-000000000001";
    // Cliente próprio: outros testes já criam pedidos para o CUSTOMER.
    const buyer = "eeeeeeee-eeee-4eee-8eee-000000000010";
    await db.query(
      "insert into auth.users (id, email, raw_user_meta_data) values ($1, 'carrinho@site.test', $2::jsonb)",
      [buyer, JSON.stringify({ registration_type: "cliente", full_name: "Bia Carrinho", phone: "85988887777" })],
    );
    const save = (who: string, items: unknown) =>
      as(who, "select public.save_my_cart($1, $2::jsonb)", [store, JSON.stringify(items)]);
    const list = () =>
      as<{ user_id: string; items: { slug: string; qty: number; color: string | null }[] }>(
        ADMIN,
        "select * from public.admin_abandoned_carts() where user_id = $1",
        [buyer],
      );

    await expect(save("anon", [{ slug: "a", qty: 1 }])).rejects.toThrow();
    await save(buyer, [{ slug: "oculos-sol", name: "Óculos", qty: 2, color: "Preto", image: "javascript:x", extra: 1 }]);
    const [saved] = await as<{ items: Record<string, unknown>[] }>(
      buyer,
      "select items from public.saved_carts where store_id = $1",
      [store],
    );
    expect(saved!.items).toEqual([{ slug: "oculos-sol", name: "Óculos", qty: 2, color: "Preto", image: null }]);
    // Outro usuário não lê o carrinho alheio.
    expect(await as(OTHER, "select * from public.saved_carts where user_id = $1", [buyer])).toEqual([]);

    // Recente: ainda não é abandonado.
    expect(await list()).toEqual([]);
    await db.query("update public.saved_carts set updated_at = now() - interval '2 hours' where user_id = $1", [buyer]);
    expect((await list())[0]).toEqual(expect.objectContaining({ user_id: buyer, name: "Bia Carrinho" }));
    // Salvar os mesmos itens não reinicia o tempo.
    await save(buyer, [{ slug: "oculos-sol", name: "Óculos", qty: 2, color: "Preto" }]);
    expect(await list()).toHaveLength(1);
    await expect(as(CUSTOMER, "select * from public.admin_abandoned_carts()")).rejects.toThrow(/Sem permissão/);

    // Foi ao pagamento depois: sai da lista; pagou: o carrinho é apagado.
    const order = await one<{ id: string }>(
      `insert into public.orders (store_id, user_id, idempotency_key, total) values ($1, $2, gen_random_uuid(), 10) returning id`,
      [store, buyer],
    );
    expect(await list()).toEqual([]);
    await db.query("update public.orders set status = 'paid' where id = $1", [order!.id]);
    expect(await one("select 1 from public.saved_carts where user_id = $1", [buyer])).toBeUndefined();

    // Vazio apaga.
    await save(buyer, [{ slug: "x", qty: 1 }]);
    await save(buyer, []);
    expect(await one("select 1 from public.saved_carts where user_id = $1", [buyer])).toBeUndefined();
  });

  it("e-mail de carrinho: só loja ligada, depois de 3 horas, uma vez por carrinho; descadastro respeitado", async () => {
    const store = "00000000-0000-4000-8000-000000000001";
    const buyer = "eeeeeeee-eeee-4eee-8eee-000000000011";
    await db.query(
      "insert into auth.users (id, email, raw_user_meta_data) values ($1, 'email@site.test', $2::jsonb)",
      [buyer, JSON.stringify({ registration_type: "cliente", full_name: "Caio Email" })],
    );
    const save = (items: unknown) =>
      as(buyer, "select public.save_my_cart($1, $2::jsonb)", [store, JSON.stringify(items)]);
    const age = (hours: number) =>
      db.query(`update public.saved_carts set updated_at = now() - ($2 || ' hours')::interval where user_id = $1`, [
        buyer,
        String(hours),
      ]);
    const batch = async () =>
      (await db.query<{ user_id: string; updated_at: string; name: string; store_slug: string }>(
        "select * from public.abandoned_cart_email_batch() where user_id = $1",
        [buyer],
      )).rows;

    await save([{ slug: "oculos", name: "Óculos", qty: 1 }]);
    await age(4);
    expect(await batch()).toEqual([]); // loja desligada

    // Só o lojista liga; cliente não.
    await expect(as(buyer, "select public.admin_set_abandoned_cart_email(true)")).rejects.toThrow(/Sem permissão/);
    // Fora do Venda+ e sem liberação: não liga.
    const available = async () =>
      (await as<{ ok: boolean }>(ADMIN, "select public.admin_cart_email_available() as ok"))[0]!.ok;
    expect(await available()).toBe(false);
    await expect(as(ADMIN, "select public.admin_set_abandoned_cart_email(true)")).rejects.toThrow(/Venda\+/);
    // Liberado na Central: liga.
    await db.query("insert into public.store_feature_grants (store_id, feature, reason) values ($1, 'cart_email', 'teste')", [
      store,
    ]);
    expect(await available()).toBe(true);
    await as(ADMIN, "select public.admin_set_abandoned_cart_email(true)");
    expect((await as<{ on: boolean }>(ADMIN, "select public.admin_abandoned_cart_email() as on"))[0]!.on).toBe(true);
    await expect(as(buyer, "select * from public.abandoned_cart_email_batch()")).rejects.toThrow(/permission denied/);

    await age(2);
    expect(await batch()).toEqual([]); // menos de 3 horas
    await age(4);
    const [row] = await batch();
    expect(row).toEqual(expect.objectContaining({ name: "Caio Email", store_slug: "bewe" }));

    // Marcado: não sai de novo. Mudou o carrinho: vale outro e-mail.
    await db.query("select public.mark_abandoned_cart_emailed($1, $2, $3)", [buyer, store, row!.updated_at]);
    expect(await batch()).toEqual([]);
    await save([{ slug: "oculos", name: "Óculos", qty: 2 }]);
    await age(4);
    expect(await batch()).toHaveLength(1);

    // Pediu para sair: não recebe mais.
    await db.query("select public.unsubscribe_marketing_email($1, $2)", [buyer, store]);
    expect(await batch()).toEqual([]);

    await db.query("update public.store_feature_grants set revoked_at = now() where feature = 'cart_email'");
    // Revogado: deixa de enviar mesmo com a opção ligada.
    await db.query("delete from public.marketing_email_optouts where user_id = $1", [buyer]);
    expect(await batch()).toEqual([]);
    // No plano (Venda+): envia sem liberação.
    await db.query(
      "update public.plans set allow_cart_email = true where id = (select plan_id from public.store_subscriptions where store_id = $1)",
      [store],
    );
    expect(await batch()).toHaveLength(1);
    await db.query(
      "update public.plans set allow_cart_email = false where id = (select plan_id from public.store_subscriptions where store_id = $1)",
      [store],
    );
    await as(ADMIN, "select public.admin_set_abandoned_cart_email(false)");
  });

  it("financeiro: orçamento não baixa estoque; concluir baixa; sem estoque bloqueia; cancelar devolve", async () => {
    const store = "00000000-0000-4000-8000-000000000001";
    const p = await saveProduct(ADMIN, "Óculos Balcão", 100);
    await db.query("update public.products set stock_quantity = 3 where id = $1", [p]);
    await db.query("insert into public.product_costs (product_id, cost) values ($1, 40)", [p]);
    const stock = async () =>
      (await one<{ s: number }>("select stock_quantity as s from public.products where id = $1", [p]))!.s;
    const save = (id: string | null, customer: string, qty: number, complete: boolean, pay: string | null = "pix") =>
      as<{ id: string }>(
        ADMIN,
        "select public.admin_save_manual_sale($1, $2, $3::jsonb, 10, $4, 3, 'obs', $5) as id",
        [id, customer, JSON.stringify([{ product_id: p, qty }]), pay, complete],
      );

    // Sem liberação: nem cliente nem venda.
    await expect(
      as(ADMIN, "insert into public.finance_customers (store_id, name) values ($1, 'Ana')", [store]),
    ).rejects.toThrow(/row-level security/);
    await db.query("insert into public.store_feature_grants (store_id, feature, reason) values ($1, 'finance', 'teste')", [
      store,
    ]);
    const customer = (await as<{ id: string }>(
      ADMIN,
      "insert into public.finance_customers (store_id, name, document, phone) values ($1, 'Ana Souza', '12345678901', '85999990000') returning id",
      [store],
    ))[0]!.id;
    expect(await as(CUSTOMER, "select * from public.finance_customers")).toEqual([]);
    await expect(as("anon", "select * from public.manual_sales")).rejects.toThrow(/permission denied/);

    // Orçamento: guarda preço e custo, não mexe no estoque; o lojista não escreve direto na tabela.
    const quote = (await save(null, customer, 2, false, null))[0]!.id;
    expect(await stock()).toBe(3);
    const q = await one<{ status: string; total: string; number: number; installments: number }>(
      "select status, total, number, installments from public.manual_sales where id = $1",
      [quote],
    );
    expect(q).toMatchObject({ status: "quote", total: "190.00", installments: 1 });
    await expect(
      as(ADMIN, "update public.manual_sales set total = 1 where id = $1", [quote]),
    ).rejects.toThrow(/permission denied/);

    // Concluir sem forma de pagamento falha; com estoque insuficiente falha e nada muda.
    await expect(save(quote, customer, 2, true, null)).rejects.toThrow(/forma de pagamento/);
    await expect(save(quote, customer, 5, true)).rejects.toThrow(/Estoque insuficiente/);
    expect(await stock()).toBe(3);
    expect((await one<{ status: string }>("select status from public.manual_sales where id = $1", [quote]))!.status).toBe(
      "quote",
    );

    // Concluir o orçamento baixa o estoque e guarda custo e parcelas do crédito.
    await save(quote, customer, 2, true, "credito");
    expect(await stock()).toBe(1);
    const done = await one<{ status: string; installments: number; cost: string; name: string }>(
      "select s.status, s.installments, i.unit_cost as cost, s.customer_name as name from public.manual_sales s join public.manual_sale_items i on i.sale_id = s.id where s.id = $1",
      [quote],
    );
    expect(done).toEqual({ status: "completed", installments: 3, cost: "40.00", name: "Ana Souza" });
    await expect(save(quote, customer, 1, true)).rejects.toThrow(/orçamento em aberto/);

    // Venda direta numera em sequência; cancelar a concluída devolve o estoque.
    const direct = (await save(null, customer, 1, true))[0]!.id;
    expect(await stock()).toBe(0);
    const n = await db.query<{ number: number }>(
      "select number from public.manual_sales where id in ($1, $2) order by number",
      [quote, direct],
    );
    expect(n.rows[1]!.number - n.rows[0]!.number).toBe(1);
    await as(ADMIN, "select public.admin_cancel_manual_sale($1)", [direct]);
    await as(ADMIN, "select public.admin_cancel_manual_sale($1)", [direct]);
    expect(await stock()).toBe(1);
    // Excluir: só cancelada; a concluída precisa ser cancelada antes.
    await expect(as(ADMIN, "select public.admin_delete_manual_sale($1)", [quote])).rejects.toThrow(/cancelado/);
    await as(ADMIN, "select public.admin_delete_manual_sale($1)", [direct]);
    expect(await one("select id from public.manual_sales where id = $1", [direct])).toBeUndefined();
    expect(await one("select id from public.manual_sale_items where sale_id = $1", [direct])).toBeUndefined();
    expect(await stock()).toBe(1);
    await db.query("update public.store_feature_grants set revoked_at = now() where feature = $1", ["finance"]);
  });

  it("financeiro: custo só com liberação, só para o lojista, e importação tudo ou nada", async () => {
    const store = "00000000-0000-4000-8000-000000000001";
    const productId = await saveProduct(ADMIN, "Óculos Custo", 120);
    await db.query("update public.products set sku = 'CUSTO-1' where id = $1", [productId]);
    const importRows = (rows: unknown[], updatePrice = false) =>
      as(ADMIN, "select public.admin_import_costs($1::jsonb, $2) as n", [JSON.stringify(rows), updatePrice]);

    // Sem a liberação do Super admin: nada de custo.
    await expect(
      as(ADMIN, "insert into public.product_costs (product_id, cost) values ($1, 40)", [productId]),
    ).rejects.toThrow(/row-level security/);
    await expect(importRows([{ line: 2, sku: "CUSTO-1", cost: "40" }])).rejects.toThrow(/não está liberado/);

    await db.query(
      "insert into public.store_feature_grants (store_id, feature, reason) values ($1, 'finance', 'teste')",
      [store],
    );
    await as(ADMIN, "insert into public.product_costs (product_id, cost) values ($1, 40)", [productId]);
    expect(await as(ADMIN, "select cost from public.product_costs where product_id = $1", [productId])).toEqual([
      { cost: "40.00" },
    ]);
    // Cliente não vê e visitante nem consulta.
    expect(await as(CUSTOMER, "select * from public.product_costs")).toEqual([]);
    await expect(as("anon", "select * from public.product_costs")).rejects.toThrow(/permission denied/);

    // Importação: custo e (só se pedir) preço; um SKU errado desfaz tudo.
    expect(await importRows([{ line: 2, sku: "custo-1", cost: "55,5".replace(",", "."), price: "150" }])).toEqual([
      { n: 1 },
    ]);
    const price = async () =>
      (await one<{ p: string }>("select customer_price as p from public.product_prices where product_id = $1", [productId]))?.p;
    expect(await price()).toBe("120.00");
    await expect(
      importRows(
        [
          { line: 2, sku: "CUSTO-1", cost: "60", price: "150" },
          { line: 3, sku: "NAO-EXISTE", cost: "10" },
        ],
        true,
      ),
    ).rejects.toThrow(/Linha 3/);
    expect(await price()).toBe("120.00");
    expect(await importRows([{ line: 2, sku: "CUSTO-1", cost: "60", price: "150" }], true)).toEqual([{ n: 1 }]);
    expect(await price()).toBe("150.00");
    expect((await one<{ cost: string }>("select cost from public.product_costs where product_id = $1", [productId]))?.cost).toBe(
      "60.00",
    );
    await db.query("update public.store_feature_grants set revoked_at = now() where feature = $1", ["finance"]);
  });

  it("aplica desconto de pontos no pedido", async () => {
    await db.exec(
      `update public.loyalty_points_ledger set available_at = now() - interval '1 minute' where user_id = '${CUSTOMER}' and kind = 'earn'`,
    );
    const productId = await saveProduct(ADMIN, "Óculos Coral", 150);
    await as(ADMIN, "select public.set_product_stock($1, 2, true)", [productId]);
    const order = await one<{ id: string }>("select public.create_order($1, gen_random_uuid(), $2::jsonb) as id", [
      CUSTOMER,
      JSON.stringify([{ product_id: productId, qty: 1 }]),
    ]);
    const used = await one<{ points_used: number; discount: string }>(
      "select * from public.apply_loyalty_redemption($1, $2, 200)",
      [order?.id, CUSTOMER],
    );
    // Teto de 20% do subtotal (R$ 30) = 3000 pontos; o cliente tem 200, então usa os 200 (R$ 2,00).
    expect(used).toEqual({ points_used: 200, discount: "2.00" });
    const total = await one<{ total: string }>("select total from public.orders where id = $1", [order?.id]);
    expect(total?.total).toBe("148.00");
  });
  it("cores: valida a lista, exige cor no pedido e baixa o estoque somando as cores", async () => {
    const productId = await saveProduct(ADMIN, "Óculos Juno", 80);
    await as(ADMIN, "select public.set_product_stock($1, 3, true)", [productId]);
    // Lista inválida (cor sem código) é recusada pelo banco.
    await expect(
      as(ADMIN, "update public.products set color_options = $2::jsonb where id = $1", [
        productId,
        JSON.stringify([{ name: "Preto" }]),
      ]),
    ).rejects.toThrow(/products_color_options_valid/);
    // Ligar sem cores também não pode.
    await expect(
      as(ADMIN, "update public.products set colors_enabled = true where id = $1", [productId]),
    ).rejects.toThrow(/products_colors_enabled_needs_options/);
    const colors = [
      { name: "Preto", hex: "#111111", available: true },
      { name: "Tartaruga", hex: "#7a4a2a", available: true },
      { name: "Vermelho", hex: "#b91c1c", available: false },
    ];
    await as(ADMIN, "update public.products set colors_enabled = true, color_options = $2::jsonb where id = $1", [
      productId,
      JSON.stringify(colors),
    ]);
    // Cliente comum não altera cores.
    const touched = await as(CUSTOMER, "update public.products set colors_enabled = false where id = $1 returning id", [productId]);
    expect(touched).toHaveLength(0);

    const order = (items: unknown) =>
      one<{ id: string }>("select public.create_order($1, gen_random_uuid(), $2::jsonb) as id", [CUSTOMER, JSON.stringify(items)]);
    await expect(order([{ product_id: productId, qty: 1 }])).rejects.toThrow(/escolha a cor/);
    await expect(order([{ product_id: productId, qty: 1, color: "Vermelho" }])).rejects.toThrow(/cor indisponível/);
    await expect(order([{ product_id: productId, qty: 1, color: "Azul" }])).rejects.toThrow(/cor indisponível/);
    await expect(
      order([
        { product_id: productId, qty: 1, color: "Preto" },
        { product_id: productId, qty: 1, color: "Preto" },
      ]),
    ).rejects.toThrow(/duplicado/);
    // 2 pretos + 2 tartaruga = 4, acima do estoque 3.
    await expect(
      order([
        { product_id: productId, qty: 2, color: "Preto" },
        { product_id: productId, qty: 2, color: "Tartaruga" },
      ]),
    ).rejects.toThrow(/estoque insuficiente/);

    const ok = await order([
      { product_id: productId, qty: 2, color: "Preto" },
      { product_id: productId, qty: 1, color: "Tartaruga" },
    ]);
    const lines = await db.query<{ color: string; qty: number }>(
      "select color, qty from public.order_items where order_id = $1 order by color",
      [ok?.id],
    );
    expect(lines.rows).toEqual([
      { color: "Preto", qty: 2 },
      { color: "Tartaruga", qty: 1 },
    ]);
    const paid = await one<{ s: string }>(
      "select public.apply_payment_status($1, 'infinitepay', 'charge-cor', 'paid', 'event-cor', 240) as s",
      [ok?.id],
    );
    expect(paid?.s).toBe("paid");
    const stock = await one<{ stock_quantity: number }>("select stock_quantity from public.products where id = $1", [productId]);
    expect(stock?.stock_quantity).toBe(0);
    // Estorno devolve as 3 unidades.
    await one("select public.apply_payment_status($1, 'infinitepay', 'charge-cor', 'refunded', 'event-cor-2', 240)", [ok?.id]);
    const back = await one<{ stock_quantity: number }>("select stock_quantity from public.products where id = $1", [productId]);
    expect(back?.stock_quantity).toBe(3);
  });

  it("produto sem escolha de cor ignora a cor enviada", async () => {
    const productId = await saveProduct(ADMIN, "Óculos Liso", 50);
    await as(ADMIN, "select public.set_product_stock($1, 2, true)", [productId]);
    const created = await one<{ id: string }>("select public.create_order($1, gen_random_uuid(), $2::jsonb) as id", [
      CUSTOMER,
      JSON.stringify([{ product_id: productId, qty: 1, color: "Rosa" }]),
    ]);
    const line = await one<{ color: string | null }>("select color from public.order_items where order_id = $1", [created?.id]);
    expect(line?.color).toBeNull();
  });
  it("tema da loja: todos leem, só admin grava e as cores são validadas", async () => {
    const colors = { brand: "#1e3a8a", header: "#e8eef8", ink: "#0f172a", background: "#f8fafc" };
    const save = (who: string, value: unknown) =>
      as(
        who,
        `insert into public.storefront_theme (store_id, colors) values ('00000000-0000-4000-8000-000000000001', $1::jsonb)
           on conflict (store_id) do update set colors = excluded.colors returning id`,
        [JSON.stringify(value)],
      );
    await expect(save(CUSTOMER, colors)).rejects.toThrow(/row-level security/);
    await expect(save(ADMIN, { ...colors, brand: "azul" })).rejects.toThrow(/storefront_theme_colors_valid/);
    await expect(save(ADMIN, { brand: "#111111" })).rejects.toThrow(/storefront_theme_colors_valid/);
    await expect(save(ADMIN, { ...colors, extra: "#111111" })).rejects.toThrow(/storefront_theme_colors_valid/);
    expect(await save(ADMIN, colors)).toEqual([{ id: 1 }]);
    const read = await as<{ colors: typeof colors }>("anon", "select colors from public.storefront_theme");
    expect(read).toEqual([{ colors }]);
    // Visitante não altera o tema.
    await expect(
      as("anon", "update public.storefront_theme set colors = colors"),
    ).rejects.toThrow(/permission denied/);
  });
  it("redes e WhatsApp: todos leem, só admin grava e os valores são validados", async () => {
    const save = (who: string, whatsapp: string, social: unknown) =>
      as(
        who,
        `insert into public.storefront_contact (store_id, whatsapp, social) values ('00000000-0000-4000-8000-000000000001', $1, $2::jsonb)
           on conflict (store_id) do update set whatsapp = excluded.whatsapp, social = excluded.social
           returning id`,
        [whatsapp, JSON.stringify(social)],
      );
    const social = { instagram: "https://instagram.com/bewe" };
    await expect(save(CUSTOMER, "5511987654321", social)).rejects.toThrow(/row-level security/);
    await expect(save(ADMIN, "98765-4321", social)).rejects.toThrow(/storefront_contact_whatsapp/);
    await expect(save(ADMIN, "5511987654321", { instagram: "javascript:alert(1)" })).rejects.toThrow(
      /storefront_contact_social/,
    );
    await expect(save(ADMIN, "5511987654321", { orkut: "https://orkut.com/x" })).rejects.toThrow(
      /storefront_contact_social/,
    );
    expect(await save(ADMIN, "5511987654321", social)).toEqual([{ id: 1 }]);
    expect(
      await as("anon", "select whatsapp, whatsapp_position, social from public.storefront_contact"),
    ).toEqual([{ whatsapp: "5511987654321", whatsapp_position: "right", social }]);
    await expect(
      as("anon", "update public.storefront_contact set whatsapp = ''"),
    ).rejects.toThrow(/permission denied/);
  });
  it("SKU automático e cadastro de categorias", async () => {
    const save = (id: string | null, name: string, sku: string | null, category: string | null) =>
      as<{ id: string }>(
        ADMIN,
        `select public.admin_save_product($1, $2, 'Bewe', $3, $4, null, 'draft', 10, null, null, null, null, null) as id`,
        [id, name, sku, category],
      ).then((r) => r[0]!.id);
    const skuOf = async (id: string) =>
      (await one<{ sku: string }>("select sku from public.products where id = $1", [id]))!.sku;

    // Sem SKU: gera com as letras da categoria (sem acento) e número sequencial.
    const a = await save(null, "Cordão A", null, "Acessórios de Cabelo");
    expect(await skuOf(a)).toMatch(/^ACE-\d{5}$/);
    const b = await save(null, "Sem categoria", "  ", null);
    expect(await skuOf(b)).toMatch(/^PRD-\d{5}$/);
    // Editar com SKU em branco mantém o SKU atual; SKU informado é respeitado.
    const skuA = await skuOf(a);
    await save(a, "Cordão A2", null, "Acessórios de Cabelo");
    expect(await skuOf(a)).toBe(skuA);
    const c = await save(null, "Manual", "MEU-1", "acessórios de cabelo");
    expect(await skuOf(c)).toBe("MEU-1");

    // A categoria digitada entrou no cadastro uma vez só (sem diferenciar maiúsculas).
    const cats = await as<{ id: string; name: string }>(
      "anon",
      "select id, name from public.product_categories where lower(name) like 'acess%cabelo'",
    );
    expect(cats).toHaveLength(1);

    // Cliente não cria categoria; admin cria antes do produto.
    await expect(
      as(CUSTOMER, "insert into public.product_categories(name) values ('Pulseiras')"),
    ).rejects.toThrow(/row-level security/);
    await as(ADMIN, "insert into public.product_categories(name) values ('Pulseiras')");
    await expect(
      as(ADMIN, "insert into public.product_categories(name) values ('pulseiras ')"),
    ).rejects.toThrow();

    // Renomear atualiza os produtos; excluir com produtos é bloqueado.
    await as(ADMIN, "select public.admin_rename_category($1, 'Cabelo')", [cats[0]!.id]);
    const renamed = await one<{ n: number }>(
      "select count(*)::int as n from public.products where category = 'Cabelo'",
    );
    expect(renamed!.n).toBe(2);
    await expect(
      as(ADMIN, "select public.admin_delete_category($1)", [cats[0]!.id]),
    ).rejects.toThrow(/produto\(s\)/);
    await expect(
      as(CUSTOMER, "select public.admin_rename_category($1, 'X')", [cats[0]!.id]),
    ).rejects.toThrow(/administrativo/);
    const empty = await one<{ id: string }>(
      "select id from public.product_categories where name = 'Pulseiras'",
    );
    await as(ADMIN, "select public.admin_delete_category($1)", [empty!.id]);
  });
  it("admin grava banners, promoções e configurações; visitante lê só o público", async () => {
    const slide = await as<{ id: string }>(
      ADMIN,
      `insert into public.homepage_hero_slides (title, image_url, button_label, button_url, is_active)
       values ('Óculos & acessórios', 'https://cdn.example.com/b.jpg', 'Ver', '/catalogo', true) returning id`,
    );
    expect(slide).toHaveLength(1);
    expect(await as("anon", "select id from public.homepage_hero_slides")).toHaveLength(1);
    // Texto sobre a arte desligado por padrão (a arte já traz o texto).
    expect(await as("anon", "select show_text from public.homepage_hero_slides")).toEqual([
      { show_text: false },
    ]);
    await expect(
      as(CUSTOMER, "update public.homepage_hero_slides set title = 'x'").then(() =>
        one<{ title: string }>("select title from public.homepage_hero_slides"),
      ),
    ).resolves.toEqual({ title: "Óculos & acessórios" });
    for (const table of [
      "marketing_coupons",
      "marketing_promotions",
      "marketing_promotion_categories",
      "marketing_promotion_products",
      "platform_settings",
    ])
      await expect(as(ADMIN, `select count(*) from public.${table}`)).resolves.toHaveLength(1);
    expect(
      await as("anon", "select setting_key from public.platform_settings"),
    ).toEqual([{ setting_key: "manual_stock_confirmation" }]);
  });

  it("nome do menu de promoções: lojista grava, visitante lê, vazio ou longo é recusado", async () => {
    const store = "00000000-0000-4000-8000-000000000001";
    await as(
      ADMIN,
      `insert into public.platform_settings (store_id, setting_key, setting_value)
       values ($1, 'promotion_menu_label', '{"label": "Ofertas"}')`,
      [store],
    );
    expect(
      await as(
        "anon",
        "select setting_value from public.platform_settings where setting_key = 'promotion_menu_label'",
      ),
    ).toEqual([{ setting_value: { label: "Ofertas" } }]);
    for (const bad of ['{"label": "  "}', `{"label": "${"x".repeat(31)}"}`, '{"label": 1}'])
      await expect(
        db.query(
          "update public.platform_settings set setting_value = $1::jsonb where setting_key = 'promotion_menu_label'",
          [bad],
        ),
      ).rejects.toThrow(/promotion_menu_label/);
  });

  it("ordem da vitrine: lojista grava, visitante lê, formato inválido é recusado", async () => {
    const store = "00000000-0000-4000-8000-000000000001";
    await as(
      ADMIN,
      `insert into public.platform_settings (store_id, setting_key, setting_value)
       values ($1, 'home_shelf_order', '{"order": ["__promocao__", "Óculos"]}')`,
      [store],
    );
    expect(
      await as(
        "anon",
        "select setting_value from public.platform_settings where setting_key = 'home_shelf_order'",
      ),
    ).toEqual([{ setting_value: { order: ["__promocao__", "Óculos"] } }]);
    await expect(
      db.query(
        `update public.platform_settings set setting_value = '{"order": "x"}' where setting_key = 'home_shelf_order'`,
      ),
    ).rejects.toThrow(/home_shelf_order/);
  });
});

describe("base de lojas (fase 1.1)", () => {
  const BEWE = "00000000-0000-4000-8000-000000000001";
  const ROOT_TABLES = [
    "products",
    "product_categories",
    "orders",
    "homepage_hero_slides",
    "marketing_coupons",
    "marketing_promotions",
    "loyalty_points_ledger",
    "loyalty_settings",
    "platform_company_profile",
    "platform_settings",
    "shipping_provider_credentials",
    "storefront_notifications",
    "storefront_notification_settings",
    "storefront_webchat",
    "storefront_theme",
    "storefront_contact",
    "admin_user_permissions",
    "admin_user_access_audit",
  ];

  it("a Bewê é a loja nº 1 e é dona de tudo o que já existe", async () => {
    expect(await as("anon", "select slug, name, status from public.stores")).toEqual([
      { slug: "bewe", name: "Bewê Acessórios", status: "active" },
    ]);
    const product = await saveProduct(ADMIN, "Óculos da loja 1", 199);
    expect(await one("select store_id from public.products where id = $1", [product])).toEqual({
      store_id: BEWE,
    });
    for (const table of ROOT_TABLES) {
      const column = await one<{ is_nullable: string }>(
        `select is_nullable from information_schema.columns
          where table_schema = 'public' and table_name = $1 and column_name = 'store_id'`,
        [table],
      );
      expect(column, table).toEqual({ is_nullable: "NO" });
      expect(
        await one(`select count(*)::int as n from public.${table} where store_id <> $1`, [BEWE]),
        table,
      ).toEqual({ n: 0 });
    }
  });

  it("super admin só existe por inserção no banco, nunca pelo site", async () => {
    expect(await as(ADMIN, "select public.is_platform_admin() as ok")).toEqual([{ ok: false }]);
    await expect(
      as(CUSTOMER, `insert into public.platform_admins (user_id) values ('${CUSTOMER}')`),
    ).rejects.toThrow(/permission denied/);
    await expect(as("anon", "select * from public.platform_admins")).rejects.toThrow(
      /permission denied/,
    );
    await db.exec(`insert into public.platform_admins (user_id) values ('${OTHER}')`);
    expect(await as(OTHER, "select public.is_platform_admin() as ok")).toEqual([{ ok: true }]);
    expect(await as(CUSTOMER, "select user_id from public.platform_admins")).toEqual([]);
  });

  it("só o super admin cria lojas; cada lojista administra só a própria", async () => {
    await expect(
      as(CUSTOMER, "insert into public.stores (slug, name) values ('loja-pirata', 'Pirata')"),
    ).rejects.toThrow(/row-level security/);
    const [loja2] = await as<{ id: string }>(
      OTHER,
      "insert into public.stores (slug, name) values ('loja-dois', 'Loja Dois') returning id",
    );
    await as(
      OTHER,
      `insert into public.store_members (store_id, user_id, role) values
        ('${loja2!.id}', '${CUSTOMER}', 'owner')`,
    );
    const admin = (who: string, store: string) =>
      as<{ ok: boolean }>(who, "select public.is_store_admin($1) as ok", [store]);
    expect(await admin(ADMIN, BEWE)).toEqual([{ ok: true }]);
    expect(await admin(ADMIN, loja2!.id)).toEqual([{ ok: false }]);
    expect(await admin(CUSTOMER, loja2!.id)).toEqual([{ ok: true }]);
    expect(await admin(CUSTOMER, BEWE)).toEqual([{ ok: false }]);
    expect(await admin(OTHER, loja2!.id)).toEqual([{ ok: true }]);
    // O lojista vê só os próprios vínculos e não se promove em outra loja.
    expect(await as(CUSTOMER, "select store_id from public.store_members")).toEqual([
      { store_id: loja2!.id },
    ]);
    await expect(
      as(CUSTOMER, `insert into public.store_members (store_id, user_id) values ('${BEWE}', '${CUSTOMER}')`),
    ).rejects.toThrow(/row-level security/);
    // Loja suspensa some da vitrine; cancelada perde o acesso do lojista.
    await as(OTHER, `update public.stores set status = 'suspended' where id = '${loja2!.id}'`);
    expect(await as("anon", "select slug from public.stores where slug = 'loja-dois'")).toEqual([]);
    await as(OTHER, `update public.stores set status = 'canceled' where id = '${loja2!.id}'`);
    expect(await admin(CUSTOMER, loja2!.id)).toEqual([{ ok: false }]);
  });

  it("endereço leva à loja só depois de verificado e com a loja ativa", async () => {
    const [loja3] = await as<{ id: string }>(
      OTHER,
      "insert into public.stores (slug, name) values ('loja-tres', 'Loja Três') returning id",
    );
    await as(
      OTHER,
      `insert into public.store_domains (hostname, store_id, kind) values ('loja3.com.br', '${loja3!.id}', 'custom')`,
    );
    const resolve = (host: string) =>
      as<{ id: string | null }>("anon", "select public.store_for_host($1) as id", [host]);
    expect(await resolve("loja3.com.br")).toEqual([{ id: null }]);
    await as(OTHER, "update public.store_domains set verified_at = now() where hostname = 'loja3.com.br'");
    expect(await resolve("LOJA3.com.br:443")).toEqual([{ id: loja3!.id }]);
    expect(await resolve("loja3.com.br.")).toEqual([{ id: loja3!.id }]);
    await expect(
      as(CUSTOMER, `insert into public.store_domains (hostname, store_id) values ('x.com.br', '${BEWE}')`),
    ).rejects.toThrow(/row-level security/);
  });

  it("recusa endereço de loja reservado ou fora do formato", async () => {
    for (const slug of ["admin", "central", "Bewe", "-x-", "ab"])
      await expect(
        as(OTHER, "insert into public.stores (slug, name) values ($1, 'Teste')", [slug]),
      ).rejects.toThrow(/stores_slug/);
  });
});

describe("regras por loja (fase 1.2)", () => {
  const BEWE = "00000000-0000-4000-8000-000000000001";
  const LOJISTA = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  let loja: string;

  beforeAll(async () => {
    await db.exec(`insert into auth.users (id, email) values ('${LOJISTA}', 'lojista@loja4.test')`);
    loja = (
      await one<{ id: string }>(
        "insert into public.stores (slug, name) values ('loja-quatro', 'Loja Quatro') returning id",
      )
    )!.id;
    await db.exec(
      `insert into public.store_members (store_id, user_id, role) values ('${loja}', '${LOJISTA}', 'owner')`,
    );
  });

  it("produto do lojista nasce na loja dele e a Bewê não mexe nele (nem ele na Bewê)", async () => {
    const id = await saveProduct(LOJISTA, "Óculos da loja quatro", 150);
    expect(await one("select store_id from public.products where id = $1", [id])).toEqual({
      store_id: loja,
    });
    await expect(
      as(ADMIN, "select public.set_product_stock($1, 5, false)", [id]),
    ).rejects.toThrow(/Apenas administradores/);
    await expect(
      as(
        ADMIN,
        `select public.admin_save_product($1, 'Invadido', 'X', null, 'Óculos', null, 'draft', 1, null, 0.2, 5, 15, 5)`,
        [id],
      ),
    ).rejects.toThrow(/Acesso administrativo/);
    const bewe = await saveProduct(ADMIN, "Óculos só da Bewê", 300);
    expect(
      await as(LOJISTA, "update public.products set name = 'Invadido' where id = $1 returning id", [bewe]),
    ).toEqual([]);
    await expect(as(LOJISTA, "select public.set_product_stock($1, 1, false)", [bewe])).rejects.toThrow(
      /Apenas administradores/,
    );
    // Cada lojista vê no painel só os produtos (inclusive rascunhos) da própria loja.
    const seen = await as<{ store_id: string }>(LOJISTA, "select distinct store_id from public.products");
    expect(seen.every((row) => row.store_id === loja || row.store_id === BEWE)).toBe(true);
    await as(ADMIN, "update public.products set status = 'draft' where id = $1", [bewe]);
    expect(await as(LOJISTA, "select id from public.products where id = $1", [bewe])).toEqual([]);
  });

  it("SKU, categoria e cupom podem se repetir entre lojas, nunca na mesma loja", async () => {
    const sku = (who: string, name: string) =>
      as(
        who,
        `select public.admin_save_product(null, $1, 'X', 'MESMO-1', 'Acessórios', null, 'draft', 10, null, 0.2, 5, 15, 5)`,
        [name],
      );
    await sku(ADMIN, "Bewê A");
    await sku(LOJISTA, "Loja quatro A");
    await expect(sku(LOJISTA, "Loja quatro B")).rejects.toThrow(/products_sku_ci_uq/);
    expect(
      await one<{ n: number }>(
        "select count(*)::int as n from public.product_categories where lower(name) = 'acessórios'",
      ),
    ).toEqual({ n: 2 });
    const coupon = (who: string) =>
      as(
        who,
        `insert into public.marketing_coupons (code, discount_type, discount_value)
           values ('BEMVINDO', 'percentage', 10) returning store_id`,
      );
    expect(await coupon(ADMIN)).toEqual([{ store_id: BEWE }]);
    expect(await coupon(LOJISTA)).toEqual([{ store_id: loja }]);
    await expect(coupon(LOJISTA)).rejects.toThrow(/marketing_coupons_code_upper_idx/);
    // O lojista não grava dados em nome de outra loja.
    await expect(
      as(
        LOJISTA,
        `insert into public.homepage_hero_slides (store_id, title, image_url, button_label, button_url)
           values ('${BEWE}', 'Invasão', 'https://x.test/a.jpg', 'Ver', '/catalogo')`,
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("pedido é da loja dos produtos; carrinho de duas lojas é recusado", async () => {
    const mine = await saveProduct(LOJISTA, "Produto pedido loja 4", 80);
    await as(LOJISTA, "select public.set_product_stock($1, 10, true)", [mine]);
    const bewe = await saveProduct(ADMIN, "Produto pedido Bewê", 90);
    await as(ADMIN, "select public.set_product_stock($1, 10, true)", [bewe]);
    const order = await one<{ id: string }>(
      "select public.create_order($1, gen_random_uuid(), $2::jsonb) as id",
      [CUSTOMER, JSON.stringify([{ product_id: mine, qty: 1 }])],
    );
    expect(await one("select store_id from public.orders where id = $1", [order!.id])).toEqual({
      store_id: loja,
    });
    await expect(
      one("select public.create_order($1, gen_random_uuid(), $2::jsonb)", [
        CUSTOMER,
        JSON.stringify([
          { product_id: mine, qty: 1 },
          { product_id: bewe, qty: 1 },
        ]),
      ]),
    ).rejects.toThrow(/lojas diferentes/);
    expect(await as(LOJISTA, "select id from public.orders where id = $1", [order!.id])).toEqual([
      { id: order!.id },
    ]);
    expect(await as(ADMIN, "select id from public.orders where id = $1", [order!.id])).toEqual([]);
    expect(await as(CUSTOMER, "select id from public.orders where id = $1", [order!.id])).toEqual([
      { id: order!.id },
    ]);
  });

  it("loja suspensa some da vitrine", async () => {
    const id = await saveProduct(LOJISTA, "Produto que some", 50);
    expect(await as("anon", "select id from public.products where id = $1", [id])).toEqual([{ id }]);
    await db.exec(`update public.stores set status = 'suspended' where id = '${loja}'`);
    expect(await as("anon", "select id from public.products where id = $1", [id])).toEqual([]);
    await db.exec(`update public.stores set status = 'active' where id = '${loja}'`);
  });

  it("foto de produto só entra na pasta de produto da própria loja", async () => {
    // No Supabase o usuário logado pode tentar gravar arquivos; quem decide são as regras.
    await db.exec("grant select, insert on storage.objects to authenticated");
    const mine = await saveProduct(LOJISTA, "Produto com foto", 70);
    const bewe = await saveProduct(ADMIN, "Produto Bewê com foto", 70);
    const upload = (who: string, product: string) =>
      as(who, "insert into storage.objects (bucket_id, name) values ('product-images', $1) returning name", [
        `${product}/foto.jpg`,
      ]);
    expect(await upload(LOJISTA, mine)).toHaveLength(1);
    await expect(upload(LOJISTA, bewe)).rejects.toThrow(/row-level security/);
    await expect(
      as(LOJISTA, "insert into storage.objects (bucket_id, name) values ('product-images', 'solta.jpg')"),
    ).rejects.toThrow(/row-level security/);
  });

  it("admin novo da Bewê (pelo painel atual) passa a administrar a loja nº 1", async () => {
    const novo = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    await db.exec(`insert into auth.users (id, email) values ('${novo}', 'novo@bewe.test')`);
    await db.exec(`insert into public.user_roles (user_id, role) values ('${novo}', 'admin')`);
    expect(await as(novo, "select public.is_store_admin($1) as ok", [BEWE])).toEqual([{ ok: true }]);
    await db.exec(`delete from public.user_roles where user_id = '${novo}'`);
    expect(await as(novo, "select public.is_store_admin($1) as ok", [BEWE])).toEqual([{ ok: false }]);
  });
});

describe("Central da plataforma (fase 2)", () => {
  // OTHER virou super admin nos testes da fase 1.1.
  it("só o super admin vê o resumo das lojas", async () => {
    await expect(as(ADMIN, "select * from public.platform_stores_overview()")).rejects.toThrow(
      /Acesso restrito/,
    );
    await expect(as("anon", "select * from public.platform_stores_overview()")).rejects.toThrow();
    const rows = await as<{ slug: string; members: { email: string; role: string }[] }>(
      OTHER,
      "select slug, members from public.platform_stores_overview()",
    );
    expect(rows[0]?.slug).toBe("bewe");
    expect(rows.find((r) => r.slug === "bewe")?.members.length).toBeGreaterThan(0);
  });

  it("super admin cria loja, dá e tira acesso por e-mail", async () => {
    const [store] = await as<{ id: string }>(
      OTHER,
      "insert into public.stores (slug, name) values ('loja-central', 'Loja Central') returning id",
    );
    const email = (await one<{ email: string }>("select email from auth.users where id = $1", [CUSTOMER]))!
      .email;
    await expect(
      as(ADMIN, "select public.platform_add_store_member($1, $2, 'owner')", [store!.id, email]),
    ).rejects.toThrow(/Acesso restrito/);
    await expect(
      as(OTHER, "select public.platform_add_store_member($1, 'ninguem@x.test', 'owner')", [store!.id]),
    ).rejects.toThrow(/Nenhuma conta/);
    await as(OTHER, "select public.platform_add_store_member($1, $2, 'owner')", [
      store!.id,
      ` ${email.toUpperCase()} `,
    ]);
    expect(await as(CUSTOMER, "select public.is_store_admin($1) as ok", [store!.id])).toEqual([
      { ok: true },
    ]);
    const overview = await as<{ members: { role: string }[]; products: number }>(
      OTHER,
      "select members, products from public.platform_stores_overview() where id = $1",
      [store!.id],
    );
    expect(overview).toEqual([{ members: [expect.objectContaining({ role: "owner" })], products: 0 }]);
    await as(OTHER, "select public.platform_remove_store_member($1, $2)", [store!.id, CUSTOMER]);
    expect(await as(CUSTOMER, "select public.is_store_admin($1) as ok", [store!.id])).toEqual([
      { ok: false },
    ]);
    // Lojista não muda status de loja; super admin muda.
    expect(
      await as(ADMIN, "update public.stores set status = 'suspended' where id = $1 returning id", [
        store!.id,
      ]),
    ).toEqual([]);
    expect(
      await as(OTHER, "update public.stores set status = 'suspended' where id = $1 returning status", [
        store!.id,
      ]),
    ).toEqual([{ status: "suspended" }]);
  });
});

describe("planos e cadastro de lojas (fase 3)", () => {
  const NOVO = "12121212-1212-4121-8121-121212121212";
  let plan: string;

  beforeAll(async () => {
    await db.exec(`insert into auth.users (id, email) values ('${NOVO}', 'lojista.novo@x.test')`);
  });

  it("só o super admin cria planos; todos veem os planos ativos", async () => {
    await expect(
      as(ADMIN, "insert into public.plans (name, price_monthly) values ('Hack', 0)"),
    ).rejects.toThrow(/row-level security/);
    plan = (
      await as<{ id: string }>(
        OTHER,
        "insert into public.plans (name, price_monthly, max_products, trial_days) values ('Inicial', 49.9, 2, 7) returning id",
      )
    )[0]!.id;
    await as(OTHER, "insert into public.plans (name, price_monthly, is_active) values ('Antigo', 10, false)");
    expect(await as("anon", "select name from public.plans order by name")).toEqual([
      { name: "Inicial" },
    ]);
  });

  it("lojista cria a própria loja em teste, uma por conta", async () => {
    expect(await as("anon", "select public.store_slug_available('loja-nova') as ok")).toEqual([
      { ok: true },
    ]);
    expect(await as("anon", "select public.store_slug_available('bewe') as ok")).toEqual([
      { ok: false },
    ]);
    await expect(
      as("anon", "select public.create_my_store('Loja Nova', 'loja-nova', $1)", [plan]),
    ).rejects.toThrow();
    const id = (
      await as<{ id: string }>(
        NOVO,
        "select public.create_my_store('Loja Nova', 'loja-nova', $1) as id",
        [plan],
      )
    )[0]!.id;
    expect(await as(NOVO, "select public.my_admin_store_id() as id")).toEqual([{ id }]);
    const sub = await as<{ status: string; plan_id: string; dias: number }>(
      NOVO,
      "select status, plan_id, round(extract(epoch from trial_ends_at - now()) / 86400)::int as dias from public.store_subscriptions where store_id = $1",
      [id],
    );
    expect(sub).toEqual([{ status: "trialing", plan_id: plan, dias: 7 }]);
    await expect(
      as(NOVO, "select public.create_my_store('Outra', 'outra-loja', $1)", [plan]),
    ).rejects.toThrow(/já administra/);
    // Lojista não muda a própria assinatura.
    expect(
      await as(NOVO, "update public.store_subscriptions set status = 'courtesy' where store_id = $1 returning store_id", [id]),
    ).toEqual([]);
    // Endereço automático abre a loja.
    expect(await as("anon", "select public.storefront_store_id('loja-nova.shopconect.com.br') as id")).toEqual([
      { id },
    ]);
    // Limite de produtos do plano (2).
    await saveProduct(NOVO, "Produto 1", 10);
    await saveProduct(NOVO, "Produto 2", 10);
    await expect(saveProduct(NOVO, "Produto 3", 10)).rejects.toThrow(/até 2 produtos/);
  });

  it("a Central vê plano e assinatura de cada loja", async () => {
    const rows = await as<{ slug: string; plan_name: string | null; subscription_status: string }>(
      OTHER,
      "select slug, plan_name, subscription_status from public.platform_stores_overview() where slug in ('bewe', 'loja-nova') order by slug",
    );
    expect(rows).toEqual([
      { slug: "bewe", plan_name: "Plano da Bewê (teste)", subscription_status: "courtesy" },
      { slug: "loja-nova", plan_name: "Inicial", subscription_status: "trialing" },
    ]);
  });
});

describe("plano no painel do lojista", () => {
  it("o lojista vê o próprio plano e o uso de produtos; visitante não vê nada", async () => {
    const rows = await as<{ store_slug: string; plan_name: string; products: number; max_products: number }>(
      "12121212-1212-4121-8121-121212121212",
      "select store_slug, plan_name, products, max_products from public.my_store_plan()",
    );
    expect(rows).toEqual([
      { store_slug: "loja-nova", plan_name: "Inicial", products: 2, max_products: 2 },
    ]);
    expect(await as("anon", "select * from public.my_store_plan()").catch(() => [])).toEqual([]);
  });
});

describe("domínio próprio (fase 4)", () => {
  it("domínio cadastrado abre a própria loja antes da verificação e aparece como pendente na Central", async () => {
    const [{ id }] = (await as<{ id: string }>(
      OTHER,
      "select id from public.stores where slug = 'loja-nova'",
    )) as [{ id: string }];
    await db.exec(
      `insert into public.store_domains (hostname, store_id, kind) values ('lojanova.com.br', '${id}', 'custom')`,
    );
    expect(await as("anon", "select public.storefront_store_id('lojanova.com.br') as id")).toEqual([
      { id },
    ]);
    expect(
      await as(
        OTHER,
        "select pending_domains, domains from public.platform_stores_overview() where slug = 'loja-nova'",
      ),
    ).toEqual([{ pending_domains: ["lojanova.com.br"], domains: [] }]);
    // O lojista não grava domínio direto no banco (só o servidor, depois de falar com a Vercel).
    await expect(
      as(
        "12121212-1212-4121-8121-121212121212",
        `insert into public.store_domains (hostname, store_id) values ('outra.com.br', '${id}')`,
      ),
    ).rejects.toThrow(/row-level security/);
  });
});

describe("cobrança Stone: implantação e segredos", () => {
  const LOJISTA = "13131313-1313-4131-8131-131313131313";

  it("quem marca a implantação no cadastro fica com a taxa do plano pendente", async () => {
    await db.exec(`insert into auth.users (id, email) values ('${LOJISTA}', 'implantacao@x.test')`);
    const [plan] = (await as<{ id: string }>(
      OTHER,
      "insert into public.plans (name, price_monthly, setup_fee) values ('Com implantação', 59.9, 149) returning id",
    )) as [{ id: string }];
    // Documento inválido é recusado; o válido é gravado só com números.
    await expect(
      as(LOJISTA, "select public.create_my_store('Loja Implantada', 'loja-implantada', $1, true, '123')", [
        plan.id,
      ]),
    ).rejects.toThrow(/CPF ou CNPJ/);
    await as(
      LOJISTA,
      "select public.create_my_store('Loja Implantada', 'loja-implantada', $1, true, '11.222.333/0001-81')",
      [plan.id],
    );
    expect(
      await as(LOJISTA, "select billing_document from public.store_subscriptions"),
    ).toEqual([{ billing_document: "11222333000181" }]);
    const rows = await as<{ setup_fee_status: string; setup_fee_amount: string; subscribed: boolean }>(
      LOJISTA,
      "select setup_fee_status, setup_fee_amount::text, subscribed from public.my_store_plan()",
    );
    expect(rows).toEqual([{ setup_fee_status: "pending", setup_fee_amount: "149.00", subscribed: false }]);
    // Sem marcar a opção (chamada antiga, 3 argumentos), não há taxa.
    expect(
      await as(
        "12121212-1212-4121-8121-121212121212",
        "select setup_fee_status from public.my_store_plan()",
      ),
    ).toEqual([{ setup_fee_status: "none" }]);
    // O lojista não marca a própria taxa como paga.
    expect(
      await as(
        LOJISTA,
        "update public.store_subscriptions set setup_fee_status = 'paid' returning store_id",
      ),
    ).toEqual([]);
  });

  it("segredos e avisos da cobrança ficam fora do alcance do site", async () => {
    await db.exec(
      "insert into public.platform_secrets (name, value) values ('pagarme_secret_key', 'sk_test_x')",
    );
    for (const who of ["anon", OTHER, LOJISTA])
      await expect(as(who, "select value from public.platform_secrets")).rejects.toThrow(
        /permission denied/,
      );
    await expect(as(OTHER, "select id from public.billing_events")).rejects.toThrow(/permission denied/);
    await expect(as(LOJISTA, "select url from public.billing_checkouts")).rejects.toThrow(
      /permission denied/,
    );
  });
});

describe("Venda+, templates e exclusão de loja", () => {
  const DONO = "14141414-1414-4141-8141-141414141414";
  const BEWE = "00000000-0000-4000-8000-000000000001";

  it("template só com plano que libera; vitrine recebe o template efetivo", async () => {
    await db.exec(`insert into auth.users (id, email) values ('${DONO}', 'vendamais@x.test')`);
    const [basico] = (await as<{ id: string }>(
      OTHER,
      "insert into public.plans (name, price_monthly, max_products) values ('Básico T', 59.9, 50) returning id",
    )) as [{ id: string }];
    const [mais] = (await as<{ id: string }>(
      OTHER,
      "insert into public.plans (name, price_monthly, max_products, allow_templates, allow_loyalty) values ('Venda+ T', 99.9, 150, true, true) returning id",
    )) as [{ id: string }];
    const [{ id: store }] = (await as<{ id: string }>(
      DONO,
      "select public.create_my_store('Loja Template', 'loja-template', $1) as id",
      [basico.id],
    )) as [{ id: string }];
    await expect(as(DONO, "select public.set_my_store_template('moderno')")).rejects.toThrow(/Venda\+/);
    await as(OTHER, "update public.store_subscriptions set plan_id = $1 where store_id = $2", [mais.id, store]);
    await as(DONO, "select public.set_my_store_template('moderno')");
    expect(await as("anon", "select templates, loyalty, template from public.store_features($1)", [store])).toEqual([
      { templates: true, loyalty: true, template: "moderno" },
    ]);
    // Voltou ao plano básico: a escolha fica guardada, mas a vitrine usa o padrão.
    await as(OTHER, "update public.store_subscriptions set plan_id = $1 where store_id = $2", [basico.id, store]);
    expect(await as("anon", "select template, loyalty from public.store_features($1)", [store])).toEqual([
      { template: "classico", loyalty: false },
    ]);
    expect(await as("anon", "select loyalty from public.store_features($1)", [BEWE])).toEqual([{ loyalty: true }]);
    await expect(as(DONO, "update public.stores set template = 'minimalista' returning id")).resolves.toEqual([]);
  });

  it("o plano vale também para a Bewê e para o super admin (sem exceção)", async () => {
    const [essencial] = (await as<{ id: string }>(
      OTHER,
      "insert into public.plans (name, price_monthly, max_products) values ('Essencial Bewê T', 59.9, 1) returning id",
    )) as [{ id: string }];
    const [antes] = await db.query<{ plan_id: string }>(
      "select plan_id from public.store_subscriptions where store_id = $1",
      [BEWE],
    ).then((r) => r.rows);
    await db.query("update public.store_subscriptions set plan_id = $1 where store_id = $2", [essencial.id, BEWE]);
    try {
      expect(await as("anon", "select templates, loyalty, template from public.store_features($1)", [BEWE])).toEqual([
        // Clube vem da liberação explícita registrada (loja vitrine), não do ID da loja.
        { templates: false, loyalty: true, template: "classico" },
      ]);
      // Limite de produtos vale para a Bewê também.
      await expect(saveProduct(ADMIN, "Passou do limite", 10)).rejects.toThrow(/permite até 1 produtos/);
    } finally {
      await db.query("update public.store_subscriptions set plan_id = $1 where store_id = $2", [antes!.plan_id, BEWE]);
    }
  });

  it("só o super admin exclui, confirmando o endereço; a Bewê e loja com pedidos não", async () => {
    const [{ id: store }] = (await as<{ id: string }>(
      OTHER,
      "select id from public.stores where slug = 'loja-template'",
    )) as [{ id: string }];
    await as(DONO, "insert into public.storefront_contact (store_id) values ($1) on conflict do nothing", [store]).catch(
      () => null,
    );
    await expect(as(DONO, "select public.platform_delete_store($1, 'loja-template')", [store])).rejects.toThrow(
      /administrador/,
    );
    await expect(as(OTHER, "select public.platform_delete_store($1, 'errado')", [store])).rejects.toThrow(
      /endereço/,
    );
    await expect(as(OTHER, "select public.platform_delete_store($1, 'bewe')", [BEWE])).rejects.toThrow(/Bewê/);
    await as(OTHER, "select public.platform_delete_store($1, 'loja-template')", [store]);
    expect(await as(OTHER, "select id from public.stores where id = $1", [store])).toEqual([]);
    expect(await as(OTHER, "select store_id from public.store_subscriptions where store_id = $1", [store])).toEqual([]);
  });
});

describe("Clube de pontos por loja", () => {
  const BEWE = "00000000-0000-4000-8000-000000000001";
  const DONO_A = "15151515-1515-4151-8151-151515151515";
  const DONO_B = "16161616-1616-4161-8161-161616161616";
  const COMPRADOR = "17171717-1717-4171-8171-171717171717";
  const ESTRANHO = "18181818-1818-4181-8181-181818181818";
  let lojaA: string; // plano com Clube (Venda+)
  let lojaB: string; // plano sem Clube
  let charge = 0;

  async function paidOrder(owner: string, price: number) {
    const product = await saveProduct(owner, `Produto ${owner.slice(0, 4)} ${price} ${charge}`, price);
    await as(owner, "select public.set_product_stock($1, 5, true)", [product]);
    const order = (await one<{ id: string }>("select public.create_order($1, gen_random_uuid(), $2::jsonb) as id", [
      COMPRADOR,
      JSON.stringify([{ product_id: product, qty: 1 }]),
    ]))!.id;
    charge += 1;
    await one("select public.apply_payment_status($1, 'infinitepay', $2, 'paid', $2, $3)", [
      order,
      `clube-${charge}`,
      price,
    ]);
    return order;
  }
  async function openOrder(owner: string, price: number) {
    const product = await saveProduct(owner, `Aberto ${owner.slice(0, 4)} ${price} ${charge}`, price);
    await as(owner, "select public.set_product_stock($1, 5, true)", [product]);
    charge += 1;
    return (await one<{ id: string }>("select public.create_order($1, gen_random_uuid(), $2::jsonb) as id", [
      COMPRADOR,
      JSON.stringify([{ product_id: product, qty: 1 }]),
    ]))!.id;
  }
  const balance = async (store: string) =>
    (await one<{ available: number; pending: number }>(
      "select available, pending from public.loyalty_balance($1, $2)",
      [COMPRADOR, store],
    ))!;

  beforeAll(async () => {
    await db.exec(`insert into auth.users (id, email) values
      ('${DONO_A}', 'clube-a@x.test'), ('${DONO_B}', 'clube-b@x.test'),
      ('${COMPRADOR}', 'comprador@x.test'), ('${ESTRANHO}', 'estranho@x.test')`);
    const [mais] = (await as<{ id: string }>(
      OTHER,
      "insert into public.plans (name, price_monthly, max_products, allow_loyalty) values ('Venda+ Clube', 99.9, 150, true) returning id",
    )) as [{ id: string }];
    const [basico] = (await as<{ id: string }>(
      OTHER,
      "insert into public.plans (name, price_monthly, max_products) values ('Essencial Clube', 59.9, 50) returning id",
    )) as [{ id: string }];
    lojaA = (await as<{ id: string }>(DONO_A, "select public.create_my_store('Loja Clube A', 'loja-clube-a', $1) as id", [
      mais.id,
    ]))[0]!.id;
    lojaB = (await as<{ id: string }>(DONO_B, "select public.create_my_store('Loja Clube B', 'loja-clube-b', $1) as id", [
      basico.id,
    ]))[0]!.id;
  });

  it("regras por loja: a Bewê mantém a linha dela; loja nova começa com o Clube desligado", async () => {
    expect(await one("select store_id, id from public.loyalty_settings where id")).toEqual({ store_id: BEWE, id: true });
    expect(await one("select store_id, enabled from public.loyalty_store_settings($1)", [lojaA])).toEqual({
      store_id: lojaA,
      enabled: false,
    });
    expect(await as("anon", "select public.store_has_loyalty($1) as a, public.store_has_loyalty($2) as b", [lojaA, lojaB])).toEqual([
      { a: true, b: false },
    ]);
    // Clube desligado: pedido pago não gera pontos e não há cotação.
    const order = await paidOrder(DONO_A, 40);
    expect(await one("select count(*)::int as n from public.loyalty_points_ledger where order_id = $1", [order])).toEqual({ n: 0 });
    expect(await one("select eligible from public.loyalty_max_redeem($1, 100, $2)", [COMPRADOR, lojaA])).toEqual({
      eligible: false,
    });
    // Ninguém de fora do servidor lê ou grava as regras.
    await expect(as(DONO_A, "select * from public.loyalty_settings")).rejects.toThrow(/permission denied/);
    await expect(as(DONO_A, "select * from public.loyalty_store_settings($1)", [lojaA])).rejects.toThrow(
      /permission denied/,
    );
  });

  it("pontos ganhos numa loja só aparecem e só valem nela", async () => {
    await db.query("insert into public.loyalty_settings (store_id, enabled, points_per_real) values ($1, true, 2), ($2, true, 5)", [
      lojaA,
      lojaB,
    ]);
    const a = await paidOrder(DONO_A, 100);
    const b = await paidOrder(DONO_B, 100); // plano sem Clube: nada, mesmo com regras ligadas
    const bewe = await paidOrder(ADMIN, 50);
    const earned = await db.query<{ order_id: string; store_id: string; points: number }>(
      "select order_id, store_id, points from public.loyalty_points_ledger where kind = 'earn' and order_id = any($1::uuid[])",
      [[a, b, bewe]],
    );
    expect(earned.rows.sort((x, y) => x.points - y.points)).toEqual([
      { order_id: bewe, store_id: BEWE, points: 50 },
      { order_id: a, store_id: lojaA, points: 200 },
    ]);
    expect(await balance(lojaA)).toEqual({ available: 0, pending: 200 });
    expect(await balance(BEWE)).toEqual({ available: 0, pending: 50 });
    expect(await balance(lojaB)).toEqual({ available: 0, pending: 0 });

    // Painel de cada loja vê só os clientes e números dela.
    expect(await db.query("select user_id, earned::int from public.loyalty_customers_summary($1)", [lojaA])).toMatchObject({
      rows: [{ user_id: COMPRADOR, earned: 200 }],
    });
    expect((await db.query("select user_id from public.loyalty_customers_summary($1)", [lojaB])).rows).toEqual([]);
    expect(await one("select issued::int from public.loyalty_program_stats($1)", [lojaA])).toEqual({ issued: 200 });
    expect(
      (await db.query<{ user_id: string }>("select user_id from public.loyalty_customers_summary($1)", [BEWE])).rows.some(
        (r) => r.user_id === COMPRADOR,
      ),
    ).toBe(true);
  });

  it("resgate usa só os pontos da loja do pedido", async () => {
    await db.query(
      "update public.loyalty_points_ledger set available_at = now() - interval '1 minute' where user_id = $1 and kind = 'earn'",
      [COMPRADOR],
    );
    // Na Bewê o comprador tem só 50 (abaixo do mínimo de 100): os 200 da loja A não entram.
    const bewe = await openOrder(ADMIN, 150);
    await expect(one("select * from public.apply_loyalty_redemption($1, $2, 200)", [bewe, COMPRADOR])).rejects.toThrow(
      /LOY_BELOW_MINIMUM/,
    );
    expect(await one("select max_points from public.loyalty_max_redeem($1, 150, $2)", [COMPRADOR, BEWE])).toEqual({
      max_points: 0,
    });
    // Na loja A, usa os 200.
    const a = await openOrder(DONO_A, 150);
    expect(await one("select * from public.apply_loyalty_redemption($1, $2, 200)", [a, COMPRADOR])).toEqual({
      points_used: 200,
      discount: "2.00",
    });
    expect(await one("select store_id from public.loyalty_points_ledger where order_id = $1 and kind = 'redeem'", [a])).toEqual({
      store_id: lojaA,
    });
    expect(await balance(lojaA)).toEqual({ available: 0, pending: 0 });
    expect(await balance(BEWE)).toEqual({ available: 50, pending: 0 });
    // Loja sem Clube no plano não aceita resgate.
    const b = await openOrder(DONO_B, 150);
    await expect(one("select * from public.apply_loyalty_redemption($1, $2, 100)", [b, COMPRADOR])).rejects.toThrow(
      /LOY_DISABLED/,
    );
    // Pedido cancelado devolve os pontos para a loja de origem.
    await db.query("update public.orders set status = 'cancelled' where id = $1", [a]);
    expect(await balance(lojaA)).toEqual({ available: 200, pending: 0 });
  });

  it("ajuste manual e vencimento ficam na loja certa", async () => {
    await expect(
      one("select * from public.admin_adjust_loyalty_points($1, 10, 'bônus', $2, $3)", [ESTRANHO, DONO_A, lojaA]),
    ).rejects.toThrow(/LOY_CUSTOMER_NOT_FOUND/);
    expect(
      await one("select store_id, points from public.admin_adjust_loyalty_points($1, 30, 'bônus', $2, $3)", [
        COMPRADOR,
        DONO_A,
        lojaA,
      ]),
    ).toEqual({ store_id: lojaA, points: 30 });
    expect(await balance(lojaA)).toEqual({ available: 230, pending: 0 });
    expect(await balance(BEWE)).toEqual({ available: 50, pending: 0 });

    await db.query("update public.loyalty_points_ledger set expires_at = now() - interval '1 second' where user_id = $1 and store_id = $2 and remaining > 0", [
      COMPRADOR,
      lojaA,
    ]);
    expect(await balance(lojaA)).toEqual({ available: 0, pending: 0 });
    expect(await one("select store_id, sum(points)::int as pts from public.loyalty_points_ledger where user_id = $1 and kind = 'expire' group by store_id", [
      COMPRADOR,
    ])).toEqual({ store_id: lojaA, pts: -230 });
    expect(await balance(BEWE)).toEqual({ available: 50, pending: 0 });
  });
});

describe("Usuários do painel por loja", () => {
  const BEWE = "00000000-0000-4000-8000-000000000001";
  const DONA = "19191919-1919-4191-8191-191919191919";
  const CLIENTE_DELA = "20202020-2020-4202-8202-202020202020";
  const SO_CADASTRO = "21212121-2121-4212-8212-212121212121";
  let loja: string;

  beforeAll(async () => {
    await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values
      ('${DONA}', 'dona@usuarios.test', '{"full_name":"Dona da Loja"}'),
      ('${CLIENTE_DELA}', 'cliente@usuarios.test', '{}'),
      ('${SO_CADASTRO}', 'cadastro@usuarios.test', '{}')`);
    const [plano] = (await as<{ id: string }>(
      OTHER,
      "insert into public.plans (name, price_monthly, max_products) values ('Plano Usuários', 59.9, 50) returning id",
    )) as [{ id: string }];
    loja = (await as<{ id: string }>(DONA, "select public.create_my_store('Loja Usuários', 'loja-usuarios', $1) as id", [
      plano.id,
    ]))[0]!.id;
    const product = await saveProduct(DONA, "Produto usuários", 30);
    await as(DONA, "select public.set_product_stock($1, 5, true)", [product]);
    await one("select public.create_order($1, gen_random_uuid(), $2::jsonb)", [
      CLIENTE_DELA,
      JSON.stringify([{ product_id: product, qty: 1 }]),
    ]);
  });

  it("lista só a equipe e os clientes da loja", async () => {
    const rows = await db.query<{ user_id: string; full_name: string | null; team_role: string | null }>(
      "select user_id, full_name, team_role from public.store_accounts($1) order by email",
      [loja],
    );
    expect(rows.rows).toEqual([
      { user_id: CLIENTE_DELA, full_name: null, team_role: null },
      { user_id: DONA, full_name: "Dona da Loja", team_role: "owner" },
    ]);
    // Quem só tem cadastro, ou comprou em outra loja, não aparece.
    const bewe = (await db.query<{ user_id: string }>("select user_id from public.store_accounts($1)", [BEWE])).rows.map(
      (r) => r.user_id,
    );
    expect(bewe).toContain(CUSTOMER);
    expect(bewe).not.toContain(DONA);
    expect(bewe).not.toContain(CLIENTE_DELA);
    expect(bewe).not.toContain(SO_CADASTRO);
  });

  it("só o servidor chama a lista de contas", async () => {
    await expect(as(DONA, "select * from public.store_accounts($1)", [loja])).rejects.toThrow(/permission denied/);
    await expect(as("anon", "select * from public.store_accounts($1)", [loja])).rejects.toThrow(/permission denied/);
  });
});

describe("Histórico da Central", () => {
  it("só o super admin lê e grava, e sempre em nome próprio", async () => {
    await db.exec(`insert into public.platform_admins (user_id) values ('${OTHER}') on conflict do nothing`);
    const store = (await one<{ id: string }>("select id from public.stores limit 1"))!.id;
    await as(
      OTHER,
      "insert into public.platform_store_log (store_id, action, detail) values ($1, 'suspendeu', 'teste')",
      [store],
    );
    const rows = await as<{ actor_id: string }>(OTHER, "select actor_id from public.platform_store_log");
    expect(rows.map((r) => r.actor_id)).toContain(OTHER);
    await expect(
      as(OTHER, "insert into public.platform_store_log (store_id, action, actor_id) values ($1, 'x1', $2)", [store, CUSTOMER]),
    ).rejects.toThrow(/row-level security/);
    await expect(
      as(CUSTOMER, "insert into public.platform_store_log (store_id, action) values ($1, 'x1')", [store]),
    ).rejects.toThrow(/row-level security/);
    expect(await as(CUSTOMER, "select * from public.platform_store_log")).toHaveLength(0);
    await expect(as("anon", "select * from public.platform_store_log")).rejects.toThrow(/permission denied/);
  });
});

describe("Pagamento por loja (PR 1)", () => {
  const BEWE = "00000000-0000-4000-8000-000000000001";
  const DONO = "29292929-2929-4292-8292-292929292929";
  let lojaB = "";
  const enc = { c: "Y2lmcmFkbw==", iv: "aXY=", tag: "dGFn" };
  const connect = (store: string, provider = "infinitepay") =>
    one<{ id: string }>(
      `select public.store_payment_connect($1, $2, 'production', gen_random_uuid(), '$tag', 'a3f9',
         $3, $4, $5, 1, $6) as id`,
      [store, provider, enc.c, enc.iv, enc.tag, DONO],
    ).then((r) => r!.id);
  const order = (store: string, provider: string | null, connection: string | null = null) =>
    one<{ id: string }>(
      `insert into public.orders (store_id, user_id, idempotency_key, total, provider, payment_connection_id)
       values ($1, $2, gen_random_uuid(), 10, $3, $4) returning id`,
      [store, CUSTOMER, provider, connection],
    ).then((r) => r!.id);

  beforeAll(async () => {
    await db.exec(`insert into auth.users (id, email) values ('${DONO}', 'dono-pagamento@x.test')`);
    lojaB = (await one<{ id: string }>(
      "insert into public.stores (slug, name) values ('loja-pagamento', 'Loja Pagamento') returning id",
    ))!.id;
  });

  it("cliente logado e visitante não leem conexões, formas nem histórico", async () => {
    for (const table of ["store_payment_connections", "store_payment_methods", "store_payment_audit"]) {
      await expect(as(CUSTOMER, `select * from public.${table}`), table).rejects.toThrow(/permission denied/);
      await expect(as("anon", `select * from public.${table}`), table).rejects.toThrow(/permission denied/);
      await expect(as(ADMIN, `select * from public.${table}`), table).rejects.toThrow(/permission denied/);
    }
    // As funções de conectar/migrar também são só do servidor.
    await expect(
      as(ADMIN, "select public.store_payment_disconnect($1, gen_random_uuid(), $2)", [BEWE, ADMIN]),
    ).rejects.toThrow(/permission denied/);
  });

  it("a forma de pagamento não aceita conexão de outra loja (garantia do banco)", async () => {
    const daB = await connect(lojaB);
    await expect(
      db.query("insert into public.store_payment_methods (store_id, method, connection_id) values ($1, 'pix', $2)", [
        BEWE,
        daB,
      ]),
    ).rejects.toThrow(/store_payment_methods_same_store/);
    await expect(
      db.query("select public.store_payment_set_method($1, 'pix', $2, $3)", [BEWE, daB, DONO]),
    ).rejects.toThrow(/PAYMENT_CONNECTION_NOT_ACTIVE/);
    // Pedido também não aponta para conexão de outra loja nem de outro provedor.
    await expect(order(BEWE, "infinitepay", daB)).rejects.toThrow(/orders_payment_connection_scope/);
    await expect(order(lojaB, "pagarme", daB)).rejects.toThrow(/orders_payment_connection_scope/);
    expect(await order(lojaB, "infinitepay", daB)).toBeTruthy();
  });

  it("migração da Bewê: liga pedidos antigos e rodar duas vezes não duplica nem troca", async () => {
    const antigo = await order(BEWE, "infinitepay");
    const outraLoja = await order(lojaB, "infinitepay");
    const migrate = (id: string) =>
      one<{ r: { outcome: string; orders_linked?: number } }>(
        `select public.store_payment_migrate_legacy($1, 'infinitepay', 'production', $2, '$bewe', 'zz99',
           $3, $4, $5, 1, array['pix','credit_card'], $6) as r`,
        [BEWE, id, enc.c, enc.iv, enc.tag, ADMIN],
      ).then((x) => x!.r);
    const first = "41414141-4141-4141-8141-414141414141";
    expect(await migrate(first)).toMatchObject({ outcome: "migrated" });
    expect(await one("select payment_connection_id from public.orders where id = $1", [antigo])).toEqual({
      payment_connection_id: first,
    });
    // Pedido de outra loja não é tocado.
    expect(await one("select payment_connection_id from public.orders where id = $1", [outraLoja])).toEqual({
      payment_connection_id: null,
    });
    expect(await migrate("42424242-4242-4242-8242-424242424242")).toMatchObject({
      outcome: "already_exists",
      connection_id: first,
    });
    expect(
      await one("select count(*)::int as n from public.store_payment_connections where store_id = $1", [BEWE]),
    ).toEqual({ n: 1 });
    expect(
      (await db.query("select method from public.store_payment_methods where store_id = $1 order by method", [BEWE]))
        .rows,
    ).toEqual([{ method: "credit_card" }, { method: "pix" }]);
    expect(
      await one(
        "select action, actor_id from public.store_payment_audit where store_id = $1 and action = 'migrated'",
        [BEWE],
      ),
    ).toEqual({ action: "migrated", actor_id: ADMIN });
  });

  it("trocar a credencial cria conexão nova, move as formas e o pedido pendente fica com a antiga", async () => {
    const velha = (await one<{ id: string }>(
      "select id from public.store_payment_connections where store_id = $1 and status = 'active'",
      [BEWE],
    ))!.id;
    const pendente = await order(BEWE, "infinitepay", velha);
    const nova = await connect(BEWE);
    expect(await one("select status, replaced_by from public.store_payment_connections where id = $1", [velha])).toEqual(
      { status: "replaced", replaced_by: nova },
    );
    expect(
      await one("select count(*)::int as n from public.store_payment_methods where connection_id = $1", [nova]),
    ).toEqual({ n: 2 });
    expect(await one("select payment_connection_id from public.orders where id = $1", [pendente])).toEqual({
      payment_connection_id: velha,
    });
    // Rodar a migração depois da troca também não mexe em nada.
    const again = await one<{ r: { outcome: string } }>(
      `select public.store_payment_migrate_legacy($1, 'infinitepay', 'production', gen_random_uuid(), '', '',
         'x', 'x', 'x', 1, array['pix'], $2) as r`,
      [BEWE, ADMIN],
    );
    expect(again!.r.outcome).toBe("already_exists");
    expect(
      await one("select id from public.store_payment_connections where store_id = $1 and status = 'active'", [BEWE]),
    ).toEqual({ id: nova });
  });

  it("desconectar tira as formas de pagamento e registra quem fez", async () => {
    const ativa = await connect(lojaB, "mercadopago");
    await db.query("select public.store_payment_set_method($1, 'credit_card', $2, $3)", [lojaB, ativa, DONO]);
    expect(await one("select public.store_payment_disconnect($1, $2, $3) as ok", [lojaB, ativa, DONO])).toEqual({
      ok: true,
    });
    expect(await one("select status, status_changed_by from public.store_payment_connections where id = $1", [ativa])).toEqual(
      { status: "disconnected", status_changed_by: DONO },
    );
    expect(
      await one("select count(*)::int as n from public.store_payment_methods where connection_id = $1", [ativa]),
    ).toEqual({ n: 0 });
    // De outra loja, não desconecta.
    const daB = (await one<{ id: string }>(
      "select id from public.store_payment_connections where store_id = $1 and provider = 'infinitepay' and status = 'active'",
      [lojaB],
    ))!.id;
    expect(await one("select public.store_payment_disconnect($1, $2, $3) as ok", [BEWE, daB, DONO])).toEqual({
      ok: false,
    });
  });
});

describe("Mercado Pago: renovação de token", () => {
  it("só o servidor troca a credencial ou registra revogação", async () => {
    await expect(
      as(ADMIN, "select public.store_payment_update_credentials(gen_random_uuid(), gen_random_uuid(), 'a', 'b', 'c', 1)"),
    ).rejects.toThrow(/permission denied/);
    await expect(as(ADMIN, "select public.store_payment_revoked(gen_random_uuid(), gen_random_uuid())")).rejects.toThrow(
      /permission denied/,
    );
  });
  it("a loja pode guardar a conexão com o C6; provedor desconhecido continua recusado", async () => {
    const BEWE = "00000000-0000-4000-8000-000000000001";
    const id = (await one<{ id: string }>(
      `select public.store_payment_connect($1, 'c6', 'test', gen_random_uuid(), 'C6 Bank (Pix)', '3456',
         'x', 'y', 'z', 1, null) as id`,
      [BEWE],
    ))!.id;
    expect(await one("select provider from public.store_payment_connections where id = $1", [id])).toEqual({
      provider: "c6",
    });
    await expect(
      one(
        `select public.store_payment_connect($1, 'banco_x', 'test', gen_random_uuid(), '', '', 'x', 'y', 'z', 1, null)`,
        [BEWE],
      ),
    ).rejects.toThrow(/store_payment_connections_provider/);
  });
  it("troca a credencial da mesma conexão e revogar desliga e tira as formas", async () => {
    const BEWE = "00000000-0000-4000-8000-000000000001";
    const id = (await one<{ id: string }>(
      `select public.store_payment_connect($1, 'mercadopago', 'production', gen_random_uuid(), 'mp', '',
         'x', 'y', 'z', 1, null, 'oauth') as id`,
      [BEWE],
    ))!.id;
    await db.query("select public.store_payment_set_method($1, 'boleto', $2, null)", [BEWE, id]);
    expect(
      await one("select public.store_payment_update_credentials($1, $2, 'novo', 'iv2', 'tag2', 1) as ok", [BEWE, id]),
    ).toEqual({ ok: true });
    expect(await one("select credentials_ciphertext from public.store_payment_connections where id = $1", [id])).toEqual({
      credentials_ciphertext: "novo",
    });
    expect(await one("select public.store_payment_revoked($1, $2) as ok", [BEWE, id])).toEqual({ ok: true });
    expect(await one("select status from public.store_payment_connections where id = $1", [id])).toEqual({
      status: "disconnected",
    });
    expect(
      await one("select count(*)::int as n from public.store_payment_methods where connection_id = $1", [id]),
    ).toEqual({ n: 0 });
  });
});

describe("Entregas por loja (PR Entregas 1)", () => {
  const BEWE = "00000000-0000-4000-8000-000000000001";
  let lojaB = "";
  let lojaC = "";
  const zone = (name: string, start: string, end: string, active = true) => ({
    name,
    cep_start: start,
    cep_end: end,
    price: 10,
    delivery_mode: "next_day",
    weekdays: [1, 2, 3, 4, 5],
    active,
  });
  const saveLocal = (store: string, zones: object[]) =>
    one<{ id: string }>(
      "select public.store_shipping_save_local($1, true, 'Motoboy', 0, null, $2::jsonb, null) as id",
      [store, JSON.stringify(zones)],
    ).then((r) => r!.id);

  beforeAll(async () => {
    lojaB = (await one<{ id: string }>(
      "insert into public.stores (slug, name) values ('loja-entrega-b', 'Entrega B') returning id",
    ))!.id;
    lojaC = (await one<{ id: string }>(
      "insert into public.stores (slug, name) values ('loja-entrega-c', 'Entrega C') returning id",
    ))!.id;
  });

  it("cliente logado e visitante não leem nem gravam entregas", async () => {
    for (const table of [
      "store_shipping_settings",
      "store_shipping_methods",
      "store_delivery_zones",
      "store_shipping_audit",
      "shipping_quote_cache",
    ]) {
      await expect(as(CUSTOMER, `select * from public.${table}`), table).rejects.toThrow(/permission denied/);
      await expect(as("anon", `select * from public.${table}`), table).rejects.toThrow(/permission denied/);
    }
    await expect(
      as(CUSTOMER, "select public.store_shipping_save_local($1, true, 'x', 0, null, '[]'::jsonb, null)", [lojaB]),
    ).rejects.toThrow(/permission denied/);
  });

  it("zonas ativas sobrepostas na mesma loja são recusadas; em lojas diferentes, não", async () => {
    await saveLocal(lojaB, [zone("Centro", "88300000", "88309999"), zone("Norte", "88310000", "88319999")]);
    await expect(
      saveLocal(lojaB, [zone("Centro", "88300000", "88309999"), zone("Pega", "88305000", "88312000")]),
    ).rejects.toThrow(/DELIVERY_ZONE_OVERLAP/);
    // Nada mudou: as duas zonas antigas continuam.
    expect((await one<{ n: number }>("select count(*)::int n from public.store_delivery_zones where store_id = $1", [lojaB]))!.n).toBe(2);
    // Zona desativada pode cobrir a mesma faixa.
    await saveLocal(lojaB, [zone("Centro", "88300000", "88309999"), zone("Velha", "88300000", "88309999", false)]);
    // Outra loja usa a mesma faixa sem problema.
    await saveLocal(lojaC, [zone("Centro C", "88300000", "88309999")]);
  });

  it("zona não pode apontar para método de outra loja", async () => {
    const methodB = (await one<{ id: string }>(
      "select id from public.store_shipping_methods where store_id = $1 and kind = 'local_delivery'",
      [lojaB],
    ))!.id;
    await expect(
      one(
        `insert into public.store_delivery_zones (store_id, method_id, name, cep_start, cep_end, price, delivery_mode)
         values ($1, $2, 'Intrusa', '01000000', '01099999', 5, 'same_day')`,
        [lojaC, methodB],
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it("retirada: pedido novo sem CPF/placa vale; pedido antigo com os três continua valendo", async () => {
    const novo = await one<{ id: string }>(
      `insert into public.orders (store_id, user_id, idempotency_key, total, shipping_provider, pickup_contact_name)
       values ($1, $2, gen_random_uuid(), 10, 'pickup', 'Maria') returning id`,
      [lojaB, CUSTOMER],
    );
    expect(novo!.id).toBeTruthy();
    const antigo = await one<{ id: string }>(
      `insert into public.orders (store_id, user_id, idempotency_key, total, shipping_provider,
         pickup_contact_name, pickup_contact_cpf, pickup_vehicle_plate)
       values ($1, $2, gen_random_uuid(), 10, 'pickup', 'João', '12345678901', 'ABC1D23') returning id`,
      [BEWE, CUSTOMER],
    );
    expect(antigo!.id).toBeTruthy();
    await expect(
      one(
        `insert into public.orders (store_id, user_id, idempotency_key, total, shipping_provider, pickup_contact_cpf)
         values ($1, $2, gen_random_uuid(), 10, 'pickup', '12345678901')`,
        [lojaB, CUSTOMER],
      ),
    ).rejects.toThrow(/orders_pickup_authorization_complete/);
    await expect(
      one(
        `insert into public.orders (store_id, user_id, idempotency_key, total, shipping_provider,
           pickup_contact_name, pickup_vehicle_plate)
         values ($1, $2, gen_random_uuid(), 10, 'pickup', 'Ana', 'placa!')`,
        [lojaB, CUSTOMER],
      ),
    ).rejects.toThrow(/orders_pickup_authorization_complete/);
  });

  it("limite de cotações por chave", async () => {
    const results: boolean[] = [];
    for (let i = 0; i < 4; i++)
      results.push(
        (await one<{ ok: boolean }>("select public.shipping_quote_allow('t:1', 3, 60) as ok"))!.ok,
      );
    expect(results).toEqual([true, true, true, false]);
  });
});

describe("Entregas: ninguém logado altera a configuração de outra loja", () => {
  it("cliente e admin de outra loja não gravam configuração, método nem zona", async () => {
    const BEWE = "00000000-0000-4000-8000-000000000001";
    for (const who of [CUSTOMER, OTHER, ADMIN]) {
      await expect(
        as(who, "insert into public.store_shipping_settings (store_id, origin_cep) values ($1, '01001000')", [BEWE]),
      ).rejects.toThrow(/permission denied/);
      await expect(
        as(who, "update public.store_shipping_methods set enabled = false where store_id = $1", [BEWE]),
      ).rejects.toThrow(/permission denied/);
      await expect(
        as(who, "delete from public.store_delivery_zones where store_id = $1", [BEWE]),
      ).rejects.toThrow(/permission denied/);
    }
  });
});

describe("Comparação de produtos por plano e liberações por loja", () => {
  const BEWE = "00000000-0000-4000-8000-000000000001";
  let essencial = "";
  let vendaMais = "";
  let loja = "";
  const features = (store: string) =>
    as<{ comparison: boolean; loyalty: boolean; templates: boolean }>(
      "anon",
      "select comparison, loyalty, templates from public.store_features($1)",
      [store],
    ).then((r) => r[0]!);

  beforeAll(async () => {
    essencial = (await one<{ id: string }>(
      "insert into public.plans (name, price_monthly, allow_comparison) values ('Essencial Comp T', 59.9, false) returning id",
    ))!.id;
    vendaMais = (await one<{ id: string }>(
      "insert into public.plans (name, price_monthly, allow_comparison, allow_templates, allow_loyalty) values ('Venda+ Comp T', 139, true, true, true) returning id",
    ))!.id;
    loja = (await one<{ id: string }>(
      "insert into public.stores (slug, name) values ('loja-comparar', 'Loja Comparar') returning id",
    ))!.id;
    await db.query(
      "insert into public.store_subscriptions (store_id, plan_id) values ($1, $2) on conflict (store_id) do update set plan_id = excluded.plan_id",
      [loja, essencial],
    );
  });

  it("Essencial sem liberação não tem comparação", async () => {
    expect((await features(loja)).comparison).toBe(false);
  });

  it("Venda+ tem comparação", async () => {
    await db.query("update public.store_subscriptions set plan_id = $1 where store_id = $2", [vendaMais, loja]);
    expect((await features(loja)).comparison).toBe(true);
  });

  it("loja que desce de plano perde o acesso sem perder produtos nem configurações", async () => {
    await db.query("update public.store_subscriptions set plan_id = $1 where store_id = $2", [vendaMais, loja]);
    await db.query(
      "insert into public.products (store_id, name, slug, status) values ($1, 'Produto guardado', 'produto-guardado-comp', 'draft')",
      [loja],
    ).catch(() => undefined);
    const antes = (await one<{ n: number }>("select count(*)::int n from public.products where store_id = $1", [loja]))!.n;
    await db.query("update public.store_subscriptions set plan_id = $1 where store_id = $2", [essencial, loja]);
    expect((await features(loja)).comparison).toBe(false);
    expect((await one<{ n: number }>("select count(*)::int n from public.products where store_id = $1", [loja]))!.n).toBe(antes);
  });

  it("Essencial com liberação explícita tem comparação; revogar tira; vencida não vale", async () => {
    await db.query("update public.store_subscriptions set plan_id = $1 where store_id = $2", [essencial, loja]);
    const { id } = (await as<{ id: string }>(
      OTHER,
      "select public.platform_grant_feature($1, 'comparison', 'Teste de liberação') as id",
      [loja],
    ))[0]!;
    const g = await one<{ granted_by: string; reason: string }>(
      "select granted_by, reason from public.store_feature_grants where id = $1",
      [id],
    );
    expect(g).toMatchObject({ granted_by: OTHER, reason: "Teste de liberação" });
    expect((await features(loja)).comparison).toBe(true);
    await as(OTHER, "select public.platform_revoke_feature($1)", [id]);
    expect((await features(loja)).comparison).toBe(false);
    // A revogação fica no histórico.
    expect((await one<{ revoked_by: string }>("select revoked_by from public.store_feature_grants where id = $1", [id]))!.revoked_by).toBe(OTHER);
    await db.query(
      "insert into public.store_feature_grants (store_id, feature, reason, granted_at, expires_at) values ($1, 'comparison', 'vencida', now() - interval '2 days', now() - interval '1 day')",
      [loja],
    );
    expect((await features(loja)).comparison).toBe(false);
    // Apagar: só revogada ou vencida, só o super admin.
    const active = (await as<{ id: string }>(OTHER, "select public.platform_grant_feature($1, 'comparison', 'Ativa') as id", [loja]))[0]!.id;
    await expect(as(OTHER, "select public.platform_delete_feature_grant($1)", [active])).rejects.toThrow(/revogada ou vencida/);
    await expect(as(ADMIN, "select public.platform_delete_feature_grant($1)", [id])).rejects.toThrow(/administrador da plataforma/);
    await as(OTHER, "select public.platform_delete_feature_grant($1)", [id]);
    expect(await one("select id from public.store_feature_grants where id = $1", [id])).toBeUndefined();
    await as(OTHER, "select public.platform_revoke_feature($1)", [active]);
  });

  it("só o super admin libera; lojista e cliente não leem nem liberam", async () => {
    for (const who of [CUSTOMER, ADMIN]) {
      await expect(
        as(who, "select public.platform_grant_feature($1, 'comparison', 'pirata')", [loja]),
      ).rejects.toThrow(/administrador da plataforma/);
      expect(await as(who, "select * from public.store_feature_grants")).toEqual([]);
    }
  });

  it("a Bewê tem comparação e Clube por liberação registrada, não por exceção", async () => {
    const grants = await db.query<{ feature: string; reason: string }>(
      "select feature, reason from public.store_feature_grants where store_id = $1 and revoked_at is null order by feature",
      [BEWE],
    );
    expect(grants.rows.map((r) => r.feature)).toEqual(["comparison", "loyalty"]);
    // Revogando, a Bewê segue a regra do plano dela como qualquer loja.
    await db.query("update public.store_feature_grants set revoked_at = now() where store_id = $1 and feature = 'comparison'", [BEWE]);
    const plan = await one<{ allow_comparison: boolean | null }>(
      "select p.allow_comparison from public.store_subscriptions s left join public.plans p on p.id = s.plan_id where s.store_id = $1",
      [BEWE],
    );
    expect((await features(BEWE)).comparison).toBe(plan?.allow_comparison === true);
    await db.query(
      "update public.store_feature_grants set revoked_at = null where store_id = $1 and feature = 'comparison' and reason like 'Loja vitrine%'",
      [BEWE],
    );
  });
});

describe("loja pelo endereço, sem loja padrão", () => {
  const BEWE = "00000000-0000-4000-8000-000000000001";
  const store = async (host: string) =>
    (await one<{ id: string | null }>("select public.storefront_store_id($1) as id", [host]))!.id;
  it("bewe.shopconect.com.br abre a Bewê pelo slug", async () => {
    expect(await store("bewe.shopconect.com.br")).toBe(BEWE);
  });
  it("domínio desconhecido, prévia da Vercel e endereço vazio não abrem loja nenhuma", async () => {
    for (const h of [
      "dominio-desconhecido.com",
      "shop-conect-git-x-studio.vercel.app",
      "naoexiste.shopconect.com.br",
      "",
    ])
      expect(await store(h)).toBeNull();
  });
  it("vendas recentes sem loja não mostram as da Bewê", async () => {
    const rows = await db.query("select * from public.get_storefront_recent_sales(null)");
    expect(rows.rows).toEqual([]);
  });
});

describe("Central 1: motivo gravado, histórico, eventos da Stone e adiamentos", () => {
  let plano = "";
  let loja = "";
  beforeAll(async () => {
    plano = (await one<{ id: string }>(
      "insert into public.plans (name, price_monthly) values ('Plano Central T', 100) returning id",
    ))!.id;
    loja = (await one<{ id: string }>(
      "insert into public.stores (slug, name) values ('loja-fila-atencao', 'Loja Fila Central') returning id",
    ))!.id;
    await db.query(
      "insert into public.store_subscriptions (store_id, plan_id, status) values ($1, $2, 'trialing') on conflict (store_id) do update set plan_id = excluded.plan_id, status = excluded.status, contracted_price = null",
      [loja, plano],
    );
  });

  it("a Bewê é loja interna; as outras não", async () => {
    const r = await db.query<{ internal: boolean }>(
      "select internal from public.stores where id in ($1, $2) order by internal",
      [loja, "00000000-0000-4000-8000-000000000001"],
    );
    expect(r.rows.map((x) => x.internal)).toEqual([false, true]);
  });

  it("valor contratado: guardado ao assinar e mantido se o preço do plano mudar", async () => {
    await db.query("update public.plans set price_monthly = 150 where id = $1", [plano]);
    const s = await one<{ contracted_price: string }>(
      "select contracted_price from public.store_subscriptions where store_id = $1",
      [loja],
    );
    expect(Number(s!.contracted_price)).toBe(100);
  });

  it("suspender exige motivo e grava motivo, origem, quem e quando; histórico registra", async () => {
    await expect(
      as(OTHER, "select public.platform_set_store_status($1, 'suspended')", [loja]),
    ).rejects.toThrow(/motivo/);
    await expect(
      as(ADMIN, "select public.platform_set_store_status($1, 'suspended', 'manual')", [loja]),
    ).rejects.toThrow(/restrito/);
    await as(OTHER, "select public.platform_set_store_status($1, 'suspended', 'trial_ended', 'sem resposta')", [loja]);
    const s = await one<{ suspension_reason: string; suspension_source: string; suspended_by: string; suspended_at: string | null }>(
      "select suspension_reason, suspension_source, suspended_by, suspended_at from public.stores where id = $1",
      [loja],
    );
    expect(s).toMatchObject({ suspension_reason: "trial_ended", suspension_source: "manual", suspended_by: OTHER });
    expect(s!.suspended_at).not.toBeNull();
    const h = await one<{ from_status: string; to_status: string; reason: string; source: string; actor_id: string }>(
      "select from_status, to_status, reason, source, actor_id from public.store_status_history where store_id = $1 and scope = 'store' order by id desc limit 1",
      [loja],
    );
    expect(h).toMatchObject({ from_status: "active", to_status: "suspended", reason: "trial_ended", source: "manual", actor_id: OTHER });
    await as(OTHER, "select public.platform_set_store_status($1, 'active')", [loja]);
    const back = await one<{ suspension_reason: string | null }>(
      "select suspension_reason from public.stores where id = $1",
      [loja],
    );
    expect(back!.suspension_reason).toBeNull();
  });

  it("histórico da assinatura começa no estado atual e registra a mudança com a origem", async () => {
    const base = await one<{ n: number }>(
      "select count(*)::int as n from public.store_status_history where source = 'baseline'",
    );
    expect(base!.n).toBeGreaterThan(0);
    await db.query(
      "update public.store_subscriptions set status = 'active', last_change_source = 'webhook' where store_id = $1",
      [loja],
    );
    const h = await one<{ from_status: string; to_status: string; source: string }>(
      "select from_status, to_status, source from public.store_status_history where store_id = $1 and scope = 'subscription' order by id desc limit 1",
      [loja],
    );
    expect(h).toEqual({ from_status: "trialing", to_status: "active", source: "webhook" });
  });

  it("evento da Stone guardado uma vez só e nunca alterado", async () => {
    const ins = "insert into public.billing_event_log (event_id, stage, type, amount_cents) values ('hook_1', 'received', 'charge.paid', 10000) on conflict do nothing";
    await db.query(ins);
    await db.query(ins);
    const n = await one<{ n: number }>(
      "select count(*)::int as n from public.billing_event_log where event_id = 'hook_1'",
    );
    expect(n!.n).toBe(1);
    await expect(db.query("update public.billing_event_log set type = 'x' where event_id = 'hook_1'")).rejects.toThrow(
      /somente inclusão/,
    );
    await expect(db.query("delete from public.billing_event_log where event_id = 'hook_1'")).rejects.toThrow(
      /somente inclusão/,
    );
    await expect(as(ADMIN, "select * from public.billing_event_log")).resolves.toEqual([]);
  });

  it("adiamento: só o super admin cria, com motivo; lojista não vê", async () => {
    await as(OTHER, "insert into public.central_attention_snoozes (store_id, kind, reason, until) values ($1, 'no_products', 'Lojista avisou', now() + interval '3 days')", [loja]);
    const mine = await as<{ created_by: string }>(OTHER, "select created_by from public.central_attention_snoozes");
    expect(mine[0]!.created_by).toBe(OTHER);
    await expect(as(ADMIN, "select * from public.central_attention_snoozes")).resolves.toEqual([]);
    await expect(
      as(ADMIN, "insert into public.central_attention_snoozes (store_id, kind, reason, until) values ($1, 'x1', 'abc', now())", [loja]),
    ).rejects.toThrow();
  });

  it("visão da Central traz interna, motivo, valor contratado e conexões", async () => {
    const rows = await as<{ id: string; internal: boolean; contracted_price: string; has_payment: boolean; has_shipping: boolean }>(
      OTHER,
      "select id, internal, contracted_price, has_payment, has_shipping from public.platform_stores_overview()",
    );
    const r = rows.find((x) => x.id === loja)!;
    expect(r).toMatchObject({ internal: false, has_payment: false, has_shipping: false });
    expect(Number(r.contracted_price)).toBe(100);
  });
});

describe("suporte por webchat no painel", () => {
  const BEWE = "00000000-0000-4000-8000-000000000001";
  beforeAll(async () => {
    await db.exec(`insert into public.platform_admins (user_id) values ('${OTHER}') on conflict do nothing`);
  });

  it("matriz de planos: suporte com IA nos dois, humano só no Venda+", async () => {
    const rows = await db.query<{ name: string; support_ai: boolean; support_human_chat: boolean }>(
      "select name, support_ai, support_human_chat from public.plans where name in ('Essencial', 'Venda+') order by price_monthly",
    );
    for (const r of rows.rows) expect(r.support_ai).toBe(true);
    const venda = rows.rows.find((r) => r.name === "Venda+");
    const essencial = rows.rows.find((r) => r.name === "Essencial");
    if (venda) expect(venda.support_human_chat).toBe(true);
    if (essencial) expect(essencial.support_human_chat).toBe(false);
  });

  it("liberação de atendente por loja registra quem, quando, motivo e validade", async () => {
    const { id } = (await as<{ id: string }>(
      OTHER,
      "select public.platform_grant_feature($1, 'support_human_chat', 'Cliente em implantação', now() + interval '30 days') as id",
      [BEWE],
    ))[0]!;
    const g = await one<{ granted_by: string; reason: string; expires_at: string | null; granted_at: string }>(
      "select granted_by, reason, expires_at, granted_at from public.store_feature_grants where id = $1",
      [id],
    );
    expect(g).toMatchObject({ granted_by: OTHER, reason: "Cliente em implantação" });
    expect(g!.expires_at).not.toBeNull();
    expect((await one<{ ok: boolean }>("select public.store_feature_granted($1, 'support_human_chat') ok", [BEWE]))!.ok).toBe(true);
    await as(OTHER, "select public.platform_revoke_feature($1)", [id]);
    expect((await one<{ ok: boolean }>("select public.store_feature_granted($1, 'support_human_chat') ok", [BEWE]))!.ok).toBe(false);
  });

  it("configuração do chat: uma linha, começa desligada e em teste, só o super admin lê", async () => {
    const row = await one<{ enabled: boolean; test_mode: boolean; connection_status: string }>(
      "select enabled, test_mode, connection_status from public.support_chat_settings",
    );
    expect(row).toEqual({ enabled: false, test_mode: true, connection_status: "unverified" });
    await expect(db.query("insert into public.support_chat_settings (id) values (false)")).rejects.toThrow();
    await expect(
      db.query("update public.support_chat_settings set widget_public_key = '<script src=x>'"),
    ).rejects.toThrow();
    for (const who of [CUSTOMER, ADMIN]) expect(await as(who, "select * from public.support_chat_settings")).toEqual([]);
    expect(await as(OTHER, "select enabled from public.support_chat_settings")).toEqual([{ enabled: false }]);
    await expect(as(OTHER, "update public.support_chat_settings set enabled = true")).rejects.toThrow();
  });
});

describe("campanhas no painel", () => {
  const BEWE = "00000000-0000-4000-8000-000000000001";
  let plan = "";
  beforeAll(async () => {
    await db.exec(`insert into public.platform_admins (user_id) values ('${OTHER}') on conflict do nothing`);
    plan = (await one<{ id: string }>("select id from public.plans order by price_monthly limit 1"))!.id;
  });

  it("publicada só completa (texto alternativo, imagem, público e período)", async () => {
    await expect(db.query("insert into public.panel_campaigns (status, title) values ('published', 'x')")).rejects.toThrow(/panel_campaigns_complete/);
    const ok = await one<{ id: string }>(
      `insert into public.panel_campaigns (status, title, body, cta_label, link, image_url, image_alt, plan_ids, store_statuses, starts_at, ends_at)
       values ('published', 'T', 'B', 'C', '/admin/plano', 'https://x/i.webp', 'Alt', array[$1::uuid], '{ativa}', now(), now() + interval '1 day') returning id`,
      [plan],
    );
    expect(ok!.id).toBeTruthy();
    await expect(db.query("update public.panel_campaigns set image_alt = '' where id = $1", [ok!.id])).rejects.toThrow(/panel_campaigns_complete/);
    await expect(db.query("insert into public.panel_campaigns (store_statuses) values ('{atrasada}')")).rejects.toThrow(/panel_campaigns_statuses/);
  });

  it("fechamento único por loja e campanha", async () => {
    const c = (await one<{ id: string }>("insert into public.panel_campaigns (title) values ('rascunho') returning id"))!.id;
    await db.query("insert into public.panel_campaign_events (campaign_id, store_id, kind) values ($1, $2, 'dismiss')", [c, BEWE]);
    await expect(db.query("insert into public.panel_campaign_events (campaign_id, store_id, kind) values ($1, $2, 'dismiss')", [c, BEWE])).rejects.toThrow();
    await db.query("insert into public.panel_campaign_events (campaign_id, store_id, kind) values ($1, $2, 'impression'), ($1, $2, 'impression')", [c, BEWE]);
  });

  it("lojista e cliente não leem nem gravam; super admin só lê", async () => {
    for (const who of [ADMIN, CUSTOMER]) {
      expect(await as(who, "select * from public.panel_campaigns")).toEqual([]);
      expect(await as(who, "select * from public.panel_campaign_events")).toEqual([]);
      await expect(as(who, "insert into public.panel_campaigns (title) values ('pirata')")).rejects.toThrow();
    }
    expect((await as(OTHER, "select id from public.panel_campaigns")).length).toBeGreaterThan(0);
    await expect(as(OTHER, "update public.panel_campaigns set title = 'x'")).rejects.toThrow();
  });
});

describe("lojista escolhe o plano no painel", () => {
  const DONO = "7a7a7a7a-7a7a-47a7-87a7-7a7a7a7a7a7a";
  const ESTRANHO = "7b7b7b7b-7b7b-47b7-87b7-7b7b7b7b7b7b";

  it("troca antes de assinar; com assinatura no cartão, cortesia ou plano inativo, não", async () => {
    await db.exec(
      `insert into auth.users (id, email) values ('${DONO}', 'escolhe@x.test'), ('${ESTRANHO}', 'estranho-plano@x.test')`,
    );
    const [a] = (await db.query<{ id: string }>("insert into public.plans (name, price_monthly, max_products) values ('Plano A T', 59.9, 60) returning id")).rows as [{ id: string }];
    const [b] = (await db.query<{ id: string }>("insert into public.plans (name, price_monthly, max_products) values ('Plano B T', 139, 150) returning id")).rows as [{ id: string }];
    const [velho] = (await db.query<{ id: string }>("insert into public.plans (name, price_monthly, is_active) values ('Velho T', 10, false) returning id")).rows as [{ id: string }];
    const [{ id: store }] = (await as<{ id: string }>(
      DONO,
      "select public.create_my_store('Loja Escolhe', 'loja-escolhe', $1) as id",
      [a.id],
    )) as [{ id: string }];
    const planOf = async () =>
      (await one<{ plan_id: string }>("select plan_id from public.store_subscriptions where store_id = $1", [store]))!
        .plan_id;

    await as(DONO, "select public.choose_my_store_plan($1)", [b.id]);
    expect(await planOf()).toBe(b.id);
    await expect(as(DONO, "select public.choose_my_store_plan($1)", [velho.id])).rejects.toThrow(/não encontrado/);
    await expect(as(ESTRANHO, "select public.choose_my_store_plan($1)", [a.id])).rejects.toThrow(/equipe da loja/);
    // Lojista não muda o plano direto na tabela.
    await as(DONO, "update public.store_subscriptions set plan_id = $1 where store_id = $2", [a.id, store]);
    expect(await planOf()).toBe(b.id);

    await db.query(
      "update public.store_subscriptions set pagarme_subscription_id = 'sub_x', status = 'active' where store_id = $1",
      [store],
    );
    await expect(as(DONO, "select public.choose_my_store_plan($1)", [a.id])).rejects.toThrow(/já está ativa/);
    await db.query(
      "update public.store_subscriptions set pagarme_subscription_id = null, status = 'courtesy' where store_id = $1",
      [store],
    );
    await expect(as(DONO, "select public.choose_my_store_plan($1)", [a.id])).rejects.toThrow(/cortesia/);
    expect(await planOf()).toBe(b.id);
  });
});

type PartnerDash = {
  code: string;
  stores: { name: string }[];
  months: { paid_cents: number; commission_cents: number }[];
};
type PartnerRow = {
  code: string;
  stores: { by_link: boolean }[];
  total_commission_cents: number;
};

describe("parceiros de vendas", () => {
  const PARCEIRO = "8a8a8a8a-8a8a-4a8a-8a8a-8a8a8a8a8a8a";
  const LOJISTA_P = "8b8b8b8b-8b8b-4b8b-8b8b-8b8b8b8b8b8b";
  const LOJISTA_Q = "8c8c8c8c-8c8c-4c8c-8c8c-8c8c8c8c8c8c";
  let plan: string;
  let partner: string;
  let loja: string;

  beforeAll(async () => {
    await db.exec(`insert into auth.users (id, email) values
      ('${PARCEIRO}', 'parceiro@teste.test'), ('${LOJISTA_P}', 'lp@teste.test'), ('${LOJISTA_Q}', 'lq@teste.test')`);
    plan = (await one<{ id: string }>(
      "insert into public.plans (name, price_monthly, trial_days, is_active) values ('Plano Parceiro', 59.9, 0, true) returning id",
    ))!.id;
    partner = (await one<{ id: string }>(
      `insert into public.partners (user_id, name, email, code, commission_pct)
       values ('${PARCEIRO}', 'João Parceiro', 'parceiro@teste.test', 'joao', 20) returning id`,
    ))!.id;
  });

  it("loja criada pelo link fica ligada ao parceiro; código errado é ignorado", async () => {
    loja = (await as<{ id: string }>(
      LOJISTA_P,
      "select public.create_my_store('Loja Indicada', 'loja-indicada', $1, false, null, ' JOAO ') as id",
      [plan],
    ))[0]!.id;
    expect(await one("select partner_id from public.store_partner_links where store_id = $1", [loja])).toEqual({
      partner_id: partner,
    });
    const outra = (await as<{ id: string }>(
      LOJISTA_Q,
      "select public.create_my_store('Loja Sem Parceiro', 'loja-sem-parceiro', $1, false, null, 'nao-existe') as id",
      [plan],
    ))[0]!.id;
    expect(await one("select count(*)::int as n from public.store_partner_links where store_id = $1", [outra])).toEqual({
      n: 0,
    });
  });

  it("parceiro vê só as lojas dele e a comissão dos pagamentos depois do vínculo", async () => {
    const before = "2000-01-01T00:00:00Z";
    await db.exec(`
      insert into public.billing_event_log (event_id, stage, type, amount_cents) values
        ('ev-antes', 'received', 'invoice.paid', 9999), ('ev-1', 'received', 'invoice.paid', 5990),
        ('ev-2', 'received', 'charge.paid', 5990);
      insert into public.billing_event_log (event_id, stage, type, store_id, recorded_at) values
        ('ev-antes', 'processed', 'invoice.paid', '${loja}', '${before}'),
        ('ev-1', 'processed', 'invoice.paid', '${loja}', now()),
        ('ev-2', 'processed', 'charge.paid', '${loja}', now());
    `);
    const d = (await as<{ d: PartnerDash }>(PARCEIRO, "select public.my_partner_dashboard() as d"))[0]!.d;
    expect(d.code).toBe("joao");
    expect(d.stores.map((s) => s.name)).toEqual(["Loja Indicada"]);
    // Só o invoice.paid depois do vínculo: 59,90 × 20% = 11,98.
    expect(d.months).toHaveLength(1);
    expect(d.months[0]!.paid_cents).toBe(5990);
    expect(d.months[0]!.commission_cents).toBe(1198);
  });

  it("quem não é parceiro não vê nada; lojista e visitante não leem vínculos nem parceiros", async () => {
    expect((await as<{ d: unknown }>(LOJISTA_P, "select public.my_partner_dashboard() as d"))[0]!.d).toBeNull();
    expect(await as(LOJISTA_P, "select * from public.partners")).toEqual([]);
    expect(await as(LOJISTA_P, "select * from public.store_partner_links")).toEqual([]);
    await expect(as("anon", "select * from public.partners")).rejects.toThrow();
    expect(await as(LOJISTA_P, "select * from public.partner_commissions")).toEqual([]);
    await expect(as("anon", "select * from public.partner_commissions")).rejects.toThrow();
    await expect(as(LOJISTA_P, "select public.platform_partners_overview()")).rejects.toThrow(/restrito/);
    await expect(
      as(PARCEIRO, `insert into public.store_partner_links (store_id, partner_id) values ('${loja}', '${partner}')`),
    ).rejects.toThrow();
  });

  it("parceiro desativado perde o acesso; a Central vê os números", async () => {
    await db.exec(`insert into public.platform_admins (user_id) values ('${OTHER}') on conflict do nothing`);
    const all = (await as<{ d: PartnerRow[] }>(OTHER, "select public.platform_partners_overview() as d"))[0]!.d;
    const p = all.find((x) => x.code === "joao")!;
    expect(p.stores).toHaveLength(1);
    expect(p.stores[0]!.by_link).toBe(true);
    expect(p.total_commission_cents).toBe(1198);
    await db.exec(`update public.partners set active = false where id = '${partner}'`);
    expect((await as<{ d: unknown }>(PARCEIRO, "select public.my_partner_dashboard() as d"))[0]!.d).toBeNull();
  });
});

describe("pedidos de parceria (Seja um parceiro)", () => {
  const send = (who: string | "anon", email: string) =>
    as(who, "select public.submit_partner_application('Maria Revenda', $1, '(85) 99999-0000', 'Fortaleza', 'Vendo para lojistas') as ok", [email]);

  it("visitante envia; pedido repetido não duplica; ninguém de fora lê a fila", async () => {
    expect(await send("anon", " Maria@Teste.test ")).toEqual([{ ok: true }]);
    expect(await send("anon", "maria@teste.test")).toEqual([{ ok: true }]);
    expect(
      await one("select count(*)::int as n, min(phone) as phone from public.partner_applications where email = 'maria@teste.test'"),
    ).toEqual({ n: 1, phone: "85999990000" });
    await expect(as("anon", "select * from public.partner_applications")).rejects.toThrow();
    expect(await as(CUSTOMER, "select * from public.partner_applications")).toEqual([]);
    await expect(
      as("anon", "insert into public.partner_applications (name, email, phone) values ('X Y', 'x@y.z', '85999990000')"),
    ).rejects.toThrow();
  });

  it("dados inválidos e e-mail de parceiro existente são recusados", async () => {
    await expect(
      as("anon", "select public.submit_partner_application('M', 'm@t.test', '85999990000')"),
    ).rejects.toThrow(/nome/);
    await expect(
      as("anon", "select public.submit_partner_application('Maria', 'sem-arroba', '85999990000')"),
    ).rejects.toThrow(/e-mail/);
    await expect(as("anon", "select public.submit_partner_application('Maria', 'm@t.test', '123')")).rejects.toThrow(
      /WhatsApp/,
    );
    await expect(send("anon", "parceiro@teste.test")).rejects.toThrow(/já é de um parceiro/);
  });

  it("formulário novo guarda os meios de divulgação e recusa resposta faltando", async () => {
    const full = (o: { ch?: string; other?: string | null; profile?: string | null; rules?: boolean; email?: string }) =>
      as(
        "anon",
        `select public.submit_partner_application('Ana Revenda', $1, '85999990000', null, null,
           $2::text[], $3, $4, 'agencia', '1a5', $5) as ok`,
        [o.email ?? "ana@teste.test", o.ch ?? "{instagram,eventos}", o.other ?? null,
         o.profile === undefined ? "@ana" : o.profile, o.rules ?? true],
      );
    await expect(full({ ch: "{}" })).rejects.toThrow(/onde você pretende divulgar/);
    await expect(full({ ch: "{orkut}" })).rejects.toThrow(/inválido/);
    await expect(full({ ch: "{outro}" })).rejects.toThrow(/outro meio/);
    await expect(full({ profile: null })).rejects.toThrow(/perfil ou site/);
    await expect(full({ rules: false })).rejects.toThrow(/regras/);
    expect(await full({})).toEqual([{ ok: true }]);
    expect(await full({ email: "bia@teste.test", ch: "{eventos}", profile: null })).toEqual([{ ok: true }]);
    expect(
      await one(`select channels, profile, occupation, clients_range, rules_accepted_at is not null as rules
                   from public.partner_applications where email = 'ana@teste.test'`),
    ).toEqual({
      channels: ["eventos", "instagram"], profile: "@ana", occupation: "agencia", clients_range: "1a5", rules: true,
    });
  });

  it("super admin lê a fila", async () => {
    await db.exec(`insert into public.platform_admins (user_id) values ('${OTHER}') on conflict do nothing`);
    const rows = await as<{ email: string }>(OTHER, "select email from public.partner_applications");
    expect(rows.map((r) => r.email)).toContain("maria@teste.test");
  });
});

describe("integrações: importar e exportar produtos por planilha", () => {
  const LOJISTA = "9a9a9a9a-9a9a-4a9a-8a9a-9a9a9a9a9a9a";
  const INTRUSO = "9b9b9b9b-9b9b-4b9b-8b9b-9b9b9b9b9b9b";
  let store: string;
  type Exported = { sku: string; name: string; price: number | null; stock: number | null; status: string; category: string | null; image_url: string | null };
  const exportAs = async (who: string) =>
    (await as<{ d: Exported[] }>(who, "select public.admin_export_products() as d"))[0]!.d;
  const importAs = (who: string, rows: unknown[]) =>
    as<{ r: { created: number; updated: number } }>(who, "select public.admin_import_products($1::jsonb) as r", [
      JSON.stringify(rows),
    ]);

  beforeAll(async () => {
    await db.exec(`insert into auth.users (id, email) values
      ('${LOJISTA}', 'planilha@teste.test'), ('${INTRUSO}', 'intruso@teste.test')`);
    const plan = (await one<{ id: string }>(
      "insert into public.plans (name, price_monthly, trial_days, is_active, max_products) values ('Plano Planilha', 49.9, 7, true, 3) returning id",
    ))!.id;
    store = (await as<{ id: string }>(
      LOJISTA,
      "select public.create_my_store('Loja Planilha', 'loja-planilha', $1) as id",
      [plan],
    ))[0]!.id;
    await as(INTRUSO, "select public.create_my_store('Loja Intrusa', 'loja-intrusa', $1)", [plan]);
  });

  it("cria novos como rascunho e atualiza pelo SKU sem apagar o que veio vazio", async () => {
    const first = await importAs(LOJISTA, [
      { line: 2, sku: "cam-01", name: "Camiseta", price: 59.9, stock: 10, category: "Roupas", image_url: "https://x.test/a.jpg" },
      { line: 3, name: "Boné", price: 39.9 },
    ]);
    expect(first[0]!.r).toEqual({ created: 2, updated: 0 });
    const second = await importAs(LOJISTA, [{ line: 2, sku: " CAM-01 ", price: 64.9, stock: 0 }]);
    expect(second[0]!.r).toEqual({ created: 0, updated: 1 });
    const rows = await exportAs(LOJISTA);
    const cam = rows.find((r) => r.sku === "CAM-01")!;
    expect(cam).toMatchObject({ name: "Camiseta", price: 64.9, stock: 0, status: "draft", category: "Roupas", image_url: "https://x.test/a.jpg" });
    expect(rows.find((r) => r.name === "Boné")!.sku).toMatch(/-\d{5}$/);
    expect(
      await one("select count(*)::int as n from public.product_categories where store_id = $1 and name = 'Roupas'", [store]),
    ).toEqual({ n: 1 });
  });

  it("erro em uma linha desfaz tudo e diz qual linha; limite do plano vale", async () => {
    await expect(
      importAs(LOJISTA, [
        { line: 2, sku: "NOVO-1", name: "Novo" },
        { line: 3, sku: "NOVO-2", name: "Ruim", price: -1 },
      ]),
    ).rejects.toThrow(/Linha 3: preço negativo/);
    expect((await exportAs(LOJISTA)).some((r) => r.sku === "NOVO-1")).toBe(false);
    await expect(importAs(LOJISTA, [{ line: 4, sku: "SEM-NOME" }])).rejects.toThrow(/Linha 4: produto novo precisa de nome/);
    await expect(
      importAs(LOJISTA, [{ line: 5, sku: "X", name: "X", image_url: "http://inseguro.test/a.jpg" }]),
    ).rejects.toThrow(/https/);
    await expect(
      importAs(LOJISTA, [
        { line: 2, sku: "L1", name: "Um" },
        { line: 3, sku: "L2", name: "Dois" },
      ]),
    ).rejects.toThrow(/Linha 3: .*até 3 produtos/);
  });

  it("cada loja vê e mexe só nos seus produtos; visitante não usa", async () => {
    expect(await exportAs(INTRUSO)).toEqual([]);
    await importAs(INTRUSO, [{ line: 2, sku: "CAM-01", name: "Camiseta da intrusa", price: 1 }]);
    expect((await exportAs(LOJISTA)).find((r) => r.sku === "CAM-01")!.price).toBe(64.9);
    await expect(as("anon", "select public.admin_export_products()")).rejects.toThrow();
    await expect(as("anon", "select public.admin_import_products('[]'::jsonb)")).rejects.toThrow();
  });
});

describe("comissão por plano, confirmada a cada pagamento", () => {
  const PARC = "7a7a7a7a-7a7a-4a7a-8a7a-7a7a7a7a7a7a";
  const LOJ = "7b7b7b7b-7b7b-4b7b-8b7b-7b7b7b7b7b7b";
  let plan: string;
  let partner: string;
  let loja: string;
  type Dash = {
    commission_pct: number | null;
    plans: { name: string; commission_pct: number; monthly_commission_cents: number; semiannual_commission_cents: number | null }[];
    stores: { name: string; paid_this_month: boolean; total_commission_cents: number }[];
    months: { payments: number; commission_cents: number }[];
    payments: { store: string; plan: string; pct: number; commission_cents: number }[];
  };
  const dash = async () => (await as<{ d: Dash }>(PARC, "select public.my_partner_dashboard() as d"))[0]!.d;
  const pay = (id: string, cents: number, type = "invoice.paid") =>
    db.exec(`insert into public.billing_event_log (event_id, stage, type, amount_cents) values ('${id}', 'received', '${type}', ${cents});
      insert into public.billing_event_log (event_id, stage, type, store_id) values ('${id}', 'processed', '${type}', '${loja}');`);

  beforeAll(async () => {
    await db.exec(`insert into auth.users (id, email) values ('${PARC}', 'parc-plano@teste.test'), ('${LOJ}', 'loj-plano@teste.test')`);
    plan = (await one<{ id: string }>(
      "insert into public.plans (name, price_monthly, trial_days, is_active, partner_commission_pct, semiannual_discount_pct) values ('Plano Comissão', 100, 0, true, 30, 25) returning id",
    ))!.id;
    partner = (await one<{ id: string }>(
      `insert into public.partners (user_id, name, email, code) values ('${PARC}', 'Ana Parceira', 'parc-plano@teste.test', 'ana-plano') returning id`,
    ))!.id;
    loja = (await as<{ id: string }>(
      LOJ,
      "select public.create_my_store('Loja da Ana', 'loja-da-ana', $1, false, null, 'ana-plano') as id",
      [plan],
    ))[0]!.id;
  });

  it("parceiro vê a tabela de planos com quanto ganha em cada pagamento", async () => {
    const d = await dash();
    expect(d.commission_pct).toBeNull();
    expect(d.plans.find((p) => p.name === "Plano Comissão")).toMatchObject({
      commission_pct: 30,
      monthly_commission_cents: 3000,
      semiannual_commission_cents: 13500,
    });
    expect(d.stores[0]).toMatchObject({ name: "Loja da Ana", paid_this_month: false, total_commission_cents: 0 });
  });

  it("sem pagamento não há comissão; cada mensalidade paga confirma uma, com a % do dia", async () => {
    expect((await dash()).months).toEqual([]);
    await pay("cp-1", 10000);
    await pay("cp-1", 10000).catch(() => undefined);
    await pay("cp-x", 10000, "charge.paid");
    let d = await dash();
    expect(d.stores[0]).toMatchObject({ paid_this_month: true, total_commission_cents: 3000 });
    expect(d.payments).toEqual([expect.objectContaining({ store: "Loja da Ana", plan: "Plano Comissão", pct: 30, commission_cents: 3000 })]);
    await db.exec(`update public.plans set partner_commission_pct = 10 where id = '${plan}'`);
    await pay("cp-2", 10000);
    d = await dash();
    expect(d.payments.map((p) => p.commission_cents)).toEqual([1000, 3000]);
    expect(d.months).toEqual([expect.objectContaining({ payments: 2, commission_cents: 4000 })]);
  });

  it("comissão especial do parceiro vale no lugar da tabela; falha na comissão não trava a cobrança", async () => {
    await db.exec(`update public.partners set commission_pct = 50 where id = '${partner}'`);
    await pay("cp-3", 10000);
    expect((await dash()).payments[0]!.commission_cents).toBe(5000);
    // Valor ausente no aviso: a cobrança registra normalmente, só não gera comissão.
    await db.exec(`insert into public.billing_event_log (event_id, stage, type, store_id) values ('cp-sem-valor', 'processed', 'invoice.paid', '${loja}')`);
    expect(await one("select count(*)::int as n from public.partner_commissions where event_id = 'cp-sem-valor'")).toEqual({ n: 0 });
  });

  it("lojista não lê comissões; Central lê a tabela de planos", async () => {
    expect(await as(LOJ, "select * from public.partner_commissions")).toEqual([]);
    await expect(as(LOJ, "select public.platform_partner_plans()")).rejects.toThrow(/restrito/);
    await db.exec(`insert into public.platform_admins (user_id) values ('${OTHER}') on conflict do nothing`);
    const plans = (await as<{ d: { name: string; commission_pct: number }[] }>(OTHER, "select public.platform_partner_plans() as d"))[0]!.d;
    expect(plans.find((p) => p.name === "Plano Comissão")!.commission_pct).toBe(10);
  });
});

describe("kit do parceiro e funil do link", () => {
  const PARC = "6a6a6a6a-6a6a-4a6a-8a6a-6a6a6a6a6a6a";
  const LOJ = "6b6b6b6b-6b6b-4b6b-8b6b-6b6b6b6b6b6b";
  const V1 = "11111111-1111-4111-8111-111111111111";
  const V2 = "22222222-2222-4222-8222-222222222222";
  type Funnel = { clicks: number; signups: number; stores: number };

  beforeAll(async () => {
    await db.exec(`insert into auth.users (id, email) values ('${PARC}', 'kit@teste.test'), ('${LOJ}', 'kit-loja@teste.test');
      insert into public.partners (user_id, name, email, code) values ('${PARC}', 'Kit Parceiro', 'kit@teste.test', 'kit-parceiro');
      insert into public.partner_kit_items (kind, title, body, published) values ('material', 'Rascunho escondido', '', false);`);
  });

  it("parceiro ativo vê só o kit publicado; lojista e visitante não veem", async () => {
    const titles = (await as<{ title: string }>(PARC, "select title from public.partner_kit_items")).map((r) => r.title);
    expect(titles).toContain("Primeira abordagem");
    expect(titles).not.toContain("Rascunho escondido");
    expect(await as(LOJ, "select * from public.partner_kit_items")).toEqual([]);
    await expect(as("anon", "select * from public.partner_kit_items")).rejects.toThrow();
    await expect(
      as(PARC, "insert into public.partner_kit_items (kind, title) values ('pitch', 'Invasão')"),
    ).rejects.toThrow();
  });

  it("funil conta cada visitante uma vez por etapa e ignora código errado", async () => {
    for (const [v, kind] of [[V1, "click"], [V1, "click"], [V2, "click"], [V1, "signup"]] as const)
      await as("anon", "select public.track_referral(' KIT-PARCEIRO ', $1, $2)", [kind, v]);
    await as("anon", "select public.track_referral('nao-existe', 'click', $1)", [V1]);
    await as("anon", "select public.track_referral('kit-parceiro', 'outra', $1)", [V1]);
    const plan = (await one<{ id: string }>(
      "insert into public.plans (name, price_monthly, trial_days, is_active) values ('Plano Kit', 10, 0, true) returning id",
    ))!.id;
    await as(LOJ, "select public.create_my_store('Loja do Kit', 'loja-do-kit', $1, false, null, 'kit-parceiro')", [plan]);
    const f = (await as<{ f: { last_30_days: Funnel; total: Funnel } }>(PARC, "select public.my_partner_funnel() as f"))[0]!.f;
    expect(f.last_30_days).toEqual({ clicks: 2, signups: 1, stores: 1 });
    expect(f.total).toEqual({ clicks: 2, signups: 1, stores: 1 });
    expect((await as<{ f: unknown }>(LOJ, "select public.my_partner_funnel() as f"))[0]!.f).toBeNull();
    await expect(as("anon", "select * from public.partner_referral_events")).rejects.toThrow();
    await expect(as(LOJ, "select public.platform_partner_funnels()")).rejects.toThrow(/restrito/);
  });
});

describe("conta do parceiro e pagamento das comissões", () => {
  const PARC = "5a5a5a5a-5a5a-4a5a-8a5a-5a5a5a5a5a5a";
  const FORA = "5b5b5b5b-5b5b-4b5b-8b5b-5b5b5b5b5b5b";
  const FOTO = PARC + "/11111111-1111-4111-8111-111111111111.jpg";
  let partner: string;
  type Account = {
    pay_day: number; avatar_path: string | null; phone: string | null;
    account: { pix_key: string; bank_name: string } | null;
    months: { month: string; open_cents: number; paid_cents: number; due_on: string; paid_on: string | null; closed: boolean }[];
  };
  type Payouts = {
    pay_day: number;
    open: { partner_id: string; month: string; amount_cents: number; due_on: string; closed: boolean; account: { pix_key: string } | null; commissions: unknown[] }[];
    paid: { id: string; name: string; amount_cents: number; pix_key: string }[];
  };
  const mine = async () => (await as<{ d: Account }>(PARC, "select public.my_partner_account() as d"))[0]!.d;
  const central = async () => {
    const d = (await as<{ d: Payouts }>(OTHER, "select public.platform_partner_payouts() as d"))[0]!.d;
    return { ...d, open: d.open.filter((o) => o.partner_id === partner) };
  };
  const save = (who: string, type: string, key: string) =>
    as(who, "select public.save_my_partner_payout_account('Bia Parceira', '52998224725', 'Banco X', '', '', 'checking', $1, $2)", [type, key]);
  const pay = (who: string, month: string, cents: number, on = "2026-06-10") =>
    as<{ id: string }>(who, "select public.platform_register_partner_payout($1, $2, $3, $4) as id", [partner, month, cents, on]);

  beforeAll(async () => {
    await db.exec(`insert into auth.users (id, email) values ('${PARC}', 'bia@teste.test'), ('${FORA}', 'fora@teste.test');
      insert into public.platform_admins (user_id) values ('${OTHER}') on conflict do nothing;`);
    partner = (await one<{ id: string }>(
      `insert into public.partners (user_id, name, email, code) values ('${PARC}', 'Bia Parceira', 'bia@teste.test', 'bia-conta') returning id`,
    ))!.id;
    // 1º de junho às 01h UTC ainda é maio em Brasília.
    await db.exec(`insert into public.partner_commissions (event_id, partner_id, store_name, paid_cents, pct, commission_cents, paid_at) values
      ('pg-1', '${partner}', 'Loja A', 10000, 20, 2000, '2026-05-10T12:00:00Z'),
      ('pg-2', '${partner}', 'Loja B', 5000, 20, 1000, '2026-06-01T01:00:00Z'),
      ('pg-3', '${partner}', 'Loja A', 10000, 20, 2000, now())`);
  });

  it("só o parceiro grava a própria conta e foto, com chave Pix no formato certo", async () => {
    await save(PARC, "email", "bia@teste.test");
    await as(PARC, "select public.save_my_partner_profile('Bia Silva', '85999990000')");
    await as(PARC, "select public.set_my_partner_avatar($1)", [FOTO]);
    expect(await mine()).toMatchObject({
      phone: "85999990000", avatar_path: FOTO, pay_day: 10, account: { pix_key: "bia@teste.test", bank_name: "Banco X" },
    });
    await expect(save(PARC, "cpf", "123")).rejects.toThrow(/chave Pix/);
    await expect(save(FORA, "email", "x@y.zz")).rejects.toThrow(/parceiro ativo/);
    await expect(as(PARC, "select public.set_my_partner_avatar($1)", [FOTO.replace(PARC, FORA)])).rejects.toThrow(/Foto/);
    const foto = "insert into storage.objects (bucket_id, name) values ('partner-avatars', $1)";
    await db.exec("grant select, insert, delete on storage.objects to authenticated");
    await as(PARC, foto, [FOTO]);
    await expect(as(FORA, foto, [FOTO])).rejects.toThrow();
    await expect(as(FORA, foto, [FOTO.replace(PARC, FORA)])).rejects.toThrow();
  });

  it("ninguém além do parceiro e do super admin vê a conta; não dá para gravar direto", async () => {
    expect(await as(FORA, "select * from public.partner_payout_accounts")).toEqual([]);
    expect(await as(PARC, "select pix_key from public.partner_payout_accounts")).toHaveLength(1);
    await expect(as("anon", "select * from public.partner_payout_accounts")).rejects.toThrow();
    await expect(as(PARC, "update public.partner_payout_accounts set pix_key = 'a@b.cc'")).rejects.toThrow();
    expect((await as<{ d: unknown }>(FORA, "select public.my_partner_account() as d"))[0]!.d).toBeNull();
    await expect(as(PARC, "select public.platform_partner_payouts()")).rejects.toThrow(/restrito/);
    await expect(as(PARC, "select public.platform_set_partner_pay_day(5)")).rejects.toThrow(/restrito/);
    await expect(pay(PARC, "2026-05", 3000)).rejects.toThrow(/restrito/);
  });

  it("agenda por mês com vencimento; registra uma vez, só mês fechado e com o valor certo", async () => {
    let c = await central();
    expect(c.open).toHaveLength(2);
    expect(c.open[0]).toMatchObject({ month: "2026-05", amount_cents: 3000, due_on: "2026-06-10", closed: true, account: { pix_key: "bia@teste.test" } });
    expect(c.open[0]!.commissions).toHaveLength(2);
    expect(c.open[1]!.closed).toBe(false);
    await expect(pay(OTHER, c.open[1]!.month, 2000)).rejects.toThrow(/não fechou/);
    await expect(pay(OTHER, "2026-05", 2999)).rejects.toThrow(/mudou/);
    await expect(pay(OTHER, "2026-05", 3000, "2099-01-01")).rejects.toThrow(/futuro/);
    const id = (await pay(OTHER, "2026-05", 3000))[0]!.id;
    await expect(pay(OTHER, "2026-05", 3000)).rejects.toThrow(/em aberto/);
    c = await central();
    expect(c.open.map((o) => o.closed)).toEqual([false]);
    expect(c.paid.find((p) => p.id === id)).toMatchObject({ amount_cents: 3000, pix_key: "bia@teste.test" });
    expect((await mine()).months.find((m) => m.month === "2026-05")).toMatchObject({ open_cents: 0, paid_cents: 3000, paid_on: "2026-06-10" });
    await as(OTHER, "select public.platform_undo_partner_payout($1)", [id]);
    c = await central();
    expect(c.open).toHaveLength(2);
    expect(c.paid.some((p) => p.id === id)).toBe(false);
  });

  it("dia de pagamento muda o vencimento", async () => {
    await as(OTHER, "select public.platform_set_partner_pay_day(5)");
    expect((await central()).open[0]!.due_on).toBe("2026-06-05");
    await expect(as(OTHER, "select public.platform_set_partner_pay_day(31)")).rejects.toThrow(/1 a 28/);
    await as(OTHER, "select public.platform_set_partner_pay_day(10)");
  });
});

describe("transportadora por loja", () => {
  it("lojista e cliente não leem nem gravam a conexão (só o servidor)", async () => {
    for (const who of [ADMIN, CUSTOMER, "anon"]) {
      await expect(as(who, "select * from public.store_carrier_connections")).rejects.toThrow();
      await expect(as(who, "select * from public.store_carrier_audit")).rejects.toThrow();
    }
  });
  it("uma conexão por loja e provedor", async () => {
    const S = "00000000-0000-4000-8000-000000000001";
    const ins = () =>
      db.query(
        "insert into public.store_carrier_connections (store_id, provider, ciphertext, iv, tag, key_version, token_last4) values ($1, 'melhor_envio', 'c', 'i', 't', 1, 'a3f9')",
        [S],
      );
    await ins();
    await expect(ins()).rejects.toThrow();
    await expect(
      db.query("insert into public.store_carrier_connections (store_id, provider, ciphertext, iv, tag, key_version, token_last4) values ($1, 'correios_global', 'c', 'i', 't', 1, 'x')", [S]),
    ).rejects.toThrow();
  });
});

describe("foto do círculo da categoria", () => {
  it("só aceita foto HTTPS; vazio volta para automática", async () => {
    const c = await one<{ id: string }>("select id from public.product_categories limit 1");
    if (!c) return;
    await expect(db.query("update public.product_categories set cover_image_url = 'javascript:alert(1)' where id = $1", [c.id])).rejects.toThrow(/product_categories_cover_check/);
    await db.query("update public.product_categories set cover_image_url = 'https://x/a.jpg' where id = $1", [c.id]);
    await db.query("update public.product_categories set cover_image_url = null where id = $1", [c.id]);
  });
});

describe("renovação por Pix ou boleto", () => {
  const S = "00000000-0000-4000-8000-000000000001";
  type Row = { status: string; end: string };
  const sub = async () =>
    (await one<Row>(
      "select status, current_period_end::text as \"end\" from public.store_subscriptions where store_id = $1",
      [S],
    ))!;

  it("pagamento confirmado soma os meses ao período atual, uma vez só", async () => {
    await db.query(
      "update public.store_subscriptions set status = 'past_due', current_period_end = now() + interval '10 days' where store_id = $1",
      [S],
    );
    const id = (await one<{ id: string }>(
      "insert into public.plan_renewals (store_id, months, amount_cents) values ($1, 6, 62550) returning id",
      [S],
    ))!.id;
    const before = new Date((await sub()).end).getTime();
    expect(
      (await one<{ r: { reason: string } }>("select public.apply_plan_renewal($1, 'or_x', 100) as r", [id]))!.r
        .reason,
    ).toBe("amount_mismatch");
    await db.query("select public.apply_plan_renewal($1, 'or_x', 62550)", [id]);
    const after = await sub();
    expect(after.status).toBe("active");
    const days = (new Date(after.end).getTime() - before) / 86_400_000;
    expect(days).toBeGreaterThan(180);
    expect(days).toBeLessThan(185);
    expect(
      (await one<{ r: { reason: string } }>("select public.apply_plan_renewal($1, 'or_x', 62550) as r", [id]))!.r
        .reason,
    ).toBe("already_paid");
    expect((await sub()).end).toBe(after.end);
  });

  it("só o servidor confirma a renovação", async () => {
    const id = (await one<{ id: string }>(
      "insert into public.plan_renewals (store_id, months, amount_cents) values ($1, 1, 5990) returning id",
      [S],
    ))!.id;
    for (const who of [ADMIN, CUSTOMER, "anon"])
      await expect(as(who, "select public.apply_plan_renewal($1, 'or_y', 5990)", [id])).rejects.toThrow();
    await expect(as("anon", "select * from public.plan_renewals")).rejects.toThrow();
  });
});

describe("teste grátis vencido: bloqueia e libera sozinho", () => {
  it("suspende com motivo, não mexe em suspensão manual e reativa ao pagar", async () => {
    const plan = await one<{ id: string }>(
      "insert into public.plans (name, price_monthly, is_active) values ('Teste bloqueio', 59.9, true) returning id",
    );
    const vencida = await one<{ id: string }>(
      "insert into public.stores (slug, name) values ('teste-vencido', 'Vencida') returning id",
    );
    const manual = await one<{ id: string }>(
      "insert into public.stores (slug, name, status, suspension_reason, suspension_source) values ('teste-manual', 'Manual', 'suspended', 'manual', 'manual') returning id",
    );
    const emDia = await one<{ id: string }>(
      "insert into public.stores (slug, name) values ('teste-em-dia', 'Em dia') returning id",
    );
    for (const [store, ends] of [
      [vencida!.id, "now() - interval '1 hour'"],
      [manual!.id, "now() - interval '1 hour'"],
      [emDia!.id, "now() + interval '3 days'"],
    ] as const)
      await db.query(
        `insert into public.store_subscriptions (store_id, plan_id, status, trial_ends_at) values ($1, $2, 'trialing', ${ends})
         on conflict (store_id) do update set status = 'trialing', trial_ends_at = excluded.trial_ends_at`,
        [store, plan!.id],
      );

    await db.query("select public.suspend_expired_trials()");
    const st = async (id: string) =>
      one<{ status: string; suspension_reason: string | null }>(
        "select status, suspension_reason from public.stores where id = $1",
        [id],
      );
    expect(await st(vencida!.id)).toEqual({ status: "suspended", suspension_reason: "trial_ended" });
    expect(await st(manual!.id)).toEqual({ status: "suspended", suspension_reason: "manual" });
    expect((await st(emDia!.id))!.status).toBe("active");

    // Pagamento confirmado: volta ao ar sozinha; a manual continua fora.
    await db.query(
      "update public.store_subscriptions set status = 'active', current_period_end = now() + interval '30 days' where store_id = any($1)",
      [[vencida!.id, manual!.id]],
    );
    expect(await st(vencida!.id)).toEqual({ status: "active", suspension_reason: null });
    expect((await st(manual!.id))!.status).toBe("suspended");

    // Só a service_role roda a varredura.
    await expect(as(CUSTOMER, "select public.suspend_expired_trials()")).rejects.toThrow();
  });
});

describe("desempenho da loja", () => {
  type Totals = Record<"visits" | "product_views" | "carts" | "checkouts" | "payments" | "paid", number>;
  type Report = {
    current: Totals;
    previous: Totals;
    sources: { key: string; visits: number }[];
    devices: { key: string; visits: number }[];
    products: { id: string; name: string; views: number; carts: number; sold: number }[];
  };
  const OWNER = "eeeeeeee-eeee-4eee-8eee-0000000000d1";
  const S1 = "11111111-1111-4111-8111-1111111111d1";
  const S2 = "11111111-1111-4111-8111-1111111111d2";

  it("conta por visita, separa as lojas e ignora o próprio lojista", async () => {
    await db.query("insert into auth.users (id, email) values ($1, 'dono-desempenho@loja.test')", [OWNER]);
    const newStore = async (slug: string) =>
      (await one<{ id: string }>("insert into public.stores (slug, name) values ($1, $1) returning id", [slug]))!.id;
    const store = await newStore("desempenho-a");
    const other = await newStore("desempenho-b");
    await db.query("insert into public.store_members (store_id, user_id, role) values ($1, $2, 'admin')", [store, OWNER]);
    const newProduct = async (storeId: string, status: string) =>
      (await one<{ id: string }>(
        "insert into public.products (store_id, name, status) values ($1, 'Produto', $2) returning id",
        [storeId, status],
      ))!.id;
    const product = await newProduct(store, "published");
    const draft = await newProduct(store, "draft");
    const foreign = await newProduct(other, "published");

    const send = (who: string, s: string, session: string, type: string, p: string | null = null, src: string | null = null) =>
      as(who, "select public.record_store_event($1, $2, $3, $4, $5, 'celular')", [s, session, type, p, src]);
    await send("anon", store, S1, "visit", null, "instagram");
    await send("anon", store, S1, "visit", null, "instagram"); // repetida
    await send("anon", store, S2, "visit", null, "<script>");
    await send("anon", store, S1, "product_view", product);
    await send("anon", store, S1, "product_view", product);
    await send("anon", store, S1, "product_view", draft); // rascunho
    await send("anon", store, S1, "product_view", foreign); // de outra loja
    await send("anon", store, S1, "add_to_cart", product);
    await send("anon", store, S1, "checkout");
    await send("anon", store, S1, "inventado");
    await send(OWNER, store, "11111111-1111-4111-8111-1111111111d3", "visit", null, "direto");
    await send("anon", other, S1, "visit", null, "google");

    const [row] = await as<{ r: Report }>(OWNER, "select public.admin_store_performance(7) as r");
    expect(row!.r.current).toEqual({ visits: 2, product_views: 1, carts: 1, checkouts: 1, payments: 0, paid: 0 });
    expect(row!.r.previous.visits).toBe(0);
    expect(row!.r.sources).toEqual([{ key: "instagram", visits: 1 }, { key: "outro", visits: 1 }]);
    expect(row!.r.devices).toEqual([{ key: "celular", visits: 2 }]);
    expect(row!.r.products).toEqual([{ id: product, name: "Produto", views: 1, carts: 1, sold: 0 }]);

    // Período anterior.
    await db.query("update public.store_events set created_at = now() - interval '8 days' where session_id = $1 and store_id = $2", [S2, store]);
    const [later] = await as<{ r: Report }>(OWNER, "select public.admin_store_performance(7) as r");
    expect([later!.r.current.visits, later!.r.previous.visits]).toEqual([1, 1]);
  });

  it("cliques, buscas, origem e visitas recentes, sem guardar dado pessoal", async () => {
    const store = (await one<{ id: string }>("select id from public.stores where slug = 'desempenho-a'"))!.id;
    const other = (await one<{ id: string }>("select id from public.stores where slug = 'desempenho-b'"))!.id;
    await db.query("delete from public.store_events where store_id = $1", [store]);
    await db.query("update public.products set category = 'Óculos' where store_id = $1", [store]);
    const banner = async (id: string) =>
      (await one<{ id: string }>(
        "insert into public.homepage_hero_slides (store_id, title, image_url) values ($1, 'Verão', 'https://x.test/a.png') returning id",
        [id],
      ))!.id;
    const mine = await banner(store);
    const foreign = await banner(other);
    const send = (type: string, extra: Record<string, unknown> = {}) => {
      const keys = Object.keys(extra);
      return as(
        "anon",
        `select public.record_store_event(p_store => $1, p_session => $2, p_type => $3${keys.map((k, i) => `, ${k} => $${i + 4}`).join("")})`,
        [store, S1, type, ...Object.values(extra)],
      );
    };
    await send("visit", { p_source: "outro", p_device: "celular", p_campaign: " Natal ", p_referrer: "blog.com", p_city: "Fortaleza", p_region: "CE" });
    await send("banner", { p_banner: mine });
    await send("banner", { p_banner: foreign });
    await send("category", { p_label: "Óculos" });
    await send("category", { p_label: "Inventada" });
    await send("search", { p_label: "Óculos  Redondo", p_found: false });
    await send("search", { p_label: "ana@site.com", p_found: false });
    await send("search", { p_label: "123.456.789-09", p_found: false });
    await send("whatsapp");
    await send("whatsapp");
    const product = (await one<{ id: string }>("select id from public.products where store_id = $1 and status = 'published'", [store]))!.id;
    await send("product_view", { p_product: product });
    await send("add_to_cart", { p_product: product });

    // Desempenho completo: só no Venda+ ou liberado na Central. O básico segue em todo plano.
    const insights = () => as<{ r: Record<string, unknown> }>(OWNER, "select public.admin_store_insights(7) as r");
    await expect(insights()).rejects.toMatchObject({ code: "SC001" });
    expect(await as(OWNER, "select public.admin_store_performance(7) as r")).toHaveLength(1);
    const { id: plan } = (await one<{ id: string }>(
      "insert into public.plans (name, price_monthly) values ('Plano desempenho', 10) returning id",
    ))!;
    await db.query(
      "insert into public.store_subscriptions (store_id, plan_id) values ($1, $2) on conflict (store_id) do update set plan_id = excluded.plan_id",
      [store, plan],
    );
    await expect(insights()).rejects.toMatchObject({ code: "SC001" });
    await db.query("update public.plans set allow_full_performance = true where id = $1", [plan]);
    expect(await insights()).toHaveLength(1);
    await db.query("update public.plans set allow_full_performance = false where id = $1", [plan]);
    await db.query(
      "insert into public.store_feature_grants (store_id, feature, reason) values ($1, 'full_performance', 'teste')",
      [store],
    );
    const [row] = await insights();
    expect(row!.r).toMatchObject({
      whatsapp: 1,
      origins: [{ name: "blog.com", visits: 1, carts: 1 }],
      campaigns: [{ name: "natal", source: "outro", visits: 1, carts: 1 }],
      places: [{ name: "Fortaleza, CE", visits: 1, carts: 1 }],
      banners: [{ name: "Verão", clicks: 1 }],
      categories: [{ name: "Óculos", clicks: 1 }],
      searches: [{ name: "óculos redondo", clicks: 1, found: false }],
      recent: [{ place: "Fortaleza, CE", products: ["Produto"], searches: ["óculos redondo"], steps: ["add_to_cart", "whatsapp"] }],
    });
    await expect(as(CUSTOMER, "select public.admin_store_insights(7)")).rejects.toThrow(/Sem permissão/);
    await expect(as("anon", "select public.admin_store_insights(7)")).rejects.toThrow();
  });

  it("ninguém lê os eventos direto nem o relatório sem ser da loja", async () => {
    await expect(as("anon", "select * from public.store_events")).rejects.toThrow();
    await expect(as(OWNER, "select * from public.store_events")).rejects.toThrow();
    await expect(as("anon", "select public.admin_store_performance(7)")).rejects.toThrow();
    await expect(as(CUSTOMER, "select public.admin_store_performance(7)")).rejects.toThrow(/Sem permissão/);
    await expect(as(OWNER, "select public.admin_store_performance(9999)")).rejects.toThrow(/Período/);
    await expect(
      as(OWNER, "select public.store_performance_totals(gen_random_uuid(), now(), now())"),
    ).rejects.toThrow();
  });
});
