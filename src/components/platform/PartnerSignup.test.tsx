import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { applicationAnswers } from "@/lib/partners";
import { PartnerSignup } from "./PartnerSignup";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
const answer = (status: number, body: object) =>
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const fill = () => {
  type("Nome completo", "Ana Revenda");
  type("E-mail", "ana@teste.test");
  type("WhatsApp com DDD", "85999990000");
  type("O que melhor descreve você?", "agencia");
  fireEvent.click(screen.getByLabelText("De 1 a 5"));
  fireEvent.click(screen.getByLabelText("Li e aceito as regras de divulgação"));
};
const send = () =>
  fireEvent.submit(screen.getByRole("button", { name: "Enviar pedido" }).closest("form")!);

describe("Seja um parceiro", () => {
  beforeEach(() => fetchMock.mockReset());

  it("exige ao menos um meio de divulgação", async () => {
    render(<PartnerSignup />);
    fill();
    send();
    expect((await screen.findByRole("alert")).textContent).toMatch(/onde você pretende divulgar/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rede social pede o perfil, e o pedido leva as respostas", async () => {
    answer(200, { ok: true });
    render(<PartnerSignup />);
    fill();
    expect(screen.queryByLabelText("Seu perfil ou site")).toBeNull();
    fireEvent.click(screen.getByLabelText("Instagram"));
    type("Seu perfil ou site", "@ana");
    send();
    expect(await screen.findByText("Pedido enviado!")).toBeTruthy();
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/public/parceria");
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toMatchObject({
      channels: ["instagram"],
      profile: "@ana",
      occupation: "agencia",
      clients_range: "1a5",
      rules: true,
    });
  });

  it("aviso conhecido do banco aparece como veio", async () => {
    answer(400, { known: true, error: "Este e-mail já é de um parceiro. Entre em /parceiro." });
    render(<PartnerSignup />);
    fill();
    fireEvent.click(screen.getByLabelText("Eventos e feiras"));
    send();
    expect((await screen.findByRole("alert")).textContent).toMatch(/já é de um parceiro/);
  });

  it("falha do sistema mostra o e-mail de suporte", async () => {
    answer(503, { error: "Could not find the function" });
    render(<PartnerSignup />);
    fill();
    fireEvent.click(screen.getByLabelText("Eventos e feiras"));
    send();
    expect((await screen.findByRole("alert")).textContent).toMatch(/suporte@shopconect\.com\.br/);
  });
});

it("Central lê as respostas com os nomes das opções", () => {
  expect(
    applicationAnswers({
      channels: ["tiktok", "outro"],
      channel_other: "Rádio",
      profile: "@ana",
      occupation: null,
      clients_range: "nenhum",
    }),
  ).toEqual([
    { label: "Onde vai divulgar", value: "TikTok, Outro: Rádio" },
    { label: "Perfil ou site", value: "@ana" },
    { label: "Lojistas que atende", value: "Ainda não" },
  ]);
});
