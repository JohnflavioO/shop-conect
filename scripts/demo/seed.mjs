#!/usr/bin/env node
/**
 * Cria ou recria a Loja Modelo (demo.shopconect.com.br) sempre igual.
 *
 *   node scripts/demo/seed.mjs                       conferência: não grava nada
 *   node scripts/demo/seed.mjs --apply --project=REF grava no projeto REF (confirmação)
 *
 * Lê do .env.local (ou do ambiente): SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.
 * Usuário de teste das capturas: criado uma única vez; a senha vai só para .env.demo.local
 * (fora do git) e nunca é trocada nem impressa nas próximas execuções.
 * Nunca imprime chave nem senha.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DEMO_ENV = path.join(ROOT, ".env.demo.local");
const DEMO_EMAIL = "loja-modelo@shopconect.com.br";

function readEnv(file) {
  if (!existsSync(file)) return {};
  return Object.fromEntries(
    readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/))
      .filter(Boolean)
      .map(([, k, v]) => [k, v.replace(/^["']|["']$/g, "")]),
  );
}

const env = { ...readEnv(path.join(ROOT, ".env.local")), ...process.env };
const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL || "";
const key = env.SUPABASE_SERVICE_ROLE_KEY || "";
const args = process.argv.slice(2);
const apply = args.includes("--apply");
const projectArg = (args.find((a) => a.startsWith("--project=")) || "").slice(10);
const catalog = JSON.parse(readFileSync(path.join(ROOT, "scripts/demo/catalog.json"), "utf8"));

const fail = (msg) => {
  console.error(`Erro: ${msg}`);
  process.exit(1);
};
if (!url) fail("SUPABASE_URL não encontrado no .env.local.");
if (!key) fail("SUPABASE_SERVICE_ROLE_KEY não encontrado no .env.local.");
const ref = new URL(url).hostname.split(".")[0];

console.log(`Projeto de destino: ${ref} (${new URL(url).hostname})`);
console.log(
  `Catálogo: ${catalog.categories.length} categorias, ${catalog.products.length} produtos, ${catalog.orders.length} pedidos de exemplo`,
);

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

// Usuário de teste: procura pelo e-mail.
async function findUser() {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) fail(`não foi possível listar usuários (${error.message}).`);
    const found = data.users.find((u) => u.email === DEMO_EMAIL);
    if (found) return found;
    if (data.users.length < 200) return null;
  }
  return null;
}

const existing = await findUser();
const store = await db.from("stores").select("id,demo,internal").eq("slug", "demo").maybeSingle();
console.log(`Usuário de teste ${DEMO_EMAIL}: ${existing ? "já existe" : "será criado"}`);
console.log(
  `Loja demo: ${store.data ? "já existe, será recriada igual" : "será criada"}${store.error ? ` (aviso: ${store.error.message})` : ""}`,
);

if (!apply) {
  console.log("\nConferência concluída. Nada foi gravado.");
  console.log(`Para gravar: node scripts/demo/seed.mjs --apply --project=${ref}`);
  process.exit(0);
}
if (projectArg !== ref) fail(`--project=${projectArg || "?"} não confere com o projeto ${ref}.`);

let userId = existing?.id;
if (!userId) {
  const password = randomBytes(24).toString("base64url");
  const { data, error } = await db.auth.admin.createUser({
    email: DEMO_EMAIL,
    password,
    email_confirm: true,
    user_metadata: { purpose: "Loja Modelo: capturas automáticas" },
  });
  if (error || !data.user) fail(`não foi possível criar o usuário de teste (${error?.message}).`);
  userId = data.user.id;
  const current = readEnv(DEMO_ENV);
  const lines = Object.entries({
    ...current,
    DEMO_USER_EMAIL: DEMO_EMAIL,
    DEMO_USER_PASSWORD: password,
  })
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  writeFileSync(DEMO_ENV, `${lines}\n`, { mode: 0o600 });
  console.log("Usuário de teste criado. Senha guardada em .env.demo.local (fora do git).");
}

const { data: storeId, error } = await db.rpc("platform_seed_demo_store", {
  p_owner: userId,
  p_catalog: catalog,
});
if (error) fail(`seed recusado (${error.message}).`);

const check = await Promise.all([
  db.from("products").select("id", { count: "exact", head: true }).eq("store_id", storeId),
  db.from("orders").select("id", { count: "exact", head: true }).eq("store_id", storeId),
]);
console.log(
  `Loja Modelo pronta: ${check[0].count} produtos, ${check[1].count} pedidos de exemplo.`,
);
