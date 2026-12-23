import { PLATFORM_NAME, PLATFORM_ORIGIN } from "@/lib/platformHost";

/** E-mails do programa de parceiros: assunto, HTML e texto puro. Sem dependência de servidor. */

export const PARTNER_SUPPORT_EMAIL = "suporte@shopconect.com.br";
const PARTNER_URL = `${PLATFORM_ORIGIN}/parceiro`;

/**
 * Primeiro nome para a saudação. O formulário é público e o e-mail vai para o endereço digitado:
 * só letras passam, para ninguém usar o campo de nome para mandar link ou propaganda.
 */
export function greetingName(name: string) {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return /^[\p{L}'-]{2,30}$/u.test(first) ? first : "";
}

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

type Content = {
  subject: string;
  name: string;
  paragraphs: string[];
  button?: { label: string; url: string };
  after?: string;
};

function build({ subject, name, paragraphs, button, after }: Content) {
  const first = greetingName(name);
  const hello = first ? `Olá, ${first}!` : "Olá!";
  const help = `Dúvidas? Responda este e-mail ou escreva para ${PARTNER_SUPPORT_EMAIL}.`;
  const p = (text: string) =>
    `<tr><td style="font-size:16px;line-height:1.5;color:#334155;padding-bottom:16px">${escapeHtml(text)}</td></tr>`;
  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f5f7f9;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f7f9;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:#0b1220;padding:20px 32px"><img src="${PLATFORM_ORIGIN}/shopconect/logo-shopconect.png" width="126" height="28" alt="${PLATFORM_NAME}" style="display:block;border:0;color:#ffffff;font-size:18px;font-weight:bold"></td></tr>
<tr><td style="padding:32px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="font-size:20px;font-weight:bold;color:#0b1220;padding-bottom:16px">${escapeHtml(hello)}</td></tr>
${paragraphs.map(p).join("\n")}
${
  button
    ? `<tr><td style="padding:8px 0 24px"><a href="${escapeHtml(button.url)}" style="display:inline-block;background:#1fcf96;color:#0b1220;text-decoration:none;font-weight:bold;font-size:16px;padding:14px 24px;border-radius:8px">${escapeHtml(button.label)}</a></td></tr>`
    : ""
}
${after ? p(after) : ""}
<tr><td style="font-size:14px;line-height:1.5;color:#64748b;border-top:1px solid #e2e8f0;padding-top:16px">${escapeHtml(help)}</td></tr>
</table></td></tr>
</table>
</td></tr></table>
</body></html>`;
  const text = [
    hello,
    ...paragraphs,
    ...(button ? [`${button.label}: ${button.url}`] : []),
    ...(after ? [after] : []),
    help,
    PLATFORM_NAME,
  ].join("\n\n");
  return { subject, html, text };
}

export const applicationReceivedEmail = (name: string) =>
  build({
    subject: "Recebemos seu pedido de parceria",
    name,
    paragraphs: [
      `Seu pedido para ser parceiro da ${PLATFORM_NAME} chegou e está em análise.`,
      "A resposta vem neste mesmo e-mail. Se for aprovado, você recebe as instruções para acessar sua área de parceiro e pegar seu link de indicação.",
      "Se não foi você quem enviou o pedido, pode ignorar esta mensagem.",
    ],
  });

/** `invited`: a conta é nova e o convite para criar a senha segue em outro e-mail. */
export const partnerApprovedEmail = (name: string, invited: boolean) =>
  build({
    subject: "Seu acesso de parceiro foi liberado",
    name,
    paragraphs: [
      `Você agora é parceiro da ${PLATFORM_NAME}. Na sua área você encontra seu link de indicação, as lojas que indicou e suas comissões.`,
      invited
        ? "Primeiro, crie sua senha: enviamos outro e-mail com o convite. Depois, entre com este e-mail e a senha que você criou."
        : `Você já tem uma conta na ${PLATFORM_NAME} com este e-mail. Entre com a mesma senha que já usa.`,
    ],
    button: { label: "Abrir minha área de parceiro", url: PARTNER_URL },
    after: invited
      ? 'Se o convite não chegar, confira o spam ou use "Esqueci a senha" na tela de entrada.'
      : 'Não lembra a senha? Use "Esqueci a senha" na tela de entrada.',
  });

export const applicationRejectedEmail = (name: string) =>
  build({
    subject: "Sobre seu pedido de parceria",
    name,
    paragraphs: [
      `Obrigado pelo interesse em ser parceiro da ${PLATFORM_NAME}.`,
      "Analisamos seu pedido e, neste momento, não vamos seguir com a parceria.",
      "Se algo mudar na forma como você pretende divulgar, você pode enviar um novo pedido pelo site.",
    ],
  });
