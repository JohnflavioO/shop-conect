import { PARTNER_SUPPORT_EMAIL } from "@/lib/partnerEmail";
import { PLATFORM_NAME } from "@/lib/platformHost";

/**
 * Envia um e-mail da Shopconect pelo Resend. Devolve se foi aceito; nunca lança erro, porque o
 * pedido ou a aprovação do parceiro vale mesmo que o e-mail falhe.
 */
export async function sendPlatformEmail(
  to: string,
  email: { subject: string; html: string; text: string },
): Promise<boolean> {
  const key = process.env["RESEND_API_KEY"] ?? "";
  if (!key) return false;
  const from = process.env["EMAIL_FROM"] || "nao-responda@shopconect.com.br";
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: `${PLATFORM_NAME} <${from}>`,
        to: [to],
        reply_to: PARTNER_SUPPORT_EMAIL,
        ...email,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) console.error("E-mail de parceiro recusado pelo Resend:", response.status);
    return response.ok;
  } catch {
    console.error("E-mail de parceiro: sem resposta do Resend.");
    return false;
  }
}
