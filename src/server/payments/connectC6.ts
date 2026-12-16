import { X509Certificate } from "node:crypto";
import { createSecureContext } from "node:tls";
import type { SupabaseClient } from "@supabase/supabase-js";
import { encryptCredentials, last4 } from "./credentials";

type Env = Record<string, string | undefined>;

/** Certificado mTLS do C6: PEM (certificado + chave) ou arquivo .pfx/.p12 com senha. */
export type C6Certificate =
  | { kind: "pem"; cert: string; key: string }
  | { kind: "pfx"; pfxBase64: string; passphrase: string };

export type C6ConnectInput = {
  storeId: string;
  actorId: string;
  environment: string;
  clientId: string;
  clientSecret: string;
  pixKey: string;
  certificate: C6Certificate | null;
};

export type C6ConnectResult =
  | { ok: true; connectionId: string; environment: "test" | "production"; expiresAt: string | null }
  | { ok: false; error: string; status: number };

const PIX_KEY = [
  /^[0-9]{11}$/, // CPF
  /^[0-9]{14}$/, // CNPJ
  /^\+55[0-9]{10,11}$/, // telefone
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/, // e-mail
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, // chave aleatória
];

/** Normaliza a chave Pix (CPF/CNPJ sem pontuação); null se não for um formato de chave. */
export function normalizePixKey(raw: string): string | null {
  const v = raw.trim();
  const digits = v.replace(/[.\-/]/g, "");
  const key = /^[0-9]+$/.test(digits) ? digits : v.toLowerCase();
  return key.length <= 77 && PIX_KEY.some((r) => r.test(key)) ? key : null;
}

/**
 * Confere que o certificado abre (e, no PEM, que a chave é do certificado) e lê o vencimento.
 * Lança erro com mensagem para o lojista.
 */
export function certificateInfo(c: C6Certificate): { expiresAt: string | null } {
  try {
    if (c.kind === "pfx") {
      createSecureContext({ pfx: Buffer.from(c.pfxBase64, "base64"), passphrase: c.passphrase });
      // shortcut: o vencimento do .pfx não é lido; ler quando o C6 confirmar o formato que entrega.
      return { expiresAt: null };
    }
    createSecureContext({ cert: c.cert, key: c.key });
    const expiresAt = new Date(new X509Certificate(c.cert).validTo).toISOString();
    if (new Date(expiresAt).getTime() <= Date.now()) throw new Error("Este certificado já venceu.");
    return { expiresAt };
  } catch (e) {
    if (e instanceof Error && e.message === "Este certificado já venceu.") throw e;
    throw new Error(
      c.kind === "pfx"
        ? "Não foi possível abrir o certificado. Confira o arquivo e a senha."
        : "Não foi possível abrir o certificado. Envie o certificado e a chave privada que o C6 gerou juntos.",
    );
  }
}

/**
 * O lojista conecta a conta PJ do C6 com as credenciais da API Pix (geradas no internet banking
 * do C6) e o certificado. Tudo fica criptografado; nada aparece de novo na tela.
 * Ainda não testa no C6 nem liga o Pix no checkout: isso vem com a cobrança (etapa 2).
 */
export async function connectC6(
  db: SupabaseClient,
  input: C6ConnectInput,
  env: Env = process.env,
  checkCertificate: (c: C6Certificate) => { expiresAt: string | null } = certificateInfo,
): Promise<C6ConnectResult> {
  const environment = input.environment === "production" ? "production" : "test";
  if (input.environment !== "production" && input.environment !== "test")
    return { ok: false, error: "Escolha o ambiente: teste ou produção.", status: 400 };
  const clientId = input.clientId.trim();
  const clientSecret = input.clientSecret.trim();
  if (!clientId || clientId.length > 200 || !clientSecret || clientSecret.length > 500)
    return { ok: false, error: "Informe o Client ID e o Client Secret do C6.", status: 400 };
  const pixKey = normalizePixKey(input.pixKey);
  if (!pixKey)
    return {
      ok: false,
      error: "Chave Pix inválida. Use CPF, CNPJ, e-mail, telefone (+55...) ou chave aleatória.",
      status: 400,
    };
  const cert = input.certificate;
  if (
    !cert ||
    (cert.kind === "pem" && (!cert.cert.trim() || !cert.key.trim())) ||
    (cert.kind === "pfx" && !cert.pfxBase64) ||
    JSON.stringify(cert).length > 64_000
  )
    return { ok: false, error: "Envie o certificado do C6.", status: 400 };
  let expiresAt: string | null;
  try {
    expiresAt = checkCertificate(cert).expiresAt;
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Certificado inválido.",
      status: 400,
    };
  }

  const connectionId = crypto.randomUUID();
  const encrypted = encryptCredentials(
    {
      client_id: clientId,
      client_secret: clientSecret,
      pix_key: pixKey,
      ...(cert.kind === "pem"
        ? { cert_pem: cert.cert, key_pem: cert.key }
        : { pfx_base64: cert.pfxBase64, pfx_passphrase: cert.passphrase }),
      ...(expiresAt ? { cert_expires_at: expiresAt } : {}),
    },
    { connectionId, storeId: input.storeId, provider: "c6" },
    env,
  );
  const { error } = await db.rpc("store_payment_connect", {
    p_store: input.storeId,
    p_provider: "c6",
    p_environment: environment,
    p_id: connectionId,
    p_account_label: "C6 Bank (Pix)",
    p_secret_last4: last4(clientId),
    p_ciphertext: encrypted.ciphertext,
    p_iv: encrypted.iv,
    p_tag: encrypted.tag,
    p_key_version: encrypted.keyVersion,
    p_actor: input.actorId,
  });
  if (error) return { ok: false, error: "Não foi possível salvar. Tente de novo.", status: 503 };
  return { ok: true, connectionId, environment, expiresAt };
}
