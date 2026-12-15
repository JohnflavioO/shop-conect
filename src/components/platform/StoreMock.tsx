import { Check, Heart, Search, ShoppingBag, User } from "lucide-react";

/**
 * Telas de uma loja fictícia ("Loja Exemplo"), montadas em HTML para o site oficial.
 * Tudo é exemplo: nomes, preços e pedido não são de cliente real. As medidas usam a largura
 * do próprio quadro (cqi), então a tela encolhe inteira, como uma captura.
 */

const PRODUCTS = [
  {
    name: "Bolsa de couro",
    price: "R$ 189,00",
    img: "/shopconect/exemplo/bolsa.webp",
    w: 640,
    h: 707,
  },
  {
    name: "Sapato social",
    price: "R$ 249,00",
    img: "/shopconect/exemplo/sapato.webp",
    w: 640,
    h: 427,
  },
  {
    name: "Perfume 50 ml",
    price: "R$ 129,00",
    img: "/shopconect/exemplo/perfume.webp",
    w: 640,
    h: 480,
  },
  {
    name: "Vaso de cerâmica",
    price: "R$ 89,00",
    img: "/shopconect/exemplo/vaso.webp",
    w: 640,
    h: 963,
  },
];
const CATEGORIES = ["Bolsas", "Calçados", "Perfumes", "Casa"];

function Wordmark() {
  return <span className="m-wordmark">Loja Exemplo</span>;
}

