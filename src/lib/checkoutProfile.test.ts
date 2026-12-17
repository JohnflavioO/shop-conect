import { describe, expect, it } from "vitest";
import { fillFromLastOrder, needsLastOrder, profileFromMetadata } from "./checkoutProfile";

const cadastro = {
  full_name: "Ana Souza",
  cpf: "12345678909",
  phone: "11987654321",
  shipping_cep: "88300000",
  shipping_street: "Rua A",
  shipping_number: "10",
  shipping_complement: "",
  shipping_district: "Centro",
  shipping_city: "Itajaí",
  shipping_state: "SC",
};
const pedido = {
  customer_name: "Ana S.",
  customer_document: "98765432100",
  customer_phone: "47999990000",
  shipping_cep: "01310100",
  shipping_street: "Av. Paulista",
  shipping_number: "1000",
  shipping_complement: "ap 5",
  shipping_district: "Bela Vista",
  shipping_city: "São Paulo",
  shipping_state: "SP",
};

describe("dados do cliente no checkout", () => {
  it("cadastro completo: usa o cadastro e não precisa do último pedido", () => {
    const p = profileFromMetadata(cadastro);
    expect(needsLastOrder(p)).toBe(false);
    expect(p).toMatchObject({ document: "12345678909", phone: "11987654321", city: "Itajaí" });
  });
  it("conta só com nome: CPF, telefone e endereço vêm do último pedido", () => {
    const p = fillFromLastOrder(profileFromMetadata({ full_name: "Ana Souza" }), pedido);
    expect(p).toMatchObject({
      name: "Ana Souza",
      document: "98765432100",
      phone: "47999990000",
      cep: "01310100",
      street: "Av. Paulista",
      number: "1000",
      city: "São Paulo",
      state: "SP",
    });
  });
  it("cadastro sempre vence; endereço não mistura cadastro com pedido", () => {
    const p = fillFromLastOrder(
      profileFromMetadata({ full_name: "Ana", phone: "11911112222", shipping_cep: "88300000" }),
      pedido,
    );
    expect(p.phone).toBe("11911112222");
    expect(p.document).toBe("98765432100");
    expect(p.cep).toBe("88300000");
    expect(p.street).toBe("");
  });
  it("sem pedido anterior: fica só o cadastro", () => {
    expect(fillFromLastOrder(profileFromMetadata({ full_name: "Ana" }), null).document).toBe("");
  });
});
