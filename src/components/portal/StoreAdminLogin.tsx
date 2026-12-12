import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AlertCircle, Loader2, LockKeyhole } from "lucide-react";
import { PasswordField } from "@/components/auth/PasswordField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authService } from "@/services";
import { myAdminStoreId } from "@/lib/currentStore";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

/** Entrada única dos lojistas (shopconect.com.br/painel): a loja vem da conta. */
export function StoreAdminLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const mutation = useMutation({
    mutationFn: () => authService.login(email, password, true),
    onSuccess: async () => {
      setPassword("");
      await navigate({ to: "/admin", replace: true });
    },
    onError: () => setPassword(""),
    gcTime: 0,
  });

  // Quem já está logado como lojista vai direto para o painel.
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    let active = true;
    void (async () => {
      const { data } = await getSupabase().auth.getSession();
      if (!data.session) return;
      const store = await myAdminStoreId().catch(() => null);
      if (active && store) void navigate({ to: "/admin", replace: true });
    })();
    return () => {
      active = false;
    };
  }, [navigate]);

  return (
    <div className="platform-ui min-h-screen bg-white text-[#0b1220] antialiased">
      <header className="border-b border-white/10 bg-[#0b1220] text-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <a href="/" aria-label="Shopconect, início">
            <img
              src="/shopconect/logo-shopconect.png"
              alt="Shopconect"
              width={1058}
              height={236}
              className="h-7 w-auto"
            />
          </a>
          <a
            href="/criar-loja"
            className="inline-flex h-9 items-center rounded-md bg-[#1fcf96] px-4 text-sm font-semibold text-[#0b1220] hover:bg-[#19b884]"
          >
            Criar minha loja
          </a>
        </div>
      </header>
      <main className="mx-auto grid max-w-6xl gap-12 px-5 py-12 md:grid-cols-12 md:py-20">
        <section className="md:col-span-5">
          <h1 className="text-[30px] font-bold leading-tight tracking-tight">Entrar no painel</h1>
          <p className="mt-2 text-slate-600">
            Use o e-mail e a senha da sua conta. O painel abre direto na sua loja.
          </p>
          <form
            className="mt-8 space-y-5"
            onSubmit={(event) => {
              event.preventDefault();
              mutation.mutate();
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="admin-email">E-mail</Label>
              <Input
                id="admin-email"
                type="email"
                autoComplete="username"
                required
                disabled={mutation.isPending}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="h-11 bg-white focus-visible:ring-[#1fcf96]/40"
                placeholder="voce@sualoja.com.br"
              />
            </div>
            <div className="space-y-2">
              <PasswordField
                id="admin-password"
                label="Senha"
                autoComplete="current-password"
                required
                disabled={mutation.isPending}
                value={password}
                onChange={setPassword}
                className="bg-white focus-visible:ring-[#1fcf96]/40"
                placeholder="Sua senha"
                showGenerator={false}
                showStrength={false}
              />
            </div>
            <div className="-mt-2 text-right">
              <Link
                to="/recuperar-senha"
                className="text-sm font-medium text-[#0a7d57] underline-offset-4 hover:underline"
              >
                Esqueci minha senha
              </Link>
            </div>
            {mutation.isError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                {mutation.error.message}
              </div>
            )}
            <Button
              type="submit"
              className="h-11 w-full bg-[#0b1220] font-semibold text-white hover:bg-[#1e293b]"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> Entrando…
                </>
              ) : (
                <>
                  <LockKeyhole className="size-4" /> Entrar
                </>
              )}
            </Button>
          </form>
          <p className="mt-8 border-t border-slate-200 pt-5 text-sm text-slate-600">
            Ainda não tem loja?{" "}
            <a
              href="/criar-loja"
              className="font-semibold text-[#0a7d57] underline-offset-4 hover:underline"
            >
              Crie a sua
            </a>
          </p>
        </section>
        <aside className="border-t border-slate-200 pt-8 md:col-span-6 md:col-start-7 md:border-l md:border-t-0 md:pl-12 md:pt-0">
          <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-[#0a7d57]">
            No painel
          </h2>
          <ul className="mt-4 divide-y divide-slate-200 border-y border-slate-200 text-[15px] text-slate-700">
            <li className="py-3">Pedidos e clientes da loja</li>
            <li className="py-3">Produtos, estoque e cupons</li>
            <li className="py-3">Logo, cores, banners e domínio</li>
          </ul>
          <p className="mt-5 text-sm text-slate-500">
            Cada conta abre só o painel da própria loja.
          </p>
        </aside>
      </main>
    </div>
  );
}