/** A vitrine no computador: cabeçalho, categorias e a grade de produtos. */
export function DesktopCatalogMock() {
  return (
    <div className="mock mock--desk" aria-hidden="true">
      <div className="m-top">Loja de exemplo</div>
      <div className="m-head">
        <Wordmark />
        <div className="m-search">
          <span>Buscar produto</span>
          <Search />
        </div>
        <div className="m-icons">
          <User />
          <Heart />
          <ShoppingBag />
        </div>
      </div>
      <div className="m-cats">
        {CATEGORIES.map((c, i) => (
          <span key={c} className={i === 0 ? "is-on" : undefined}>
            {c}
          </span>
        ))}
      </div>
      <div className="m-body">
        <p className="m-title">Novidades</p>
        <div className="m-grid">
          {PRODUCTS.map((p) => (
            <div key={p.name} className="m-card">
              <div className="m-thumb">
                <img src={p.img} alt="" width={p.w} height={p.h} />
                <Heart className="m-fav" />
              </div>
              <p className="m-name">{p.name}</p>
              <p className="m-price">{p.price}</p>
              <span className="m-buy">Comprar</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** O produto no celular, com a escolha de cor e o botão de carrinho. */
export function PhoneProductMock() {
  return (
    <div className="mock mock--phone" aria-hidden="true">
      <div className="m-head m-head--phone">
        <Wordmark />
        <ShoppingBag />
      </div>
      <div className="m-phone-img">
        <img src="/shopconect/exemplo/bolsa.webp" alt="" width={640} height={707} />
      </div>
      <div className="m-phone-info">
        <p className="m-crumb">Bolsas</p>
        <p className="m-pname">Bolsa de couro</p>
        <p className="m-pprice">R$ 189,00</p>
        <p className="m-label">Cor</p>
        <div className="m-swatches">
          <span className="m-chip is-on">Preto</span>
          <span className="m-chip">Caramelo</span>
        </div>
      </div>
      <div className="m-phone-bar">
        <span className="m-buy">Adicionar ao carrinho</span>
      </div>
    </div>
  );
}

/** A página do produto no computador: variação, cupom e carrinho. */
export function DesktopProductMock() {
  return (
    <div className="mock mock--desk" aria-hidden="true">
      <div className="m-head">
        <Wordmark />
        <div className="m-search">
          <span>Buscar produto</span>
          <Search />
        </div>
        <div className="m-icons">
          <Heart />
          <ShoppingBag />
        </div>
      </div>
      <div className="m-product">
        <div className="m-product__img">
          <img
            src="/shopconect/exemplo/sapato.webp"
            alt=""
            width={640}
            height={427}
            loading="lazy"
          />
        </div>
        <div className="m-product__info">
          <p className="m-crumb">Calçados</p>
          <p className="m-pname">Sapato social</p>
          <p className="m-pprice">R$ 249,00</p>
          <p className="m-label">Tamanho</p>
          <div className="m-swatches">
            {["39", "40", "41", "42"].map((s, i) => (
              <span key={s} className={`m-chip ${i === 1 ? "is-on" : ""}`}>
                {s}
              </span>
            ))}
          </div>
          <p className="m-stock">Em estoque</p>
          <span className="m-buy m-buy--wide">Adicionar ao carrinho</span>
          <div className="m-coupon">
            <span>Cupom de desconto</span>
            <span className="m-coupon__btn">Aplicar</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** O pedido no celular do cliente: as etapas até a retirada na loja. */
export function PhoneOrderMock() {
  const steps = ["Pedido recebido", "Pagamento aprovado", "Pronto para retirada"];
  return (
    <div className="mock mock--phone" aria-hidden="true">
      <div className="m-head m-head--phone">
        <Wordmark />
        <User />
      </div>
      <div className="m-phone-info">
        <p className="m-crumb">Meus pedidos</p>
        <p className="m-pname">Pedido 1024</p>
        <div className="m-order">
          <img
            src="/shopconect/exemplo/perfume.webp"
            alt=""
            width={640}
            height={480}
            loading="lazy"
          />
          <div>
            <p className="m-name">Perfume 50 ml</p>
            <p className="m-label">Retirada na loja</p>
          </div>
        </div>
        <ol className="m-steps">
          {steps.map((s) => (
            <li key={s}>
              <Check />
              {s}
            </li>
          ))}
        </ol>
        <p className="m-notice">Seu pedido está pronto. Pode vir buscar.</p>
      </div>
    </div>
  );
}

/** O painel do lojista: logo, cores, template e endereço da loja. */
export function PanelMock() {
  const nav = ["Pedidos", "Produtos", "Clientes", "Aparência", "Domínio"];
  return (
    <div className="mock mock--desk mock--panel" aria-hidden="true">
      <div className="m-side">
        <span className="m-side__brand">Painel</span>
        {nav.map((n) => (
          <span key={n} className={n === "Aparência" ? "is-on" : undefined}>
            {n}
          </span>
        ))}
      </div>
      <div className="m-panel">
        <p className="m-title">Aparência da loja</p>
        <div className="m-row">
          <p className="m-label">Logo</p>
          <div className="m-logo">
            <Wordmark />
          </div>
        </div>
        <div className="m-row">
          <p className="m-label">Cores</p>
          <div className="m-colors">
            <span className="m-color m-color--1 is-on" />
            <span className="m-color m-color--2" />
            <span className="m-color m-color--3" />
            <span className="m-color m-color--4" />
          </div>
        </div>
        <div className="m-row">
          <p className="m-label">Template da vitrine</p>
          <div className="m-templates">
            {["Clássico", "Moderno", "Minimalista"].map((t, i) => (
              <span key={t} className={`m-template ${i === 1 ? "is-on" : ""}`}>
                <span className="m-template__pic" />
                {t}
              </span>
            ))}
          </div>
        </div>
        <div className="m-row">
          <p className="m-label">Endereço</p>
          <p className="m-domain">lojaexemplo.shopconect.com.br</p>
        </div>
        <span className="m-buy m-save">Salvar</span>
      </div>
    </div>
  );
}

/** Créditos das fotos de produto usadas nas telas de exemplo (Wikimedia Commons). */
export const MOCK_PHOTO_CREDITS = [
  {
    href: "https://commons.wikimedia.org/wiki/File:Handmade_historical_medieval_reconstruction_bag_02.jpg",
    label: "Anastasiya Lvova (CC BY-SA 4.0)",
  },
  {
    href: "https://commons.wikimedia.org/wiki/File:Mens%27_ballroom_shoes,_Eurodance_CZ.jpg",
    label: "Martin Kozák (domínio público)",
  },
  {
    href: "https://commons.wikimedia.org/wiki/File:Perfume_glass_bottle.jpg",
    label: "Santeri Viinamäki (CC BY-SA 4.0)",
  },
  {
    href: "https://commons.wikimedia.org/wiki/File:Keramik_Vase_BW_2026-04-04_18-45-36.jpg",
    label: "Berthold Werner (CC BY-SA 4.0)",
  },
];
