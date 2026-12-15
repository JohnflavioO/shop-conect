import { useEffect, useState, type FormEvent } from "react";
import { documentKind, formatDocument, onlyDigits } from "@/lib/document";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Headset,
  Loader2,
  MailCheck,
  Store,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { brl, usePlans } from "@/lib/plans";
import { slugify, validateSlug } from "@/lib/storeSlug";
import { storeAddress } from "@/lib/platformHost";
import { openShopconectPayment } from "@/lib/billingApi";
import { PasswordField, PasswordMatchHint } from "@/components/auth/PasswordField";
import { captureReferral, clearReferral, readReferral, trackReferral } from "@/lib/referral";

/** Loja escolhida antes de confirmar o e-mail: volta preenchida depois da confirmação. */
const PENDING_KEY = "shopconect:nova-loja";
type Pending = { name: string; slug: string; plan: string; setup?: boolean; document?: string };

type SlugState = "idle" | "checking" | "free" | "taken" | "invalid";
type Done =
  | { kind: "created"; slug: string; setupFee: number | null }
  | { kind: "confirm-email"; email: string };

const MIN_PASSWORD = 8;

/** Mensagem do banco (create_my_store) ou do login, em português para o lojista. */
function friendly(message: string): string {
  if (/já administra|não está disponível|plano válido|Entre na sua conta/.test(message))
    return message;
  if (/already registered/i.test(message))
    return "Este e-mail já tem conta. Escolha “Já tenho conta” e entre com sua senha.";
  if (/Invalid login credentials/i.test(message)) return "E-mail ou senha inválidos.";
  if (/Email not confirmed/i.test(message)) return "Confirme seu e-mail antes de entrar.";
  if (/Password should be/i.test(message))
    return `A senha precisa ter pelo menos ${MIN_PASSWORD} caracteres.`;
  return "Não foi possível concluir. Confira os dados e tente novamente.";
}

