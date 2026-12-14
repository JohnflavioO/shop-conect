import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AlertCircle, KeyRound, Loader2 } from "lucide-react";
import { PasswordField, PasswordMatchHint } from "@/components/auth/PasswordField";
import { AccountShell } from "@/components/auth/AccountShell";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { pageTitle } from "@/services/storeIdentity";

/**
 * Para onde leva o "Aceitar convite" do e-mail. O link já chega com a sessão de quem foi
 * convidado (o Supabase a coloca no endereço); aqui a pessoa cria a senha e vai para o painel.
 */
export const Route = createFileRoute("/criar-senha")({
  head: ({ matches }) => ({
    meta: [
      { title: pageTitle("Crie sua senha", matches) },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: AcceptInvite,
});

type LinkState = "checking" | "ready" | "invalid";

/** O que o link do e-mail traz: o código do convite ou a sessão já aberta pelo Supabase. */
export type InviteLink =
  | { kind: "token"; tokenHash: string }
  | { kind: "session"; accessToken: string; refreshToken: string };

export function readInviteLink(loc: { search: string; hash: string }): InviteLink | null {
  const query = new URLSearchParams(loc.search);
  const tokenHash = query.get("token_hash");
  if (tokenHash) return { kind: "token", tokenHash };
  const hash = new URLSearchParams(loc.hash.replace(/^#/, ""));
  const accessToken = hash.get("access_token");
  const refreshToken = hash.get("refresh_token");
  if (accessToken && refreshToken) return { kind: "session", accessToken, refreshToken };
  return null;
}

let isolated: SupabaseClient | null = null;
/** Cliente só para o convite: guarda a sessão em memória e não troca quem está logado. */
function isolatedClient(): SupabaseClient {
  isolated ??= createClient(
    import.meta.env["VITE_SUPABASE_URL"] as string,
    import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: "shopconect-convite",
      },
    },
  );
  return isolated;
}

async function openInviteSession(invite: InviteLink): Promise<Session> {
  const iso = isolatedClient();
  const { data: has } = await iso.auth.getSession();
  if (has.session) return has.session;
  const { data, error } =
    invite.kind === "token"
      ? await iso.auth.verifyOtp({ token_hash: invite.tokenHash, type: "invite" })
      : await iso.auth.setSession({
          access_token: invite.accessToken,
          refresh_token: invite.refreshToken,
        });
  if (error || !data.session) throw new Error("Este link de convite expirou ou já foi usado.");
  return data.session;
}

function AcceptInvite() {
  const navigate = useNavigate();
  const [link, setLink] = useState<LinkState>("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");

  const [invite, setInvite] = useState<InviteLink | null>(null);
  const [keptSession, setKeptSession] = useState<string | null>(null);

  useEffect(() => {
    // O convite é lido do endereço sem tocar na sessão de quem já está logado neste navegador.
    const found = readInviteLink(window.location);
    window.history.replaceState(null, "", window.location.pathname);
    setInvite(found);
    setLink(found ? "ready" : "invalid");
  }, []);

  const mutation = useMutation({
    mutationFn: async () => {
      if (password !== confirm) throw new Error("As senhas não coincidem.");
      if (password.length < 8) throw new Error("A senha precisa ter pelo menos 8 caracteres.");
      if (!invite) throw new Error("Este link de convite expirou ou já foi usado.");
      const session = await openInviteSession(invite);
      const iso = isolatedClient();
      const { error } = await iso.auth.updateUser({ password });
      if (error) throw new Error("Não foi possível salvar a senha. Peça um novo convite.");
      // Só entra como a pessoa convidada se ninguém mais estiver logado aqui.
      const main = getSupabase();
      const { data: current } = await main.auth.getSession();
      const other = current.session && current.session.user.id !== session.user.id;
      if (other)
        return { otherEmail: current.session!.user.email ?? "outra conta", partner: false };
      await main.auth.setSession({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      });
      // Convite de parceiro de vendas vai para a área do parceiro, não para o painel da loja.
      const partner = session.user.user_metadata?.["account_type"] === "partner";
      return { otherEmail: null, partner };
    },
    onSuccess: async ({ otherEmail, partner }) => {
      if (otherEmail) {
        setKeptSession(otherEmail);
        return;
      }
      await navigate({ to: partner ? "/parceiro" : "/admin", replace: true });
    },
    gcTime: 0,
  });

  if (keptSession) {
    return (
      <AccountShell>
        <main className="mx-auto max-w-lg px-4 py-12 sm:py-16">
          <section className="rounded-2xl border border-border bg-card p-7 shadow-sm sm:p-9">
            <h1 className="font-display text-3xl font-bold">Senha criada</h1>
            <p className="mt-4 text-sm leading-6 text-muted-foreground">
              A conta convidada já pode entrar com o e-mail e a senha que você acabou de criar. Este
              navegador continua conectado como {keptSession}.
            </p>
          </section>
        </main>
      </AccountShell>
    );
  }

  return (
    <AccountShell>
      <main className="mx-auto max-w-lg px-4 py-12 sm:py-16">
        <section className="rounded-2xl border border-border bg-card p-7 shadow-sm sm:p-9">
          <div className="mb-6 grid size-12 place-items-center rounded-xl bg-brand/10 text-brand">
            <KeyRound className="size-6" />
          </div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand">Convite aceito</p>
          <h1 className="mt-3 font-display text-3xl font-bold">Crie sua senha</h1>

          {link === "checking" && (
            <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Conferindo o convite…
            </p>
          )}

          {link === "invalid" && (
            <div className="mt-6 space-y-4 text-sm leading-6 text-muted-foreground">
              <p role="alert" className="flex items-start gap-2 text-destructive">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                Este link de convite expirou ou já foi usado.
              </p>
              <p>
                Para entrar, peça um novo convite a quem administra a loja ou{" "}
                <Link to="/recuperar-senha" className="font-medium text-brand hover:underline">
                  crie a senha pelo "Esqueci a senha"
                </Link>{" "}
                com o mesmo e-mail.
              </p>
            </div>
          )}

          {link === "ready" && (
            <>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                Escolha uma senha com pelo menos 8 caracteres. Depois de salvar, você entra direto
                no painel da loja.
              </p>
              <form
                className="mt-7 space-y-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  mutation.mutate();
                }}
              >
                <PasswordField
                  id="new-password"
                  label="Senha"
                  value={password}
                  onChange={setPassword}
                  onGenerated={setConfirm}
                  autoComplete="new-password"
                  minLength={8}
                  showGenerator
                />
                <div>
                  <PasswordField
                    id="confirm-password"
                    label="Confirmar senha"
                    value={confirm}
                    onChange={setConfirm}
                    autoComplete="new-password"
                    minLength={8}
                    showGenerator={false}
                  />
                  <PasswordMatchHint password={password} confirmation={confirm} />
                </div>
                {mutation.isError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive/5 p-3 text-sm text-destructive"
                  >
                    <AlertCircle className="mt-0.5 size-4 shrink-0" />
                    {mutation.error.message}
                  </div>
                )}
                <Button type="submit" className="h-11 w-full" disabled={mutation.isPending}>
                  {mutation.isPending ? (
                    <>
                      <Loader2 className="size-4 animate-spin" /> Salvando…
                    </>
                  ) : (
                    "Salvar senha e entrar"
                  )}
                </Button>
              </form>
            </>
          )}
        </section>
      </main>
    </AccountShell>
  );
}
