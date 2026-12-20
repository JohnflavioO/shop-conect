import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { StoreBlockedGate } from "@/components/portal/StoreBlockedGate";
import { SafeSupportChatButton } from "@/components/portal/SupportChatButton";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ChevronRight,
  Compass,
  LayoutDashboard,
  Lock,
  LogOut,
  Moon,
  Store,
  Sun,
  PanelLeftClose,
  PanelLeftOpen,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { BEWE_STORE_ID } from "@/lib/currentStore";
import { usePanelTheme } from "@/lib/panelTheme";
import { LogoBadge } from "@/components/portal/LogoBadge";
import { DashboardGuide, useDashboardGuide } from "@/components/portal/DashboardGuide";
import { LOYALTY_NAME } from "@/lib/loyalty";
import {
  LOYALTY_LOCKED_TEXT,
  planAlert,
  useMyStoreFeatures,
  useMyStorePlan,
  useStoreSiteUrl,
} from "@/lib/myStorePlan";

export type PortalSection = {
  slug: string;
  label: string;
  icon: LucideIcon;
  group?: string;
  description?: string;
};

/** Nome no topo do painel. Plano ainda carregando ou não lido: nome neutro, nunca quebra. */
export function portalStoreName(
  isBewe: boolean,
  plan: { store_name?: string | null } | null | undefined,
): string {
  if (isBewe) return "Bewê Acessórios";
  const name = plan?.store_name?.trim();
  return name || "Sua loja";
}

