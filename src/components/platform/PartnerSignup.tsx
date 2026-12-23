import { useState, type FormEvent } from "react";
import { CheckCircle2, Handshake, Link2, Loader2, Repeat, Store } from "lucide-react";
import { COMPANY, PlatformFooter } from "@/components/platform/PlatformFooter";
import { PLATFORM_NAME } from "@/lib/platformHost";
import {
  needsProfile,
  PARTNER_CHANNELS,
  PARTNER_CLIENT_RANGES,
  PARTNER_OCCUPATIONS,
} from "@/lib/partners";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

const STEPS = [
  {
    icon: Handshake,
    title: "Envie seu pedido",
    text: "Preencha o formulário. A equipe da Shopconect analisa e responde por e-mail.",
  },
  {
    icon: Link2,
    title: "Receba seu link",
    text: "Aprovado, você cria sua senha e ganha um link de indicação só seu.",
  },
  {
    icon: Store,
    title: "Indique lojistas",
    text: "Quem cria a loja pelo seu link fica ligado a você, e você acompanha tudo na sua área.",
  },
  {
    icon: Repeat,
    title: "Ganhe todo mês",
    text: "Você recebe uma % de cada mensalidade paga pelas lojas que indicou, enquanto elas seguirem pagando.",
  },
];

const field =
  "h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus-visible:border-[#0a7d57] focus-visible:ring-2 focus-visible:ring-[#1fcf96]/40";

const optional = <span className="font-normal text-slate-500">(opcional)</span>;
const option =
  "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium has-checked:border-[#0a7d57] has-checked:bg-[#e9faf3] has-focus-visible:ring-2 has-focus-visible:ring-[#1fcf96]/40";

