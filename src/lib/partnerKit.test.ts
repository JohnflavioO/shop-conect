import { describe, expect, it } from "vitest";
import { fillKitText, kitFileType, kitItemFromBody, whatsappShare } from "./partnerKit";

describe("kit do parceiro", () => {
  it("troca {link} e {parceiro} e monta o link do WhatsApp", () => {
    const text = fillKitText("Oi, sou {Parceiro}! {link}", {
      link: "https://x.test/?ref=ana",
      parceiro: "Ana",
    });
    expect(text).toBe("Oi, sou Ana! https://x.test/?ref=ana");
    expect(whatsappShare("a b&c")).toBe("https://wa.me/?text=a%20b%26c");
  });
  it("confere o item da Central", () => {
    expect(kitItemFromBody({ kind: "message", title: "Oi", body: "sem link" })).toHaveProperty(
      "error",
    );
    expect(
      kitItemFromBody({
        kind: "message",
        title: "Oi",
        body: "{link}",
        channel: "xx",
        published: true,
      }),
    ).toMatchObject({
      channel: "whatsapp",
      published: true,
      file_url: null,
    });
    expect(kitItemFromBody({ kind: "material", title: "Arte", body: "" })).toHaveProperty("error");
    expect(
      kitItemFromBody({ kind: "material", title: "Arte", file_url: "http://x" }),
    ).toHaveProperty("error");
    expect(
      kitItemFromBody({ kind: "material", title: "Arte", file_url: "https://canva.com/x" }),
    ).toMatchObject({
      file_url: "https://canva.com/x",
      channel: null,
    });
    expect(kitItemFromBody({ kind: "pitch", title: "Por quê", body: "curto" })).toHaveProperty(
      "error",
    );
    expect(kitItemFromBody({ kind: "outro", title: "x" })).toHaveProperty("error");
  });
  it("reconhece PDF e imagem pelos bytes", () => {
    expect(kitFileType(new TextEncoder().encode("%PDF-1.7 ..."))).toBe("application/pdf");
    expect(kitFileType(new TextEncoder().encode("<html>"))).toBeNull();
  });
});
