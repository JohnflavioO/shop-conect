import { Link } from "@tanstack/react-router";
import { myAdminStoreId } from "@/lib/currentStore";
import {
  ShoppingBag,
  Heart,
  Menu,
  Search,
  X,
  ShieldCheck,
  UserRound,
  LayoutDashboard,
  LogOut,
  Loader2,
  Minus,
  Plus,
  Trash2,
  ArrowRight,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { cartKey, useCart } from "@/lib/cart";
import { useQuery } from "@tanstack/react-query";
import { FooterSocial } from "@/components/shop/FooterSocial";
import { catalogService } from "@/services";
import { categoriesOf } from "@/services/catalog";
import { useCategoryOrder } from "@/lib/useCategoryOrder";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import type { User } from "@supabase/supabase-js";
import { useStoreIdentity } from "@/services/storeIdentity";
import {
  DEFAULT_PROMOTION_MENU_LABEL,
  promotionMenuLabelService,
} from "@/services/promotionMenuLabel";

/**
 * Itens do menu: as categorias cadastradas (até 7) e, depois delas, "Promoção" enquanto
 * houver produto com promoção ativa, na mesma consulta em cache da home.
 */
function useNavCategories(): { label: string; search: { categoria?: string; promocao?: true } }[] {
  const catalog = useQuery({ queryKey: ["catalog"], queryFn: catalogService.list, retry: false });
  const order = useCategoryOrder();
  const products = catalog.data?.products ?? [];
  const categories = categoriesOf(products, order)
    .slice(0, 7)
    .map((category) => ({ label: category, search: { categoria: category } }));
  const promoLabel = useQuery({
    queryKey: ["promotion-menu-label"],
    queryFn: promotionMenuLabelService.get,
    retry: false,
  }).data;
  return products.some((p) => p.originalPrice != null)
    ? [
        ...categories,
        { label: promoLabel ?? DEFAULT_PROMOTION_MENU_LABEL, search: { promocao: true } },
      ]
    : categories;
}

/**
 * Logo da loja. A Bewê usa a arte oficial (`onLight` = versão marrom); as outras lojas,
 * enquanto não enviam um logo, mostram o nome em texto.
 */
export function Logo({ onLight = false }: { onLight?: boolean }) {
  const store = useStoreIdentity();
  if (!store.isBewe)
    return (
      <Link
        to="/"
        className="inline-flex min-w-0 shrink-0 items-center rounded-md py-1 pr-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        aria-label={`${store.name} — início`}
      >
        <span
          className={`max-w-[14rem] truncate text-xl font-bold tracking-tight md:text-2xl ${onLight ? "text-graphite" : "text-white"}`}
        >
          {store.name}
        </span>
      </Link>
    );
  return (
    <Link
      to="/"
      className="group inline-flex shrink-0 items-center justify-start rounded-md py-1 pr-1 md:pr-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      aria-label="Bewê Acessórios — início"
    >
      <img
        src={onLight ? "/bewe-logo-oficial.png" : "/bewe-logo-oficial-branca.png"}
        alt="Bewê Acessórios"
        width={900}
        height={522}
        className="block h-12 w-auto object-contain md:h-14"
        loading="eager"
      />
    </Link>
  );
}

/** Itens do menu de categorias: maiúsculas, legíveis e com sublinhado no ativo. */
const navLink =
  "inline-flex items-center gap-2 border-b-2 border-transparent px-3.5 py-3 text-[13px] font-semibold uppercase tracking-[0.06em] text-graphite transition hover:border-brand hover:text-brand";
const navLinkActive = "!border-brand text-brand";

const linkBase =
  "relative rounded-md px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand";

type AccountDestination = "/admin" | "/meus-pedidos";
type AccountState = { user: User | null; destination: AccountDestination; loading: boolean };
const shortUserName = (user: User | null) => {
  const meta = user?.user_metadata ?? {};
  const raw = String(
    meta["full_name"] || meta["name"] || meta["display_name"] || user?.email?.split("@")[0] || "",
  ).trim();
  return raw.split(" ")[0] || "Minha conta";
};

export function SiteShell({ children }: { children: ReactNode }) {
  const nav = useNavCategories();
  const store = useStoreIdentity();
  const { count, items, drawerOpen, closeDrawer, setQty, remove } = useCart();
  const [open, setOpen] = useState(false);
  const [account, setAccount] = useState<AccountState>({
    user: null,
    destination: "/meus-pedidos",
    loading: true,
  });

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      setAccount({ user: null, destination: "/meus-pedidos", loading: false });
      return;
    }
    const sb = getSupabase();
    let alive = true;
    let requestId = 0;
    const sync = async (user: User | null) => {
      const id = ++requestId;
      if (!user) {
        if (alive) setAccount({ user: null, destination: "/meus-pedidos", loading: false });
        return;
      }
      if (alive) setAccount((prev) => ({ ...prev, user, loading: true }));
      let destination: AccountDestination = "/meus-pedidos";
      try {
        // Equipe da loja: o nome continua levando à conta de cliente; o painel ganha um
        // atalho próprio ("Painel da loja"), para não trocar a compra pelo painel sem querer.
        if (await myAdminStoreId()) destination = "/admin";
      } catch {
        // Sem confirmação de função, mantém o acesso comum à conta.
      }
      if (alive && id === requestId) setAccount({ user, destination, loading: false });
    };
    void sb.auth.getSession().then(({ data }) => sync(data.session?.user ?? null));
    const { data: listener } = sb.auth.onAuthStateChange((_event, session) => {
      void sync(session?.user ?? null);
    });
    return () => {
      alive = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const accountLabel = account.loading
    ? "Carregando"
    : account.user
      ? shortUserName(account.user)
      : "Entrar";
  const accountIcon = account.loading ? (
    <Loader2 className="size-4 animate-spin" />
  ) : (
    <UserRound className="size-4" />
  );
  const accountTo = account.user ? "/meus-pedidos" : "/entrar";
  const isStaff = !!account.user && !account.loading && account.destination === "/admin";
  const panelIconLink = isStaff ? (
    <Link
      to="/admin"
      className="grid size-10 place-items-center rounded-full text-graphite transition hover:bg-graphite/5"
      title="Painel da loja"
      aria-label="Painel da loja"
    >
      <LayoutDashboard className="size-5" />
    </Link>
  ) : null;
  const signOut = async () => {
    if (!isSupabaseConfigured()) return;
    await getSupabase().auth.signOut();
    setOpen(false);
    window.location.assign("/");
  };
  useEffect(() => {
    if (!drawerOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDrawer();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [drawerOpen, closeDrawer]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="sc-shop flex min-h-screen flex-col" data-template={store.template}>
      <div className="sc-topbar bg-graphite text-graphite-foreground">
        <p className="mx-auto flex max-w-7xl items-center justify-center gap-2 px-4 py-2 text-center text-xs font-medium tracking-wide sm:text-[13px]">
          <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
          Compra segura · Enviamos para todo o Brasil
        </p>
      </div>
      <header className="sticky top-0 z-30 shadow-sm">
        {store.template === "moderno" ? (
          <div className="sc-header border-b border-graphite/10 bg-background text-graphite">
            {/* Moderno: logo no centro, busca e ícones nos cantos, menu em pílulas embaixo. */}
            <div className="mx-auto grid min-h-[72px] max-w-7xl grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 sm:px-6">
              <form action="/catalogo" method="get" className="hidden md:flex">
                <label className="flex h-10 w-full max-w-[260px] items-center gap-2 rounded-full bg-secondary px-4 text-slate-600 focus-within:ring-2 focus-within:ring-brand">
                  <Search className="size-4 shrink-0" />
                  <input
                    name="q"
                    type="search"
                    placeholder="Buscar"
                    className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400"
                  />
                </label>
              </form>
              <span className="md:hidden" />
              <div className="justify-self-center">
                <Logo onLight />
              </div>
              <div className="flex items-center justify-end gap-1">
                <Link
                  to={accountTo}
                  className="grid size-10 place-items-center rounded-full text-graphite transition hover:bg-graphite/5"
                  title={account.user ? "Acessar minha conta" : "Entrar"}
                  aria-label={accountLabel}
                >
                  {accountIcon}
                </Link>
                {panelIconLink}
                <Link
                  to="/favoritos"
                  className="hidden size-10 place-items-center rounded-full text-graphite transition hover:bg-graphite/5 sm:grid"
                  aria-label="Meus favoritos"
                >
                  <Heart className="size-5" />
                </Link>
                <Link
                  to="/carrinho"
                  className="relative grid size-10 place-items-center rounded-full text-graphite transition hover:bg-graphite/5"
                  aria-label={
                    count > 0 ? `Carrinho, ${count} ${count === 1 ? "item" : "itens"}` : "Carrinho"
                  }
                >
                  <ShoppingBag className="size-5" strokeWidth={1.8} />
                  {count > 0 && (
                    <span className="absolute right-0.5 top-0.5 grid min-w-4 place-items-center rounded-full bg-brand px-1 text-[10px] font-bold leading-4 text-white">
                      {count}
                    </span>
                  )}
                </Link>
                <button
                  type="button"
                  className="grid size-10 place-items-center rounded-full text-graphite transition hover:bg-graphite/5 md:hidden"
                  onClick={() => setOpen(!open)}
                  aria-label={open ? "Fechar menu" : "Abrir menu"}
                  aria-expanded={open}
                  aria-controls="menu-mobile"
                >
                  {open ? <X className="size-5" /> : <Menu className="size-5" />}
                </button>
              </div>
            </div>
            <nav
              aria-label="Principal"
              className="mx-auto hidden max-w-7xl flex-wrap items-center justify-center gap-2 px-4 pb-3 md:flex"
            >
              <Link
                to="/"
                activeOptions={{ exact: true }}
                className="rounded-full px-4 py-1.5 text-sm font-medium text-graphite/80 transition hover:bg-secondary hover:text-graphite data-[status=active]:bg-graphite data-[status=active]:text-graphite-foreground"
              >
                Início
              </Link>
              {nav.map((n) => (
                <Link
                  key={n.label}
                  to="/catalogo"
                  search={n.search}
                  className="rounded-full px-4 py-1.5 text-sm font-medium text-graphite/80 transition hover:bg-secondary hover:text-graphite data-[status=active]:bg-graphite data-[status=active]:text-graphite-foreground"
                >
                  {n.label}
                </Link>
              ))}
              <Link
                to="/catalogo"
                className="rounded-full px-4 py-1.5 text-sm font-medium text-graphite/80 transition hover:bg-secondary hover:text-graphite data-[status=active]:bg-graphite data-[status=active]:text-graphite-foreground"
              >
                Ver tudo
              </Link>
            </nav>
            <form action="/catalogo" method="get" className="flex px-4 pb-3 md:hidden">
              <input
                name="q"
                type="search"
                placeholder="Buscar produto"
                className="h-10 min-w-0 flex-1 rounded-full bg-secondary px-4 text-sm text-slate-900 outline-none placeholder:text-slate-400"
              />
            </form>
          </div>
        ) : store.template === "minimalista" ? (
          <div className="sc-header border-b border-graphite/10 bg-background text-graphite">
            {/* Minimalista: barra fina, logo à esquerda, menu em texto no meio, ícones à direita. */}
            <div className="mx-auto flex min-h-[64px] max-w-7xl items-center gap-6 px-4 sm:px-8">
              <Logo onLight />
              <nav
                aria-label="Principal"
                className="hidden flex-1 items-center justify-center gap-7 md:flex"
              >
                <Link
                  to="/"
                  activeOptions={{ exact: true }}
                  className="text-[13px] uppercase tracking-[0.14em] text-graphite/70 transition hover:text-graphite data-[status=active]:text-graphite data-[status=active]:underline data-[status=active]:underline-offset-8"
                >
                  Início
                </Link>
                {nav.map((n) => (
                  <Link
                    key={n.label}
                    to="/catalogo"
                    search={n.search}
                    className="text-[13px] uppercase tracking-[0.14em] text-graphite/70 transition hover:text-graphite data-[status=active]:text-graphite data-[status=active]:underline data-[status=active]:underline-offset-8"
                  >
                    {n.label}
                  </Link>
                ))}
                <Link
                  to="/catalogo"
                  className="text-[13px] uppercase tracking-[0.14em] text-graphite/70 transition hover:text-graphite data-[status=active]:text-graphite data-[status=active]:underline data-[status=active]:underline-offset-8"
                >
                  Ver tudo
                </Link>
              </nav>
              <div className="ml-auto flex items-center gap-1 md:ml-0">
                <Link
                  to="/catalogo"
                  className="grid size-10 place-items-center rounded-full text-graphite transition hover:bg-graphite/5"
                  aria-label="Buscar produtos"
                >
                  <Search className="size-5" />
                </Link>
                <Link
                  to={accountTo}
                  className="grid size-10 place-items-center rounded-full text-graphite transition hover:bg-graphite/5"
                  title={account.user ? "Acessar minha conta" : "Entrar"}
                  aria-label={accountLabel}
                >
                  {accountIcon}
                </Link>
                {panelIconLink}
                <Link
                  to="/favoritos"
                  className="hidden size-10 place-items-center rounded-full text-graphite transition hover:bg-graphite/5 sm:grid"
                  aria-label="Meus favoritos"
                >
                  <Heart className="size-5" />
                </Link>
                <Link
                  to="/carrinho"
                  className="relative grid size-10 place-items-center rounded-full text-graphite transition hover:bg-graphite/5"
                  aria-label={
                    count > 0 ? `Carrinho, ${count} ${count === 1 ? "item" : "itens"}` : "Carrinho"
                  }
                >
                  <ShoppingBag className="size-5" strokeWidth={1.8} />
                  {count > 0 && (
                    <span className="absolute right-0.5 top-0.5 grid min-w-4 place-items-center rounded-full bg-brand px-1 text-[10px] font-bold leading-4 text-white">
                      {count}
                    </span>
                  )}
                </Link>
                <button
                  type="button"
                  className="grid size-10 place-items-center rounded-full text-graphite transition hover:bg-graphite/5 md:hidden"
                  onClick={() => setOpen(!open)}
                  aria-label={open ? "Fechar menu" : "Abrir menu"}
                  aria-expanded={open}
                  aria-controls="menu-mobile"
                >
                  {open ? <X className="size-5" /> : <Menu className="size-5" />}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="sc-header bg-sand text-graphite">
            <div className="mx-auto flex min-h-[76px] max-w-7xl items-center gap-5 px-4 py-3 sm:px-6 lg:gap-8">
              <Logo onLight />
              <form
                action="/catalogo"
                method="get"
                className="hidden min-w-0 max-w-[520px] flex-1 md:flex"
              >
                <label className="flex h-11 w-full items-center rounded-lg border border-brand bg-white px-4 text-slate-700 shadow-inner focus-within:ring-2 focus-within:ring-brand">
                  <input
                    name="q"
                    type="search"
                    placeholder="Digite o que você procura"
                    className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400"
                  />
                  <button
                    type="submit"
                    aria-label="Buscar produtos"
                    className="ml-2 grid size-8 shrink-0 place-items-center rounded-md text-slate-700 transition hover:bg-slate-100"
                  >
                    <Search className="size-5" />
                  </button>
                </label>
              </form>
              <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-5">
                <Link
                  to={accountTo}
                  className="flex h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-graphite transition hover:bg-graphite/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  title={account.user ? "Acessar minha conta" : "Entrar"}
                >
                  <span className="grid size-9 place-items-center rounded-full border border-graphite/60 text-brand">
                    {accountIcon}
                  </span>
                  <span className="hidden max-w-[105px] truncate sm:inline">{accountLabel}</span>
                </Link>
                {isStaff && (
                  <Link
                    to="/admin"
                    className="hidden h-10 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-graphite/90 transition hover:bg-graphite/5 lg:inline-flex"
                    title="Painel da loja"
                  >
                    <LayoutDashboard className="size-4" /> Painel
                  </Link>
                )}
                <Link
                  to="/favoritos"
                  className="hidden size-10 place-items-center rounded-lg text-graphite/90 transition hover:bg-graphite/5 hover:text-brand sm:grid"
                  aria-label="Meus favoritos"
                >
                  <Heart className="size-5" />
                </Link>
                {account.user && !account.loading && (
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className="hidden h-10 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-graphite/90 transition hover:bg-graphite/5 lg:inline-flex"
                    aria-label="Sair da conta"
                  >
                    <LogOut className="size-4" /> Sair
                  </button>
                )}
                <Link
                  to="/carrinho"
                  className="relative flex h-11 items-center gap-2 rounded-lg px-2 text-graphite transition hover:bg-graphite/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  aria-label={
                    count > 0 ? `Carrinho, ${count} ${count === 1 ? "item" : "itens"}` : "Carrinho"
                  }
                >
                  <span className="relative">
                    <ShoppingBag className="size-6" strokeWidth={1.8} />
                    <span className="absolute -right-2 -top-2 grid min-w-5 place-items-center rounded-full bg-brand px-1 text-[10px] font-extrabold leading-5 text-white">
                      {count}
                    </span>
                  </span>
                  <span className="hidden text-left sm:block">
                    <span className="block text-sm font-semibold leading-4">Carrinho</span>
                    <span className="text-[11px] text-muted-foreground">Suas compras</span>
                  </span>
                </Link>
                <button
                  type="button"
                  className="grid size-10 place-items-center rounded-lg border border-graphite/25 text-graphite transition hover:bg-graphite/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand md:hidden"
                  onClick={() => setOpen(!open)}
                  aria-label={open ? "Fechar menu" : "Abrir menu"}
                  aria-expanded={open}
                  aria-controls="menu-mobile"
                >
                  {open ? <X className="size-5" /> : <Menu className="size-5" />}
                </button>
              </div>
            </div>
            <div className="border-t border-graphite/10 bg-white">
              <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
                <nav
                  aria-label="Principal"
                  className="hidden min-h-12 flex-1 flex-wrap items-center justify-center gap-x-1 md:flex"
                >
                  <Link
                    to="/"
                    activeOptions={{ exact: true }}
                    className={navLink}
                    activeProps={{ className: navLinkActive }}
                  >
                    <Menu className="size-4" aria-hidden="true" /> Início
                  </Link>
                  {nav.map((n) => (
                    <Link
                      key={n.label}
                      to="/catalogo"
                      search={n.search}
                      className={navLink}
                      activeProps={{ className: navLinkActive }}
                    >
                      {n.label}
                    </Link>
                  ))}
                  <Link to="/catalogo" className={navLink}>
                    Ver tudo
                  </Link>
                </nav>
                <form
                  action="/catalogo"
                  method="get"
                  className="flex min-w-0 flex-1 py-2 md:hidden"
                >
                  <input
                    name="q"
                    type="search"
                    placeholder="Buscar produto"
                    className="h-9 min-w-0 flex-1 rounded-lg border border-graphite/15 bg-white px-3 text-sm text-slate-900 outline-none placeholder:text-slate-400"
                  />
                  <button
                    type="submit"
                    aria-label="Buscar"
                    className="ml-2 grid size-9 place-items-center rounded-lg bg-brand text-white"
                  >
                    <Search className="size-4" />
                  </button>
                </form>
              </div>
            </div>
          </div>
        )}
        {open && (
          <nav
            id="menu-mobile"
            aria-label="Principal"
            className="border-t border-graphite/10 bg-sand px-4 pb-5 pt-2 text-graphite md:hidden"
          >
            {nav.map((n) => (
              <Link
                key={n.label}
                to="/catalogo"
                search={n.search}
                onClick={() => setOpen(false)}
                className="flex min-h-12 items-center rounded-md px-3 text-base font-semibold text-graphite/90 hover:bg-graphite/5"
                activeProps={{
                  className:
                    "flex min-h-12 items-center rounded-md border-l-2 border-brand bg-graphite/10 px-3 text-base font-semibold text-graphite",
                }}
              >
                {n.label}
              </Link>
            ))}
            <Link
              to="/favoritos"
              onClick={() => setOpen(false)}
              className="flex h-12 items-center gap-3 px-3 text-base font-medium text-graphite/90 hover:text-brand"
            >
              <Heart className="size-4" /> Meus favoritos
            </Link>
            <Link
              to={accountTo}
              onClick={() => setOpen(false)}
              className="mt-1 flex h-12 items-center gap-3 border-y border-graphite/10 px-3 text-base font-medium text-graphite/90"
            >
              {accountIcon} {accountLabel}
            </Link>
            {isStaff && (
              <Link
                to="/admin"
                onClick={() => setOpen(false)}
                className="flex h-12 items-center gap-3 border-b border-graphite/10 px-3 text-base font-medium text-graphite/90"
              >
                <LayoutDashboard className="size-4" /> Painel da loja
              </Link>
            )}
            {account.user && !account.loading && (
              <button
                type="button"
                onClick={() => void signOut()}
                className="mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-md border border-graphite/20 text-base font-semibold"
                aria-label="Sair da conta"
              >
                <LogOut className="size-4" /> Sair da conta
              </button>
            )}
          </nav>
        )}
      </header>
      <main className="flex-1">{children}</main>
      {drawerOpen && (
        <div className="fixed inset-0 z-[80]" role="presentation">
          <button
            type="button"
            aria-label="Fechar carrinho"
            onClick={closeDrawer}
            className="absolute inset-0 cursor-default bg-slate-950/55 backdrop-blur-[2px] animate-in fade-in duration-200"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="slide-cart-title"
            className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-white shadow-2xl animate-in slide-in-from-right duration-300"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-5">
              <div className="flex items-center gap-3">
                <span className="grid size-11 place-items-center rounded-xl bg-orange-100 text-brand-strong">
                  <ShoppingBag className="size-5" />
                </span>
                <div>
                  <h2 id="slide-cart-title" className="text-lg font-extrabold text-slate-900">
                    Seu carrinho
                  </h2>
                  <p className="text-xs text-slate-500">
                    {count} {count === 1 ? "item" : "itens"} adicionados
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeDrawer}
                aria-label="Fechar carrinho"
                className="grid size-10 place-items-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="size-5" />
              </button>
            </div>
            {items.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
                <ShoppingBag className="size-12 text-slate-300" />
                <p className="mt-4 font-bold text-slate-900">Seu carrinho está vazio</p>
                <p className="mt-1 text-sm text-slate-500">
                  Adicione produtos para continuar sua compra.
                </p>
                <button
                  type="button"
                  onClick={closeDrawer}
                  className="mt-5 rounded-lg bg-brand px-5 py-3 text-sm font-bold text-white hover:bg-brand-strong"
                >
                  Explorar produtos
                </button>
              </div>
            ) : (
              <>
                <div className="flex-1 overflow-y-auto px-5">
                  <div className="flex items-center justify-between border-b border-slate-100 py-4 text-xs text-slate-500">
                    <span>Produtos adicionados</span>
                    <Link
                      to="/carrinho"
                      onClick={closeDrawer}
                      className="font-semibold text-brand-strong hover:underline"
                    >
                      Ver carrinho completo
                    </Link>
                  </div>
                  <ul className="divide-y divide-slate-100">
                    {items.map((item) => (
                      <li key={cartKey(item)} className="flex gap-3 py-5">
                        <div className="size-20 shrink-0 overflow-hidden rounded-xl border border-slate-100 bg-slate-50">
                          {item.image ? (
                            <img
                              src={item.image}
                              alt={item.name}
                              className="size-full object-contain"
                            />
                          ) : (
                            <div className="grid size-full place-items-center">
                              <ShoppingBag className="size-7 text-slate-300" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <Link
                            to="/produto/$slug"
                            params={{ slug: item.slug }}
                            onClick={closeDrawer}
                            className="line-clamp-2 text-sm font-bold leading-5 text-slate-900 hover:text-brand-strong"
                          >
                            {item.name}
                          </Link>
                          {item.color && (
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              Cor: {item.color}
                            </p>
                          )}
                          <p className="mt-1 text-xs text-slate-500">
                            Preço e disponibilidade confirmados no checkout
                          </p>
                          <div className="mt-3 flex items-center justify-between gap-3">
                            <div className="inline-flex h-9 items-center overflow-hidden rounded-lg border border-slate-200">
                              <button
                                type="button"
                                aria-label="Diminuir quantidade"
                                disabled={item.qty <= 1}
                                onClick={() => setQty(cartKey(item), item.qty - 1)}
                                className="grid size-9 place-items-center text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                              >
                                <Minus className="size-3.5" />
                              </button>
                              <span className="min-w-8 text-center text-xs font-bold tabular-nums">
                                {item.qty}
                              </span>
                              <button
                                type="button"
                                aria-label="Aumentar quantidade"
                                disabled={item.maxQty != null && item.qty >= item.maxQty}
                                onClick={() => setQty(cartKey(item), item.qty + 1)}
                                className="grid size-9 place-items-center text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                              >
                                <Plus className="size-3.5" />
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => remove(cartKey(item))}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-400 transition hover:text-red-600"
                            >
                              <Trash2 className="size-3.5" /> Remover
                            </button>
                          </div>
                          {item.maxQty != null && (
                            <p className="mt-1.5 text-[11px] text-slate-400">
                              Estoque disponível: {item.maxQty}
                            </p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="border-t border-slate-200 bg-slate-50 px-5 py-5">
                  <p className="text-xs leading-5 text-slate-500">
                    O valor final, descontos aplicáveis e opções de frete serão apresentados na
                    finalização da compra.
                  </p>
                  <Link
                    to="/carrinho"
                    onClick={closeDrawer}
                    className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-800 transition hover:border-brand hover:text-brand-strong"
                  >
                    Ver e editar carrinho
                  </Link>
                  <Link
                    to="/checkout"
                    onClick={closeDrawer}
                    className="mt-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand text-sm font-extrabold text-white shadow-lg shadow-orange-200 transition hover:bg-brand-strong"
                  >
                    Finalizar compra <ArrowRight className="size-4" />
                  </Link>
                  <button
                    type="button"
                    onClick={closeDrawer}
                    className="mt-3 w-full py-1 text-xs font-semibold text-slate-500 hover:text-slate-900"
                  >
                    Continuar comprando
                  </button>
                </div>
              </>
            )}
          </aside>
        </div>
      )}
      <footer className="border-t border-graphite/10 bg-sand text-graphite">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-4 lg:py-14">
          <div className="lg:col-span-2">
            <Logo onLight />
            <p className="mt-4 max-w-sm text-sm leading-6 text-muted-foreground">
              {store.isBewe
                ? "Acessórios escolhidos com carinho para compor o seu estilo, com compra segura e entrega para todo o Brasil."
                : "Compra segura e entrega para todo o Brasil."}
            </p>
            <p className="mt-5 inline-flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <ShieldCheck className="size-4 text-brand" /> Não informe senhas ou dados de pagamento
              fora dos fluxos oficiais.
            </p>
            <FooterSocial />
          </div>
          <div className="text-sm">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-graphite">Loja</p>
            <Link
              to="/catalogo"
              className="mt-4 block text-muted-foreground transition hover:text-brand"
            >
              Catálogo de produtos
            </Link>
            <Link
              to="/carrinho"
              className="mt-2.5 block text-muted-foreground transition hover:text-brand"
            >
              Meu carrinho
            </Link>
            <Link
              to="/meus-pedidos"
              className="mt-2.5 block text-muted-foreground transition hover:text-brand"
            >
              Meus pedidos
            </Link>
            {store.loyalty && (
              <Link
                to="/meus-pontos"
                className="mt-2.5 block text-muted-foreground transition hover:text-brand"
              >
                Programa de pontos
              </Link>
            )}
          </div>
          <div className="text-sm">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-graphite">
              Minha conta
            </p>
            <Link
              to="/cadastro"
              className="mt-4 block text-muted-foreground transition hover:text-brand"
            >
              Criar conta
            </Link>
            <Link
              to="/entrar"
              className="mt-2.5 block text-muted-foreground transition hover:text-brand"
            >
              Acessar minha conta
            </Link>
          </div>
        </div>
        <div className="border-t border-graphite/10">
          <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <span>
              © {new Date().getFullYear()} {store.name}. Todos os direitos reservados.
            </span>
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="size-3.5" /> Conexão via HTTPS
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
