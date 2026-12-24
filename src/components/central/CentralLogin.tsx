import { useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Loader2, LockKeyhole } from "lucide-react";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { isPlatformAdmin } from "@/lib/currentStore";

/** Login da Central: só entra quem é administrador da plataforma. */
export function CentralLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (!isSupabaseConfigured()) return setError("O sistema ainda não está configurado.");
    setLoading(true);
    try {
      const sb = getSupabase();
      const { error: signInError } = await sb.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      setPassword("");
      if (signInError) {
        setError(
          /Email not confirmed/.test(signInError.message)
            ? "Confirme seu e-mail antes de entrar."
            : "E-mail ou senha inválidos.",
        );
        return;
      }
      if (!(await isPlatformAdmin())) {
        await sb.auth.signOut();
        setError("Esta conta não tem acesso à Central.");
        return;
      }
      await navigate({ to: "/central", replace: true });
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="platform-site flex min-h-screen items-center justify-center bg-[#0b1220] px-4">
      <div className="w-full max-w-sm">
        <img
          src="/shopconect/logo-shopconect.png"
          alt="Shopconect"
          width={1058}
          height={236}
          className="mx-auto mb-6 h-9 w-auto"
        />
        <div className="rounded-2xl bg-white p-8 shadow-2xl">
          <h1 className="flex items-center gap-2 text-xl font-bold">
            <LockKeyhole className="size-5 text-emerald-600" /> Central de lojas
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Acesso restrito à administração da plataforma.
          </p>
          <form onSubmit={submit} className="mt-6 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="central-email">E-mail</Label>
              <Input
                id="central-email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="central-password">Senha</Label>
              <PasswordInput
                id="central-password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            {error && (
              <p role="alert" className="text-sm font-medium text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? <Loader2 className="size-4 animate-spin" /> : "Entrar"}
            </Button>
          </form>
          <a
            href="/recuperar-senha?de=central"
            className="mt-4 block text-center text-sm text-slate-500 hover:text-slate-800"
          >
            Esqueci minha senha
          </a>
        </div>
      </div>
    </main>
  );
}
