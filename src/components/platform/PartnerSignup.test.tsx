import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { applicationAnswers } from "@/lib/partners";
import { PartnerSignup } from "./PartnerSignup";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase", () => ({
  isSupabaseConfigured: () => true,
  getSupabase: () => ({ rpc }),
}));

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
  beforeEach(() => rpc.mockReset());

  it("exige ao menos um meio de divulgação", async () => {
    render(<PartnerSignup />);
    fill();
    send();
    expect((await screen.findByRole("alert")).textContent).toMatch(/onde você pretende divulgar/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rede social pede o perfil, e o pedido leva as respostas", async () => {
    rpc.mockResolvedValue({ error: null });
    render(<PartnerSignup />);
    fill();
    expect(screen.queryByLabelText("Seu perfil ou site")).toBeNull();
    fireEvent.click(screen.getByLabelText("Instagram"));
    type("Seu perfil ou site", "@ana");
    send();
    expect(await screen.findByText("Pedido enviado!")).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith(
      "submit_partner_application",
      expect.objectContaining({
        p_channels: ["instagram"],
        p_profile: "@ana",
        p_occupation: "agencia",
        p_clients_range: "1a5",
        p_rules: true,
      }),
    );
  });

  it("falha do sistema mostra o e-mail de suporte", async () => {
    rpc.mockResolvedValue({ error: { code: "PGRST202", message: "Could not find the function" } });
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