/** "Seja um parceiro": explica o programa e recebe o pedido, que vai para a Central aprovar. */
export function PartnerSignup() {
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    city: "",
    about: "",
    channelOther: "",
    profile: "",
    occupation: "",
    clients: "",
    site: "",
  });
  const [channels, setChannels] = useState<string[]>([]);
  const [rules, setRules] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [k]: e.target.value });

  const toggle = (id: string) =>
    setChannels((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    // Campo escondido: só robô preenche.
    if (form.site) return setSent(true);
    if (!channels.length) return setError("Marque onde você pretende divulgar.");
    if (!isSupabaseConfigured()) return setError("O sistema ainda não está configurado.");
    setBusy(true);
    const { error: err } = await getSupabase().rpc("submit_partner_application", {
      p_name: form.name,
      p_email: form.email,
      p_phone: form.phone,
      p_city: form.city || null,
      p_about: form.about || null,
      p_channels: channels,
      p_channel_other: channels.includes("outro") ? form.channelOther : null,
      p_profile: needsProfile(channels) ? form.profile : null,
      p_occupation: form.occupation,
      p_clients_range: form.clients,
      p_rules: rules,
    });
    setBusy(false);
    if (err) {
      // P0001: aviso escrito por nós no banco (campo inválido, e-mail já parceiro, muitos pedidos).
      return setError(
        err.code === "P0001"
          ? err.message
          : `Não foi possível enviar agora. Tente de novo ou escreva para ${COMPANY.email}.`,
      );
    }
    setSent(true);
  };

  return (
    <div className="platform-ui min-h-screen bg-white text-[#0b1220]">
      <header className="sticky top-0 z-30 bg-[#0b1220] text-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <a href="/" aria-label={`${PLATFORM_NAME}, início`}>
            <img
              src="/shopconect/logo-shopconect.png"
              alt={PLATFORM_NAME}
              width={1058}
              height={236}
              className="h-7 w-auto"
            />
          </a>
          <a href="/parceiro" className="text-sm font-medium hover:underline">
            Já sou parceiro
          </a>
        </div>
      </header>

      <section className="bg-[#0b1220] text-white">
        <div className="mx-auto max-w-6xl px-5 pb-14 pt-10 sm:pt-14">
          <p className="text-sm font-semibold text-[#1fcf96]">Programa de parceiros</p>
          <h1 className="mt-3 max-w-2xl text-3xl font-bold leading-tight sm:text-4xl">
            Indique lojas para a Shopconect e ganhe todo mês.
          </h1>
          <p className="mt-4 max-w-2xl text-base text-slate-300">
            Para quem atende lojistas, agências, consultores e criadores de conteúdo. Você indica, a
            loja assina um plano e você recebe uma comissão recorrente sobre cada mensalidade paga.
          </p>
          <a
            href="#formulario"
            className="mt-7 inline-flex h-11 items-center rounded-lg bg-[#1fcf96] px-5 text-sm font-semibold text-[#0b1220] hover:bg-[#19b884]"
          >
            Quero ser parceiro
          </a>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-14">
        <h2 className="text-2xl font-bold">Como funciona</h2>
        <ol className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.title} className="rounded-xl border border-slate-200 p-5">
              <span className="flex size-10 items-center justify-center rounded-lg bg-[#e9faf3] text-[#0a7d57]">
                <s.icon className="size-5" />
              </span>
              <p className="mt-4 text-xs font-semibold text-slate-500">Passo {i + 1}</p>
              <h3 className="mt-1 font-bold">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="formulario" className="scroll-mt-20 bg-[#f5f7f9]">
        <div className="mx-auto max-w-xl px-5 py-14">
          {sent ? (
            <div role="status" className="rounded-xl border bg-white p-8 text-center">
              <CheckCircle2 className="mx-auto size-10 text-[#0a7d57]" />
              <h2 className="mt-4 text-xl font-bold">Pedido enviado!</h2>
              <p className="mt-2 text-sm text-slate-600">
                Vamos analisar e responder no e-mail informado. Se for aprovado, você recebe um
                convite para criar sua senha e acessar sua área de parceiro.
              </p>
            </div>
          ) : (
            <form
              onSubmit={(e) => void submit(e)}
              className="space-y-4 rounded-xl border bg-white p-6 sm:p-8"
            >
              <div>
                <h2 className="text-xl font-bold">Quero ser parceiro</h2>
                <p className="mt-1 text-sm text-slate-600">Leva cerca de 2 minutos.</p>
              </div>
              <label className="block space-y-1.5 text-sm font-medium">
                <span>Nome completo</span>
                <input
                  className={field}
                  value={form.name}
                  onChange={set("name")}
                  maxLength={120}
                  required
                  autoComplete="name"
                />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1.5 text-sm font-medium">
                  <span>E-mail</span>
                  <input
                    className={field}
                    type="email"
                    value={form.email}
                    onChange={set("email")}
                    required
                    autoComplete="email"
                  />
                </label>
                <label className="block space-y-1.5 text-sm font-medium">
                  <span>WhatsApp com DDD</span>
                  <input
                    className={field}
                    type="tel"
                    inputMode="tel"
                    value={form.phone}
                    onChange={set("phone")}
                    required
                    autoComplete="tel"
                    placeholder="(85) 99999-0000"
                  />
                </label>
              </div>
              <label className="block space-y-1.5 text-sm font-medium">
                <span>Cidade/UF {optional}</span>
                <input
                  className={field}
                  value={form.city}
                  onChange={set("city")}
                  maxLength={120}
                  autoComplete="address-level2"
                />
              </label>
              <fieldset>
                <legend className="text-sm font-medium">Onde você pretende divulgar?</legend>
                <p className="mt-0.5 text-xs text-slate-500">Marque todos que fizerem sentido.</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {PARTNER_CHANNELS.map((c) => (
                    <label key={c.id} className={option}>
                      <input
                        type="checkbox"
                        className="size-4 shrink-0 accent-[#0a7d57]"
                        checked={channels.includes(c.id)}
                        onChange={() => toggle(c.id)}
                      />
                      {c.label}
                    </label>
                  ))}
                </div>
              </fieldset>
              {channels.includes("outro") && (
                <label className="block space-y-1.5 text-sm font-medium">
                  <span>Qual outro meio?</span>
                  <input
                    className={field}
                    value={form.channelOther}
                    onChange={set("channelOther")}
                    maxLength={120}
                    required
                  />
                </label>
              )}
              {needsProfile(channels) && (
                <label className="block space-y-1.5 text-sm font-medium">
                  <span>Seu perfil ou site</span>
                  <input
                    className={field}
                    value={form.profile}
                    onChange={set("profile")}
                    maxLength={300}
                    required
                    autoCapitalize="none"
                    placeholder="@seuperfil ou https://seusite.com.br"
                  />
                </label>
              )}
              <label className="block space-y-1.5 text-sm font-medium">
                <span>O que melhor descreve você?</span>
                <select
                  className={field}
                  value={form.occupation}
                  onChange={set("occupation")}
                  required
                >
                  <option value="">Escolha uma opção</option>
                  {PARTNER_OCCUPATIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <fieldset>
                <legend className="text-sm font-medium">Você já atende lojistas hoje?</legend>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {PARTNER_CLIENT_RANGES.map((o) => (
                    <label key={o.id} className={option}>
                      <input
                        type="radio"
                        name="clients"
                        className="size-4 shrink-0 accent-[#0a7d57]"
                        value={o.id}
                        checked={form.clients === o.id}
                        onChange={set("clients")}
                        required
                      />
                      {o.label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="block space-y-1.5 text-sm font-medium">
                <span>Quer contar mais alguma coisa? {optional}</span>
                <textarea
                  className={`${field} h-24 py-2`}
                  value={form.about}
                  onChange={set("about")}
                  maxLength={1000}
                  placeholder="Ex.: atendo lojistas de moda em Fortaleza há 3 anos…"
                />
              </label>
              <label className="hidden" aria-hidden="true">
                Site
                <input tabIndex={-1} autoComplete="off" value={form.site} onChange={set("site")} />
              </label>
              <div className="rounded-lg bg-[#f5f7f9] p-4 text-sm">
                <p className="font-medium">Regras de divulgação</p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-600">
                  <li>Não enviar spam nem mensagem em massa para quem não pediu.</li>
                  <li>Não prometer o que a plataforma não faz.</li>
                  <li>Não se passar pela {PLATFORM_NAME}: você divulga como parceiro.</li>
                </ul>
                <label className="mt-3 flex cursor-pointer items-start gap-2.5 font-medium">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 shrink-0 accent-[#0a7d57]"
                    checked={rules}
                    onChange={(e) => setRules(e.target.checked)}
                    required
                  />
                  Li e aceito as regras de divulgação
                </label>
              </div>
              {error && (
                <p role="alert" className="text-sm font-medium text-red-700">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={busy}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#1fcf96] text-sm font-semibold text-[#0b1220] hover:bg-[#19b884] disabled:opacity-60"
              >
                {busy && <Loader2 className="size-4 animate-spin" />} Enviar pedido
              </button>
              <p className="text-xs text-slate-500">
                Usamos estes dados só para analisar o seu pedido. Veja a{" "}
                <a href="/privacidade" className="underline">
                  Política de privacidade
                </a>
                .
              </p>
            </form>
          )}
        </div>
      </section>
      <PlatformFooter />
    </div>
  );
}
