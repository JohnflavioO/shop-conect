/**
 * Dados do cliente para o checkout. Vem do cadastro (user_metadata); o que faltar lá vem da
 * cópia do último pedido do próprio cliente nesta loja (contas criadas sem CPF/telefone/endereço,
 * ou que compraram antes de os dados irem para o cadastro). O cadastro sempre tem preferência.
 */
export type CheckoutProfile = {
  name: string;
  document: string;
  phone: string;
  cep: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
};

export type LastOrderCopy = {
  customer_name?: string | null;
  customer_document?: string | null;
  customer_phone?: string | null;
  shipping_cep?: string | null;
  shipping_street?: string | null;
  shipping_number?: string | null;
  shipping_complement?: string | null;
  shipping_district?: string | null;
  shipping_city?: string | null;
  shipping_state?: string | null;
} | null;

const s = (v: unknown) => (v == null ? "" : String(v).trim());

export function profileFromMetadata(meta: Record<string, unknown>): CheckoutProfile {
  return {
    name: s(meta["full_name"]),
    document: s(meta["cpf"] ?? meta["cnpj"]),
    phone: s(meta["phone"]),
    cep: s(meta["shipping_cep"]),
    street: s(meta["shipping_street"]),
    number: s(meta["shipping_number"]),
    complement: s(meta["shipping_complement"]),
    district: s(meta["shipping_district"]),
    city: s(meta["shipping_city"]),
    state: s(meta["shipping_state"]),
  };
}

export function needsLastOrder(p: CheckoutProfile) {
  return !p.document || !p.phone || !p.cep || !p.street || !p.number || !p.city || !p.state;
}

export function fillFromLastOrder(p: CheckoutProfile, o: LastOrderCopy): CheckoutProfile {
  if (!o) return p;
  // Endereço vem junto (de um pedido só), para não misturar rua de um com número de outro.
  const hasAddress = !!(p.cep || p.street || p.number || p.city);
  return {
    name: p.name || s(o.customer_name),
    document: p.document || s(o.customer_document),
    phone: p.phone || s(o.customer_phone),
    ...(hasAddress
      ? {
          cep: p.cep,
          street: p.street,
          number: p.number,
          complement: p.complement,
          district: p.district,
          city: p.city,
          state: p.state,
        }
      : {
          cep: s(o.shipping_cep),
          street: s(o.shipping_street),
          number: s(o.shipping_number),
          complement: s(o.shipping_complement),
          district: s(o.shipping_district),
          city: s(o.shipping_city),
          state: s(o.shipping_state),
        }),
  };
}
