import { describe, expect, it } from "vitest";
import {
  applicationReceivedEmail,
  applicationRejectedEmail,
  greetingName,
  partnerApprovedEmail,
} from "./partnerEmail";

describe("e-mails do parceiro", () => {
  it("o nome digitado não leva link nem HTML para o e-mail", () => {
    expect(greetingName("José da Silva")).toBe("José");
    expect(greetingName("https://golpe.com clique")).toBe("");
    const mail = applicationReceivedEmail("<b>golpe</b> www.golpe.com");
    expect(mail.html + mail.text).not.toContain("golpe");
    expect(mail.text).toContain("Olá!");
  });

  it("aprovado explica como entrar em cada caso", () => {
    const invited = partnerApprovedEmail("Ana", true);
    const existing = partnerApprovedEmail("Ana", false);
    expect(invited.text).toContain("crie sua senha");
    expect(existing.text).toContain("mesma senha que já usa");
    for (const m of [invited, existing])
      expect(m.html).toContain('href="https://www.shopconect.com.br/parceiro"');
  });

  it("recusado não traz botão de acesso", () => {
    expect(applicationRejectedEmail("Ana").html).not.toContain("/parceiro");
  });
});