export function PortalLayout({
  title,
  base,
  sections,
}: {
  title: string;
  base: "/admin";
  sections: PortalSection[];
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [theme, toggleTheme] = usePanelTheme();
  // Painel com cinzas neutros (ver .admin-neutral em styles.css). Fica no <html> para valer
  // também em janelas e menus flutuantes, e sai ao voltar para a loja.
  useEffect(() => {
    document.documentElement.classList.add("admin-neutral");
    return () => document.documentElement.classList.remove("admin-neutral");
  }, []);
  const adminProfile = useQuery({
    queryKey: ["admin", "portal-sidebar-profile", base],
    enabled: isSupabaseConfigured(),
    queryFn: async () => {
      const { data, error } = await getSupabase().auth.getUser();
      if (error) throw error;
      const user = data.user;
      if (!user) return { id: "", name: "", email: "", avatar: "" };
      const meta = user.user_metadata ?? {};
      const email = user.email ?? "";
      const name = String(
        meta["full_name"] || meta["name"] || meta["display_name"] || email.split("@")[0] || "",
      );
      return {
        id: user.id,
        name,
        email,
        avatar: String(meta["avatar_url"] || meta["picture"] || ""),
      };
    },
    staleTime: 60_000,
    retry: false,
  });
  const guide = useDashboardGuide(adminProfile.data?.id || undefined);
  const myPlan = useMyStorePlan();
  const siteUrl = useStoreSiteUrl();
  const alert = planAlert(myPlan.data);
  // Marca da Bewê só no painel da própria Bewê (sem plano lido: marca neutra).
  const isBewe = myPlan.data?.store_id === BEWE_STORE_ID;
  const features = useMyStoreFeatures();
  // Clube de pontos só aparece para a loja cujo plano inclui.
  // Na Bewê o Clube mantém o nome da marca (Bewê Pontos); nas outras lojas, "Clube de pontos".
  const named = sections.map((s) =>
    s.slug === "pontos-clientes" && isBewe ? { ...s, label: LOYALTY_NAME } : s,
  );
  // Clube fora do plano: o item fica no menu com cadeado e um aviso (não abre a seção).
  // Financeiro: só aparece quando o Super admin libera para a loja.
  const visible = named.filter((s) => s.slug !== "financeiro" || features.data?.finance);
  const lockedSlug = features.data && !features.data.loyalty ? "pontos-clientes" : null;
  const [lockInfo, setLockInfo] = useState(false);
  const storeName = portalStoreName(isBewe, myPlan.data);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const signOut = async () => {
    await qc.cancelQueries();
    qc.clear();
    if (isSupabaseConfigured()) await getSupabase().auth.signOut();
    await navigate({ to: "/painel", replace: true });
  };
  const path = useRouterState({ select: (s) => s.location.pathname });
  const current = named.find((s) => path.startsWith(`${base}/${s.slug}`));
  const groups = [...new Set(visible.map((s) => s.group ?? "Seções"))];
  // Menu: texto firme (600), ícone acompanhando a cor e item ativo na cor de destaque.
  const item =
    "group/item flex items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-[14px] font-semibold text-slate-700 transition-colors hover:bg-sidebar-accent hover:text-slate-900 [&>svg]:text-slate-500 hover:[&>svg]:text-slate-700";
  const active = {
    className:
      "!bg-sidebar-primary/10 !text-sidebar-primary [&>svg]:!text-sidebar-primary shadow-[inset_3px_0_0_var(--sidebar-primary)]",
  };
  const groupLabel =
    "hidden px-3 pb-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400 md:block";

  return (
    <div className="flex min-h-screen flex-col bg-secondary md:flex-row">
      <aside
        className={`flex flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:sticky md:top-0 md:h-screen md:shrink-0 md:overflow-y-auto transition-[width] ${collapsed ? "md:w-[72px]" : "md:w-64"}`}
      >
        <div
          className={`flex items-start justify-between gap-2 border-b border-sidebar-border py-5 ${collapsed ? "px-3" : "px-6"}`}
        >
          {/* Shopconect em destaque; a loja do lojista logo abaixo, menor. */}
          <div className="min-w-0 space-y-3">
            <Link to={base} aria-label="Shopconect — início do painel" className="block">
              {collapsed ? (
                <img
                  src="/shopconect-icone.svg"
                  alt="Shopconect"
                  width={36}
                  height={36}
                  className="size-9"
                />
              ) : (
                <img
                  src={
                    theme === "dark"
                      ? "/shopconect/logo-shopconect.png"
                      : "/shopconect/logo-shopconect-escuro.png"
                  }
                  alt="Shopconect"
                  width={1059}
                  height={237}
                  className="h-8 w-auto"
                  loading="eager"
                />
              )}
            </Link>
            <div
              className="flex min-w-0 items-center gap-2 rounded-lg bg-sidebar-accent/70 px-2 py-1.5"
              title={storeName}
            >
              {myPlan.isLoading ? (
                <span className="h-6 w-24 animate-pulse rounded bg-sidebar-accent" />
              ) : (
                <>
                  {isBewe ? (
                    <LogoBadge src="/bewe-monograma-oficial.png" width={523} height={400} />
                  ) : (
                    <span className="grid size-6 shrink-0 place-items-center rounded bg-[#0b1220] text-xs font-bold text-white">
                      {storeName.trim().slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  {!collapsed && (
                    <span className="truncate text-sm font-semibold text-slate-800">
                      {storeName}
                    </span>
                  )}
                </>
              )}
            </div>
          </div>
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="hidden rounded-md p-1.5 text-sidebar-foreground/60 hover:bg-sidebar-accent md:block"
            aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
          >
            {collapsed ? (
              <PanelLeftOpen className="size-4" />
            ) : (
              <PanelLeftClose className="size-4" />
            )}
          </button>
        </div>
        {!collapsed && (
          <p className="px-6 pt-5 text-[11px] font-bold uppercase tracking-[0.14em] text-sidebar-primary">
            {title}
          </p>
        )}
        <nav className="flex flex-1 gap-1 overflow-x-auto p-3 md:flex-col md:gap-0.5">
          {!collapsed && <p className={`${groupLabel} pt-2`}>Principal</p>}
          <Link
            to={base}
            activeOptions={{ exact: true }}
            className={item}
            activeProps={active}
            title="Visão geral"
          >
            <LayoutDashboard className="size-[18px] shrink-0" />
            {!collapsed && "Visão geral"}
          </Link>
          {groups.map((g) => (
            <div key={g} className="contents md:block">
              {!collapsed && g !== "Principal" && <p className={`${groupLabel} pt-5`}>{g}</p>}
              {visible
                .filter((s) => (s.group ?? "Seções") === g)
                .map((s) =>
                  s.slug === lockedSlug ? (
                    <div key={s.slug}>
                      <button
                        type="button"
                        onClick={() => setLockInfo(!lockInfo)}
                        className={`${item} w-full opacity-70`}
                        title={LOYALTY_LOCKED_TEXT}
                        aria-expanded={lockInfo}
                      >
                        <s.icon className="size-[18px] shrink-0" />
                        {!collapsed && <span className="flex-1 text-left">{s.label}</span>}
                        <Lock className="size-3.5 shrink-0" aria-label="Bloqueado no seu plano" />
                      </button>
                      {lockInfo && !collapsed && (
                        <p className="mx-2 mb-2 rounded-md border bg-white p-2.5 text-xs leading-5 text-slate-600 shadow-sm">
                          {LOYALTY_LOCKED_TEXT}
                        </p>
                      )}
                    </div>
                  ) : (
                    <Link
                      key={s.slug}
                      to={`${base}/$secao`}
                      params={{ secao: s.slug }}
                      className={item}
                      activeProps={active}
                      title={s.label}
                      data-guide={s.slug}
                    >
                      <s.icon className="size-[18px] shrink-0" />
                      {!collapsed && s.label}
                    </Link>
                  ),
                )}
            </div>
          ))}
          {!collapsed && <p className={`${groupLabel} pt-5`}>Ajuda</p>}
          <button
            type="button"
            onClick={guide.start}
            className={`${item} w-full`}
            title="Guia do Dashboard: rever os primeiros passos"
            data-guide="guia"
          >
            <Compass className="size-[18px] shrink-0" />
            {!collapsed && <span className="flex-1 text-left">Guia do Dashboard</span>}
          </button>
        </nav>
        <div className="mt-auto border-t border-sidebar-border p-3">
          <Link
            to={`${base}/$secao`}
            params={{ secao: "conta" }}
            title="Minha conta: dados pessoais, e-mail e senha"
            className={`group flex min-w-0 items-center gap-3 rounded-md transition-colors hover:bg-sidebar-accent ${collapsed ? "justify-center p-1" : "px-2 py-2"}`}
            activeProps={{ className: "bg-sidebar-accent" }}
          >
            <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-sidebar-primary/15 text-sm font-bold text-sidebar-primary">
              {(() => {
                const avatar = adminProfile.data?.avatar;
                const name = adminProfile.data?.name;
                return avatar ? (
                  <img src={avatar} alt="" className="size-full object-cover" />
                ) : name ? (
                  name.trim().slice(0, 1).toUpperCase()
                ) : (
                  <UserRound className="size-4" />
                );
              })()}
            </span>
            {!collapsed && (
              <span className="min-w-0 flex-1">
                <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-sidebar-foreground/45">
                  Logado como
                </span>
                <>
                  <span
                    className="mt-0.5 block truncate text-sm font-semibold"
                    title={adminProfile.data?.name || "Administrador"}
                  >
                    {adminProfile.data?.name ||
                      (adminProfile.isLoading ? "Carregando conta…" : "Administrador")}
                  </span>
                  <span
                    className="block truncate text-xs text-sidebar-foreground/55"
                    title={adminProfile.data?.email || ""}
                  >
                    {adminProfile.data?.email || "Sessão administrativa"}
                  </span>
                </>
              </span>
            )}
            {!collapsed && (
              <ChevronRight className="size-4 shrink-0 text-sidebar-foreground/40 transition group-hover:translate-x-0.5 group-hover:text-sidebar-foreground/70" />
            )}
          </Link>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="border-b bg-card">
          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-5 md:px-10">
            <div>
              <nav
                aria-label="Trilha"
                className="flex items-center gap-1 text-xs text-muted-foreground"
              >
                <Link to={base} className="hover:text-foreground">
                  {title}
                </Link>
                <ChevronRight className="size-3" />
                <span className="text-foreground">{current?.label ?? "Visão geral"}</span>
              </nav>
              <h1 className="mt-1 text-[22px] font-bold tracking-tight">
                {current?.label ?? "Visão geral"}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {current?.description ??
                  "Acompanhe os principais indicadores da operação comercial."}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === "dark" ? "Usar modo claro" : "Usar modo escuro"}
                title={theme === "dark" ? "Modo claro" : "Modo escuro"}
                aria-pressed={theme === "dark"}
                className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-card text-slate-700 shadow-xs hover:bg-secondary"
              >
                {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
              </button>
              <SafeSupportChatButton />
              <a
                href={`${siteUrl}/`}
                data-guide="ver-loja"
                target={siteUrl ? "_blank" : undefined}
                rel={siteUrl ? "noreferrer" : undefined}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-slate-700 shadow-xs hover:bg-secondary"
              >
                <Store className="size-4" /> Ver minha loja
              </a>
              <button
                onClick={() => void signOut()}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-graphite px-3 text-sm font-semibold text-graphite-foreground hover:bg-sidebar-primary"
              >
                <LogOut className="size-4" /> Sair da conta
              </button>
            </div>
          </div>
        </header>
        {alert && (
          <div
            role="status"
            className={`flex items-center gap-3 border-b px-6 py-3 text-sm font-medium md:px-10 ${
              alert.tone === "danger"
                ? "border-red-200 bg-red-50 text-red-800"
                : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
          >
            <AlertTriangle className="size-4 shrink-0" />
            <span>{alert.text}</span>
          </div>
        )}
        <div className="mx-auto max-w-[1440px] p-6 md:px-10 md:py-8">
          <StoreBlockedGate>
            <Outlet />
          </StoreBlockedGate>
        </div>
      </div>
      <DashboardGuide open={guide.open} onClose={guide.close} />
    </div>
  );
}
