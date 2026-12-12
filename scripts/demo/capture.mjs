#!/usr/bin/env node
/**
 * Capturas da Loja Modelo para a landing, sempre no mesmo enquadramento:
 *   - vitrine nos três templates (mesmos produtos), no computador e no celular;
 *   - painel da loja (com o usuário de teste da Loja Modelo, nunca o do lojista).
 *
 *   node scripts/demo/capture.mjs
 *
 * Lê .env.local (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY) e .env.demo.local (usuário de
 * teste, criado pelo seed). Usa o Edge ou o Chrome instalado (CHROME_PATH para outro).
 * Grava em public/shopconect/demo/ e o manifest.json com as dimensões de cada imagem.
 * Nunca imprime chave nem senha.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import puppeteer from "puppeteer-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = path.join(ROOT, "public/shopconect/demo");
const STORE_URL = process.env.DEMO_STORE_URL || "https://demo.shopconect.com.br";
const PANEL_URL = process.env.DEMO_PANEL_URL || "https://www.shopconect.com.br/painel";
const TEMPLATES = ["classico", "moderno", "minimalista"];
const SIZES = {
  desktop: { width: 1440, height: 900, isMobile: false },
  celular: { width: 390, height: 844, isMobile: true },
};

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
const env = {
  ...readEnv(path.join(ROOT, ".env.local")),
  ...readEnv(path.join(ROOT, ".env.demo.local")),
  ...process.env,
};
const fail = (msg) => {
  console.error(`Erro: ${msg}`);
  process.exit(1);
};
const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
if (!url || !env.SUPABASE_SERVICE_ROLE_KEY) fail("faltam SUPABASE_URL e a chave de serviço.");
if (!env.DEMO_USER_EMAIL || !env.DEMO_USER_PASSWORD)
  fail("usuário de teste ausente: rode o seed antes (scripts/demo/seed.mjs --apply).");

const db = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const { data: store } = await db
  .from("stores")
  .select("id,template,demo")
  .eq("slug", "demo")
  .maybeSingle();
if (!store?.demo) fail("a Loja Modelo não existe: rode o seed antes.");

const browserPath =
  env.CHROME_PATH ||
  [
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].find((p) => existsSync(p));
if (!browserPath) fail("navegador não encontrado (defina CHROME_PATH).");

// Navegador próprio, perfil temporário, ligado por porta de depuração local.
const port = 9400 + Math.floor(Math.random() * 400);
const profile = mkdtempSync(path.join(tmpdir(), "loja-modelo-"));
const proc = spawn(
  browserPath,
  [
    `--headless=new`,
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "about:blank",
  ],
  { stdio: "ignore" },
);
let browser;
for (let i = 0; i < 40 && !browser; i++) {
  await new Promise((r) => setTimeout(r, 250));
  browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}` }).catch(() => null);
}
if (!browser) fail("não foi possível abrir o navegador.");

mkdirSync(OUT, { recursive: true });
const manifest = { generatedAt: new Date().toISOString(), storefront: {}, panel: null };

async function shot(target, file, size) {
  const page = await browser.newPage();
  await page.setViewport({
    ...size,
    deviceScaleFactor: size.isMobile ? 2 : 1,
    hasTouch: size.isMobile,
  });
  await page.goto(target, { waitUntil: "networkidle0", timeout: 60_000 });
  await new Promise((r) => setTimeout(r, 1200));
  await page.screenshot({ path: path.join(OUT, file), type: "webp", quality: 80 });
  await page.close();
  const scale = size.isMobile ? 2 : 1;
  return {
    src: `/shopconect/demo/${file}`,
    width: size.width * scale,
    height: size.height * scale,
  };
}

const original = store.template;
try {
  for (const t of TEMPLATES) {
    const { error } = await db.from("stores").update({ template: t }).eq("id", store.id);
    if (error) fail(`não foi possível trocar o template (${error.message}).`);
    manifest.storefront[t] = {};
    for (const [name, size] of Object.entries(SIZES))
      manifest.storefront[t][name] = await shot(
        `${STORE_URL}/?t=${t}`,
        `vitrine-${t}-${name}.webp`,
        size,
      );
    console.log(`Vitrine ${t}: ok`);
  }

  // Painel: entra com o usuário de teste e abre a lista de pedidos.
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(PANEL_URL, { waitUntil: "networkidle0", timeout: 60_000 });
  await page.type("#admin-email", env.DEMO_USER_EMAIL);
  await page.type("#admin-password", env.DEMO_USER_PASSWORD);
  await Promise.all([
    page.waitForNavigation({ waitUntil: "networkidle0", timeout: 60_000 }),
    page.keyboard.press("Enter"),
  ]);
  await page.goto(new URL("/admin/pedidos", PANEL_URL).href, {
    waitUntil: "networkidle0",
    timeout: 60_000,
  });
  await new Promise((r) => setTimeout(r, 1500));
  await page.screenshot({ path: path.join(OUT, "painel-desktop.webp"), type: "webp", quality: 80 });
  manifest.panel = { src: "/shopconect/demo/painel-desktop.webp", width: 1440, height: 900 };
  console.log("Painel: ok");
} finally {
  await db
    .from("stores")
    .update({ template: original ?? "classico" })
    .eq("id", store.id);
  await browser.disconnect();
  proc.kill();
}

writeFileSync(path.join(OUT, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log("Capturas gravadas em public/shopconect/demo/.");