export function CreateStore() {
  const plans = usePlans();
  const activePlans = plans.data?.filter((p) => p.is_active) ?? [];

  const [plan, setPlan] = useState("");
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [slugState, setSlugState] = useState<SlugState>("idle");
  const [setup, setSetup] = useState(false);
  const [taxId, setTaxId] = useState("");

  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [mode, setMode] = useState<"new" | "login">("new");
  const [ownerName, setOwnerName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");

  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<Done | null>(null);

  // Sessão atual e loja guardada antes da confirmação do e-mail.
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    const sb = getSupabase();
    void sb.auth.getSession().then(({ data }) => setSessionEmail(data.session?.user.email ?? null));
    const { data: sub } = sb.auth.onAuthStateChange((_event, session) =>
      setSessionEmail(session?.user.email ?? null),
    );
    try {
      const saved = JSON.parse(localStorage.getItem(PENDING_KEY) ?? "null") as Pending | null;
      if (saved) {
        setName(saved.name);
        setSlug(saved.slug);
        setSlugTouched(true);
        setPlan(saved.plan);
        setSetup(saved.setup === true);
        setTaxId(saved.document ?? "");
      }
    } catch {
      localStorage.removeItem(PENDING_KEY);
    }
    return () => sub.subscription.unsubscribe();
  }, []);

  // Link de parceiro (?ref=): guarda para ir junto no cadastro.
  // Conta no funil do parceiro: clique (se veio pelo link agora) e abertura do cadastro.
  useEffect(() => {
    const clicked = captureReferral();
    if (clicked) void trackReferral(clicked, "click");
    const code = readReferral();
    if (code) void trackReferral(code, "signup");
  }, []);

  // Primeiro plano ativo já vem marcado.
  const firstPlan = activePlans[0]?.id;
  useEffect(() => {
    if (!plan && firstPlan) setPlan(firstPlan);
  }, [plan, firstPlan]);

  // O endereço acompanha o nome até a pessoa mexer nele.
  useEffect(() => {
    if (!slugTouched) setSlug(slugify(name));
  }, [name, slugTouched]);

  // Confere se o endereço está livre (com pequena espera enquanto digita).
  useEffect(() => {
    if (!slug) return setSlugState("idle");
    if (validateSlug(slug)) return setSlugState("invalid");
    setSlugState("checking");
    const timer = setTimeout(async () => {
      const { data, error: rpcError } = await getSupabase().rpc("store_slug_available", {
        p_slug: slug,
      });
      setSlugState(rpcError ? "idle" : data ? "free" : "taken");
    }, 400);
    return () => clearTimeout(timer);
  }, [slug]);

  // Taxa de implantação do plano escolhido (0 = o plano não oferece).
  const setupFee = activePlans.find((p) => p.id === plan)?.setup_fee ?? 0;
  const wantsSetup = setup && setupFee > 0;

  const createStore = async () => {
    const { error: rpcError } = await getSupabase().rpc("create_my_store", {
      p_name: name.trim(),
      p_slug: slug,
      p_plan: plan,
      p_setup: wantsSetup,
      p_document: onlyDigits(taxId),
      p_partner_code: readReferral(),
    });
    if (rpcError) throw new Error(rpcError.message);
    localStorage.removeItem(PENDING_KEY);
    clearReferral();
    setDone({ kind: "created", slug, setupFee: wantsSetup ? setupFee : null });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (!isSupabaseConfigured()) return setError("O sistema ainda não está configurado.");
    if (!plan) return setError("Escolha um plano.");
    if (name.trim().length < 2) return setError("Informe o nome da loja.");
    const slugProblem = validateSlug(slug);
    if (slugProblem) return setError(slugProblem);
    if (slugState === "taken") return setError("Esse endereço já está em uso. Escolha outro.");
    if (!documentKind(taxId)) return setError("Informe um CPF ou CNPJ válido.");

    setSaving(true);
    try {
      const sb = getSupabase();
      if (!sessionEmail) {
        const cleanEmail = email.trim().toLowerCase();
        if (!cleanEmail) throw new Error("Informe seu e-mail.");
        if (mode === "login") {
          const { error: loginError } = await sb.auth.signInWithPassword({
            email: cleanEmail,
            password,
          });
          if (loginError) throw new Error(loginError.message);
        } else {
          if (ownerName.trim().length < 3) throw new Error("Informe seu nome completo.");
          if (password.length < MIN_PASSWORD)
            throw new Error(`A senha precisa ter pelo menos ${MIN_PASSWORD} caracteres.`);
          if (password !== confirmation) throw new Error("As senhas não coincidem.");
          localStorage.setItem(
            PENDING_KEY,
            JSON.stringify({ name: name.trim(), slug, plan, setup: wantsSetup, document: taxId }),
          );
          const { data, error: signUpError } = await sb.auth.signUp({
            email: cleanEmail,
            password,
            options: {
              data: { full_name: ownerName.trim(), registration_type: "lojista" },
              emailRedirectTo: `${window.location.origin}/criar-loja`,
            },
          });
          if (signUpError) throw new Error(signUpError.message);
          if (data.user && data.user.identities?.length === 0)
            throw new Error("already registered");
          if (!data.session) {
            // Confirmação de e-mail ligada: a loja é criada quando a pessoa voltar logada.
            setDone({ kind: "confirm-email", email: cleanEmail });
            return;
          }
        }
      }
      await createStore();
    } catch (err) {
      setError(friendly((err as Error).message));
    } finally {
      setPassword("");
      setConfirmation("");
      setSaving(false);
    }
  };

  if (done)
    return (
      <Shell>
        {done.kind === "created" ? (
          <Created slug={done.slug} setupFee={done.setupFee} />
        ) : (
          <ConfirmEmail email={done.email} />
        )}
      </Shell>
    );

  return (
    <Shell>
      <div className="mb-8 text-center">
        <h1 className="text-3xl font-bold tracking-tight text-white">Crie a sua loja</h1>
        <p className="mt-2 text-slate-300">Escolha o plano, dê um nome e comece a vender.</p>
      </div>

      <form onSubmit={submit} className="space-y-6 rounded-2xl bg-white p-6 shadow-xl md:p-8">
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-slate-900">1. Plano</legend>
          {/* Espaço reservado: a lista de planos não empurra o formulário ao chegar. */}
          {plans.isLoading && (
            <div aria-busy="true" className="grid min-h-[132px] gap-3 sm:grid-cols-2">
              <span className="rounded-xl border-2 border-slate-100 bg-slate-50" />
              <span className="rounded-xl border-2 border-slate-100 bg-slate-50" />
            </div>
          )}
          {(plans.error || (plans.data && activePlans.length === 0)) && (
            <p className="rounded-lg border border-slate-300 bg-slate-50 p-3 text-sm text-slate-700">
              O cadastro de lojas ainda não está aberto. Volte em breve.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {activePlans.map((p) => (
              <label
                key={p.id}
                className={`cursor-pointer rounded-xl border-2 p-4 transition-colors ${plan === p.id ? "border-emerald-500 bg-emerald-50" : "border-slate-200 hover:border-slate-300"}`}
              >
                <input
                  type="radio"
                  name="plan"
                  value={p.id}
                  checked={plan === p.id}
                  onChange={() => setPlan(p.id)}
                  className="sr-only"
                />
                <span className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">{p.name}</span>
                  {plan === p.id && <CheckCircle2 className="size-5 text-emerald-600" />}
                </span>
                <span className="mt-1 block text-xl font-bold text-slate-900">
                  {brl(p.price_monthly)}
                  <span className="text-xs font-medium text-slate-500">/mês</span>
                </span>
                <span className="mt-1 block text-xs text-slate-500">
                  {p.max_products ? `Até ${p.max_products} produtos` : "Produtos ilimitados"}
                  {p.trial_days > 0 && ` · ${p.trial_days} dias grátis`}
                </span>
                {p.description && (
                  <span className="mt-2 block text-sm text-slate-600">{p.description}</span>
                )}
              </label>
            ))}
          </div>
          {setupFee > 0 && (
            <label
              className={`flex cursor-pointer gap-3 rounded-xl border-2 p-4 transition-colors ${setup ? "border-emerald-500 bg-emerald-50" : "border-dashed border-slate-300 hover:border-slate-400"}`}
            >
              <input
                type="checkbox"
                checked={setup}
                onChange={(e) => setSetup(e.target.checked)}
                className="mt-1 size-4 accent-emerald-600"
              />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-semibold text-slate-900">
                    <Headset className="size-4 text-emerald-600" /> Implantação assistida
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      opcional
                    </span>
                  </span>
                  <span className="font-bold text-slate-900">
                    {brl(setupFee)}{" "}
                    <span className="text-xs font-medium text-slate-500">única</span>
                  </span>
                </span>
                <span className="mt-1 block text-sm text-slate-600">
                  Nossa equipe deixa a loja pronta com você: aparência, primeiros produtos, frete e
                  formas de pagamento.
                </span>
              </span>
            </label>
          )}
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-slate-900">2. Sua loja</legend>
          <div className="space-y-1.5">
            <Label htmlFor="store-name">Nome da loja</Label>
            <Input
              id="store-name"
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Ateliê da Ana"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="store-slug">Endereço da loja</Label>
            <div className="flex items-center rounded-lg border border-input bg-white pr-3 focus-within:ring-2 focus-within:ring-[#0a7d57]">
              <Input
                id="store-slug"
                value={slug}
                maxLength={40}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(
                    e.target.value
                      .normalize("NFD")
                      .replace(/[\u0300-\u036f]/g, "")
                      .toLowerCase()
                      .replace(/[^a-z0-9-]+/g, "-")
                      .replace(/-{2,}/g, "-")
                      .replace(/^-+/, "")
                      .slice(0, 40),
                  );
                }}
                className="border-0 shadow-none focus-visible:ring-0"
                placeholder="ateliedaana"
              />
              <span className="shrink-0 text-sm text-slate-500">.shopconect.com.br</span>
            </div>
            <SlugHint state={slugState} slug={slug} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="store-document">CPF ou CNPJ</Label>
            <Input
              id="store-document"
              inputMode="numeric"
              autoComplete="off"
              value={taxId}
              onChange={(e) => setTaxId(formatDocument(e.target.value))}
              placeholder="000.000.000-00 ou 00.000.000/0000-00"
            />
            <p className="text-xs text-slate-500">
              {taxId && !documentKind(taxId) && onlyDigits(taxId).length >= 11
                ? "Confira os números: esse documento não é válido."
                : "De quem paga a Shopconect. Pessoa física (CPF) ou empresa (CNPJ)."}
            </p>
          </div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-slate-900">3. Sua conta</legend>
          {sessionEmail ? (
            <p className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 text-sm">
              <span>
                Entrou como <strong>{sessionEmail}</strong>
              </span>
              <button
                type="button"
                onClick={() => void getSupabase().auth.signOut()}
                className="font-medium text-emerald-700 hover:underline"
              >
                Usar outra conta
              </button>
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-sm font-medium">
                {(["new", "login"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={`rounded-md py-2 ${mode === m ? "bg-white shadow-sm" : "text-slate-500"}`}
                  >
                    {m === "new" ? "Criar conta" : "Já tenho conta"}
                  </button>
                ))}
              </div>
              {mode === "new" && (
                <div className="space-y-1.5">
                  <Label htmlFor="owner-name">Seu nome completo</Label>
                  <Input
                    id="owner-name"
                    value={ownerName}
                    autoComplete="name"
                    onChange={(e) => setOwnerName(e.target.value)}
                  />
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="owner-email">E-mail</Label>
                <Input
                  id="owner-email"
                  type="email"
                  value={email}
                  autoComplete="email"
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              {mode === "new" ? (
                <div className="space-y-3">
                  <PasswordField
                    id="owner-password"
                    label="Senha"
                    value={password}
                    onChange={setPassword}
                    minLength={MIN_PASSWORD}
                    placeholder={`Pelo menos ${MIN_PASSWORD} caracteres`}
                    showGenerator
                    onGenerated={setConfirmation}
                  />
                  <div>
                    <PasswordField
                      id="owner-confirm"
                      label="Confirmar senha"
                      value={confirmation}
                      onChange={setConfirmation}
                      minLength={MIN_PASSWORD}
                      placeholder="Repita a senha"
                      showStrength={false}
                    />
                    <PasswordMatchHint password={password} confirmation={confirmation} />
                  </div>
                </div>
              ) : (
                <PasswordField
                  id="owner-password"
                  label="Senha"
                  value={password}
                  onChange={setPassword}
                  autoComplete="current-password"
                  placeholder="Sua senha"
                  showStrength={false}
                />
              )}
              {mode === "login" && (
                <Link to="/recuperar-senha" className="text-sm text-emerald-700 hover:underline">
                  Esqueci minha senha
                </Link>
              )}
            </>
          )}
        </fieldset>

        {error && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}

        <Button
          type="submit"
          disabled={saving || activePlans.length === 0}
          className="h-11 w-full bg-emerald-500 text-base font-semibold text-slate-950 hover:bg-emerald-400"
        >
          {saving ? <Loader2 className="size-5 animate-spin" /> : "Criar minha loja"}
        </Button>
        <p className="text-center text-xs text-slate-500">
          {wantsSetup
            ? `A implantação (${brl(setupFee)}) é paga uma vez, logo depois de criar a loja. A mensalidade só começa depois do teste grátis.`
            : "Durante o teste grátis você não paga nada."}
        </p>
      </form>
    </Shell>
  );
}

function SlugHint({ state, slug }: { state: SlugState; slug: string }) {
  if (state === "idle") return null;
  if (state === "checking")
    return <p className="text-xs text-slate-500">Conferindo se está livre…</p>;
  if (state === "invalid") return <p className="text-xs text-red-600">{validateSlug(slug)}</p>;
  if (state === "taken")
    return (
      <p className="flex items-center gap-1 text-xs text-red-600">
        <X className="size-3.5" /> Esse endereço já está em uso.
      </p>
    );
  return (
    <p className="flex items-center gap-1 text-xs text-emerald-700">
      <Check className="size-3.5" /> {storeAddress(slug)} está livre.
    </p>
  );
}

function Created({ slug, setupFee }: { slug: string; setupFee: number | null }) {
  const address = storeAddress(slug);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState("");
  const pay = async () => {
    setPaying(true);
    setPayError("");
    try {
      await openShopconectPayment("setup");
    } catch (e) {
      setPayError((e as Error).message);
      setPaying(false);
    }
  };
  return (
    <div className="rounded-2xl bg-white p-8 text-center shadow-xl">
      <Store className="mx-auto size-10 text-emerald-600" />
      <h1 className="mt-4 text-2xl font-bold text-slate-900">Sua loja foi criada!</h1>
      <p className="mt-2 text-slate-600">
        O endereço dela é <strong>{address}</strong>. Entre no painel para colocar logo, cores e os
        primeiros produtos.
      </p>
      {setupFee !== null && (
        <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-left">
          <p className="flex items-center gap-2 font-semibold text-slate-900">
            <Headset className="size-4 text-emerald-600" /> Implantação assistida · {brl(setupFee)}
          </p>
          <p className="mt-1 text-sm text-slate-600">
            Pague agora pela Stone (cartão de crédito). Assim que o pagamento entrar, nossa equipe
            fala com você. Se preferir, pague depois pelo painel.
          </p>
          <Button
            onClick={() => void pay()}
            disabled={paying}
            className="mt-3 h-10 w-full bg-slate-900 font-semibold text-white hover:bg-slate-800"
          >
            {paying ? <Loader2 className="size-4 animate-spin" /> : "Pagar implantação"}
          </Button>
          {payError && <p className="mt-2 text-sm text-red-700">{payError}</p>}
        </div>
      )}
      <a
        href="/painel"
        className={`mt-6 inline-flex h-11 items-center justify-center rounded-lg px-6 font-semibold ${setupFee !== null ? "border border-slate-300 text-slate-700 hover:bg-slate-50" : "bg-emerald-500 text-slate-950 hover:bg-emerald-400"}`}
      >
        Ir para o painel da loja
      </a>
      <p className="mt-3 text-xs text-slate-500">Entre com o mesmo e-mail e senha do cadastro.</p>
    </div>
  );
}

function ConfirmEmail({ email }: { email: string }) {
  return (
    <div className="rounded-2xl bg-white p-8 text-center shadow-xl">
      <MailCheck className="mx-auto size-10 text-emerald-600" />
      <h1 className="mt-4 text-2xl font-bold text-slate-900">Confirme seu e-mail</h1>
      <p className="mt-2 text-slate-600">
        Enviamos um link para <strong>{email}</strong>. Abra o e-mail, clique no link e você volta
        para cá com a loja já preenchida. Depois é só clicar em “Criar minha loja”.
      </p>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="platform-site platform-ui min-h-screen bg-[#0b1220] px-4 py-10 antialiased">
      <div className="mx-auto max-w-2xl">
        <div className="mb-8 flex items-center justify-between">
          <Link to="/">
            <img
              src="/shopconect/logo-shopconect.png"
              alt="Shopconect"
              width={1058}
              height={236}
              className="h-8 w-auto"
            />
          </Link>
          <Link
            to="/"
            className="flex items-center gap-1 text-sm font-medium text-slate-300 hover:text-white"
          >
            <ArrowLeft className="size-4" /> Voltar
          </Link>
        </div>
        {children}
      </div>
    </div>
  );
}
