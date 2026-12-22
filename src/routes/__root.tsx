import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  allowedOnPlatform,
  onPlatformHost,
  PLATFORM_ALIASES,
  routeForHost,
} from "@/lib/platformHost";
import { currentHost, resolveStoreId } from "@/lib/currentStore";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  redirect,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { isStaleChunkError, reloadForNewVersion } from "@/lib/chunkRecovery";

import { Toaster } from "@/components/ui/sonner";
import { CartProvider } from "@/lib/cart";
import appCss from "../styles.css?url";
import { StorefrontNotifications } from "@/components/shop/StorefrontNotifications";
import { StorefrontWebchat } from "@/components/shop/StorefrontWebchat";
import { AnalyticsConsent } from "@/components/shop/AnalyticsConsent";
import { StoreVisit } from "@/components/shop/StoreVisit";
import { DEFAULT_THEME, themeCss } from "@/lib/storeTheme";
import {
  fetchStoreIdentity,
  STORE_IDENTITY_KEY,
  useStoreIdentity,
  type StoreIdentity,
} from "@/services/storeIdentity";
import { fetchStoreTheme, STORE_THEME_KEY } from "@/services/storeTheme";
import { fetchStoreContact, STORE_CONTACT_KEY } from "@/services/storeContact";
import { WhatsAppBubble } from "@/components/shop/WhatsAppBubble";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Página não encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          O endereço que você abriu não existe ou mudou de lugar.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Voltar ao início
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const stale = isStaleChunkError(error);
  useEffect(() => {
    console.error(error);
    // Aba aberta durante um deploy: recarrega sozinha para pegar a versão nova.
    if (stale) reloadForNewVersion();
  }, [error, stale]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {stale ? "O site foi atualizado" : "Esta página não carregou"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {stale
            ? "Há uma versão nova enquanto esta aba estava aberta. Recarregue para continuar."
            : "Algo deu errado do nosso lado. Tente de novo ou volte ao início."}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              if (stale) {
                window.location.reload();
                return;
              }
              void router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {stale ? "Recarregar" : "Tentar de novo"}
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Voltar ao início
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: (ctx) => {
    const loaded = ctx.loaderData as
      { platform?: boolean; noStore?: boolean; store?: StoreIdentity } | undefined;
    const platform = loaded?.platform === true;
    const store = loaded?.store;
    // Só a loja Bewê recebe a marca da Bewê; sem loja, é a Shopconect.
    const bewe = store?.isBewe === true;
    const name = store?.name || "Shopconect";
    return {
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1" },
        { title: bewe ? "Bewê Acessórios" : name },
        {
          name: "description",
          content: bewe
            ? "Bewê Acessórios: acessórios com estilo, compra segura e entrega para todo o Brasil."
            : store
              ? `${name}: compra segura e entrega para todo o Brasil.`
              : "Shopconect: plataforma de lojas virtuais.",
        },
        { name: "theme-color", content: platform ? "#0b1220" : bewe ? "#3b2a20" : "#111827" },
      ],
      links: [
        { rel: "preconnect", href: "https://fonts.googleapis.com" },
        { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
        {
          rel: "stylesheet",
          href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Jost:wght@400;500;600;700&display=swap",
        },
        {
          rel: "stylesheet",
          href: appCss,
        },
        ...(platform || !bewe
          ? [{ rel: "icon", href: "/shopconect-icone.svg", type: "image/svg+xml" }]
          : [
              { rel: "icon", href: "/favicon.ico", sizes: "any" },
              { rel: "icon", href: "/bewe-icone-32.png", type: "image/png", sizes: "32x32" },
              { rel: "icon", href: "/bewe-icone-192.png", type: "image/png", sizes: "192x192" },
              { rel: "apple-touch-icon", href: "/bewe-icone-180.png" },
              { rel: "manifest", href: "/site.webmanifest" },
            ]),
      ],
    };
  },
  // Cores e contato da loja já no HTML do servidor: a página não pisca com as cores padrão
  // e o rodapé chega com as redes sociais.
  // Domínio da plataforma (Shopconect): só a landing e a Central; o resto volta para o início.
  loader: async ({ context, location }) => {
    if (onPlatformHost()) {
      // Atalhos diretos: lojista entra pelo painel e cria a loja em /criar-loja.
      const alias = PLATFORM_ALIASES[location.pathname.replace(/\/+$/, "")];
      if (alias) throw redirect({ href: alias });
      if (!allowedOnPlatform(location.pathname)) throw redirect({ to: "/" });
      return { platform: true };
    }
    // Endereço que não é de loja nenhuma: aviso claro, nunca a vitrine de um cliente.
    const route = await routeForHost(currentHost() ?? "", () => resolveStoreId());
    if (route.kind === "no-store") return { platform: false, noStore: true };
    const [store] = await Promise.all([
      context.queryClient.ensureQueryData({
        queryKey: STORE_IDENTITY_KEY,
        queryFn: fetchStoreIdentity,
        staleTime: 5 * 60_000,
      }),
      context.queryClient.ensureQueryData({
        queryKey: STORE_THEME_KEY,
        queryFn: fetchStoreTheme,
        staleTime: 5 * 60_000,
      }),
      context.queryClient.ensureQueryData({
        queryKey: STORE_CONTACT_KEY,
        queryFn: fetchStoreContact,
        staleTime: 5 * 60_000,
      }),
    ]);
    return { platform: false, store };
  },
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  // Páginas da Shopconect: cinzas frios no corpo inteiro (inclusive menus e avisos flutuantes).
  const platform = useRouterState({
    select: (s) =>
      (s.matches[0]?.loaderData as { platform?: boolean } | undefined)?.platform === true,
  });
  return (
    <html lang="pt-BR">
      <head>
        <HeadContent />
      </head>
      <body className={platform ? "platform-ui" : undefined}>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

/** Carregamento entre páginas com o B da Bewê (ver .route-loader em styles.css). */
function RouteLoadingIndicator() {
  const store = useStoreIdentity();
  if (!store.isBewe)
    return (
      <div className="route-loader" role="status" aria-label="Carregando página">
        <span className="size-8 animate-spin rounded-full border-2 border-graphite/20 border-t-graphite" />
      </div>
    );
  return (
    <div className="route-loader" role="status" aria-label="Carregando página">
      <div className="route-loader__mark" aria-hidden="true">
        <span className="route-loader__b route-loader__b--ghost" />
        <span className="route-loader__b route-loader__b--draw" />
      </div>
    </div>
  );
}

/** Aplica as cores escolhidas em Aparência (o painel admin continua neutro). */
function StoreThemeStyle() {
  const { data } = useQuery({
    queryKey: STORE_THEME_KEY,
    queryFn: fetchStoreTheme,
    staleTime: 5 * 60_000,
  });
  const css = themeCss(data ?? DEFAULT_THEME);
  return css ? <style id="store-theme">{css}</style> : null;
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const loaded = Route.useLoaderData() as { platform?: boolean; noStore?: boolean } | undefined;
  const platform = loaded?.platform === true;
  const navigationStatus = useRouterState({ select: (state) => state.status });
  const isNavigating = navigationStatus === "pending";

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      {loaded?.noStore ? (
        <NoStoreHere />
      ) : platform ? (
        <>
          <Outlet />
          <Toaster />
        </>
      ) : (
        <>
          <StoreThemeStyle />
          <CartProvider>
            {isNavigating && <RouteLoadingIndicator />}
            <Outlet />
            <StorefrontNotifications />
            <StorefrontWebchat />
            <WhatsAppBubble />
            <AnalyticsConsent />
            <StoreVisit />
            <Toaster />
          </CartProvider>
        </>
      )}
    </QueryClientProvider>
  );
}

/** Endereço sem loja cadastrada: não abre nenhuma vitrine. */
function NoStoreHere() {
  return (
    <main className="platform-ui flex min-h-screen items-center justify-center bg-white px-5 text-[#0b1220]">
      <div className="max-w-md">
        <h1 className="text-2xl font-bold tracking-tight">Nenhuma loja neste endereço</h1>
        <p className="mt-3 text-slate-600">
          Este endereço não está ligado a nenhuma loja da Shopconect. Confira o endereço digitado ou
          fale com a loja que você procura.
        </p>
        <a
          href="https://www.shopconect.com.br"
          className="mt-6 inline-flex h-11 items-center rounded-md bg-[#1fcf96] px-5 font-semibold text-[#0b1220]"
        >
          Ir para a Shopconect
        </a>
      </div>
    </main>
  );
}
