import { describe, expect, it } from "vitest";
import {
  accountChangedRecently,
  centerCrop,
  normalizePixKey,
  payoutAccountFromForm,
  payoutReminders,
  payoutSituation,
  type OpenPayout,
  type PayoutAccount,
  type PayoutAccountForm,
} from "./partnerPayouts";

const form: PayoutAccountForm = {
  holder_name: " Ana  Silva ",
  holder_document: "529.982.247-25",
  bank_name: "Banco X",
  branch: "",
  account_number: "12.345-6",
  account_type: "checking",
  pix_key_type: "phone",
  pix_key: "(85) 99999-0000",
};

describe("conta do parceiro", () => {
  it("normaliza a chave Pix por tipo e recusa a que não confere", () => {
    expect(normalizePixKey("cpf", "529.982.247-25")).toBe("52998224725");
    expect(normalizePixKey("cpf", "111.111.111-11")).toBeNull();
    expect(normalizePixKey("phone", "+55 85 99999-0000")).toBe("+5585999990000");
    expect(normalizePixKey("phone", "3333-0000")).toBeNull();
    expect(normalizePixKey("email", " Ana@Teste.com ")).toBe("ana@teste.com");
    expect(normalizePixKey("random", "123")).toBeNull();
  });
  it("limpa os dados e aponta o problema", () => {
    expect(payoutAccountFromForm(form)).toMatchObject({
      holder_name: "Ana Silva",
      holder_document: "52998224725",
      branch: null,
      account_number: "12345-6",
      pix_key: "+5585999990000",
    });
    expect(payoutAccountFromForm({ ...form, holder_document: "123" })).toEqual({
      error: "Informe um CPF ou CNPJ válido do titular.",
    });
  });
  it("recorta o centro da foto", () => {
    expect(centerCrop(1000, 600)).toEqual({ x: 200, y: 0, side: 600 });
  });
});

describe("agenda de pagamentos", () => {
  const at = (due_on: string, closed = true) => payoutSituation({ due_on, closed }, "2027-02-08");
  it("mostra atraso, hoje, próximos dias e mês em andamento", () => {
    expect(at("2027-02-07")).toMatchObject({ label: "Atrasado há 1 dia", remind: true });
    expect(at("2027-02-08")).toMatchObject({ label: "Pagar hoje", remind: true });
    expect(at("2027-02-10")).toMatchObject({ label: "Pagar em 2 dias", remind: true });
    expect(at("2027-02-20")).toMatchObject({ remind: false });
    expect(at("2027-03-10", false)).toMatchObject({ label: "Mês em andamento", remind: false });
  });
  it("soma só o que precisa de aviso", () => {
    const p = (due_on: string, amount_cents: number) =>
      ({ due_on, amount_cents, closed: true }) as OpenPayout;
    expect(
      payoutReminders({
        today: "2027-02-08",
        open: [p("2027-02-01", 100), p("2027-02-10", 200), p("2027-02-25", 400)],
      }),
    ).toEqual({ count: 2, late: 1, total_cents: 300 });
  });
  it("avisa troca de conta, mas não o primeiro cadastro", () => {
    const a = (created_at: string, updated_at: string) =>
      accountChangedRecently({ created_at, updated_at } as PayoutAccount, "2027-02-08");
    expect(a("2027-01-01T10:00:00Z", "2027-02-05T10:00:00Z")).toBe(true);
    expect(a("2027-02-05T10:00:00Z", "2027-02-05T10:00:00Z")).toBe(false);
    expect(a("2026-01-01T10:00:00Z", "2026-06-05T10:00:00Z")).toBe(false);
  });
});
