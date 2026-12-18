import { describe, expect, it } from "vitest";
import { sameSecret, unsubscribeToken, validUnsubscribe } from "./abandonedCart";

const secret = "s".repeat(40);
const user = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const store = "00000000-0000-4000-8000-000000000001";

describe("descadastro e segredo do agendamento", () => {
  it("aceita só o token daquele cliente e daquela loja", () => {
    const token = unsubscribeToken(user, store, secret);
    expect(validUnsubscribe(user, store, token, secret)).toBe(true);
    expect(validUnsubscribe(user, "00000000-0000-4000-8000-000000000002", token, secret)).toBe(
      false,
    );
    expect(validUnsubscribe(user, store, token, "o".repeat(40))).toBe(false);
    expect(validUnsubscribe(user, store, "abc", secret)).toBe(false);
  });

  it("compara o segredo do agendamento", () => {
    expect(sameSecret(secret, secret)).toBe(true);
    expect(sameSecret("errado", secret)).toBe(false);
    expect(sameSecret("", "")).toBe(false);
  });
});
