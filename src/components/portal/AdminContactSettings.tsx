import { useEffect, useMemo, useState } from "react";
import { adminStoreId } from "@/lib/currentStore";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, LoaderCircle, Save, Share2 } from "lucide-react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase";
import { ensureAdminSession, friendlyAdminError } from "@/lib/adminSession";
import {
  contactProblems,
  contactRow,
  EMPTY_CONTACT,
  formatWhatsapp,
  MESSAGE_MAX,
  normalizeSocial,
  normalizeWhatsapp,
  parseContact,
  SOCIAL_NETWORKS,
  whatsappUrl,
  type StoreContact,
} from "@/lib/storeContact";
import { STORE_CONTACT_KEY } from "@/services/storeContact";
import { SocialIcon, WhatsAppIcon } from "@/components/shop/SocialIcons";
import { Button } from "@/components/ui/button";

const MIGRATION = "20261214120000_redes_e_whatsapp.sql";
const isMissingTable = (error: { code?: string; message?: string } | null) =>
  !!error &&
  (error.code === "42P01" ||
    error.code === "PGRST205" ||
    /storefront_contact/.test(error.message ?? ""));
const field =
  "mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring";

/** Redes e WhatsApp: links das redes no rodapé e o número do balão de atendimento. */
export function AdminContactSettings() {
  const qc = useQueryClient();
  const [contact, setContact] = useState<StoreContact>(EMPTY_CONTACT);
  // O número aparece como o lojista digitou; vira só dígitos ao salvar.
  const [phoneText, setPhoneText] = useState("");
  const [saving, setSaving] = useState(false);
  const current = useQuery({
    queryKey: ["admin", "store-contact"],
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("storefront_contact")
        .select("whatsapp,whatsapp_message,whatsapp_position,social")
        .eq("store_id", await adminStoreId())
        .maybeSingle();
      if (isMissingTable(error)) return "missing" as const;
      if (error) throw error;
      return parseContact(data);
    },
    retry: false,
  });
  useEffect(() => {
    if (current.data && current.data !== "missing") {
      setContact(current.data);
      setPhoneText(formatWhatsapp(current.data.whatsapp));
    }
  }, [current.data]);

  const draft = useMemo(
    () => ({ ...contact, whatsapp: normalizeWhatsapp(phoneText) }),
    [contact, phoneText],
  );
  const problems = useMemo(() => contactProblems(draft), [draft]);

  const save = async () => {
    if (problems.length) {
      toast.error(problems[0]);
      return;
    }
    setSaving(true);
    try {
      const session = await ensureAdminSession(getSupabase());
      const { error } = await getSupabase()
        .from("storefront_contact")
        .upsert(
          {
            store_id: await adminStoreId(),
            ...contactRow(draft),
            updated_at: new Date().toISOString(),
            updated_by: session.user.id,
          },
          { onConflict: "store_id" },
        );
      if (isMissingTable(error))
        throw new Error(`Rode a atualização ${MIGRATION} no Supabase antes de salvar.`);
      if (error) throw error;
      setPhoneText(formatWhatsapp(draft.whatsapp));
      toast.success("Redes e WhatsApp salvos. A loja já mostra para os visitantes.");
      await qc.invalidateQueries({ queryKey: ["admin", "store-contact"] });
      await qc.invalidateQueries({ queryKey: STORE_CONTACT_KEY });
    } catch (error) {
      toast.error(friendlyAdminError(error, "Não foi possível salvar."));
    } finally {
      setSaving(false);
    }
  };

  if (current.isPending)
    return <p className="text-sm text-muted-foreground">Carregando redes e WhatsApp…</p>;
  if (current.data === "missing")
    return (
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950">
        <p className="font-semibold">Falta preparar o banco para as redes e o WhatsApp.</p>
        <p className="mt-1">
          Aplique no Supabase (SQL Editor) a atualização{" "}
          <code className="rounded bg-white px-1">{MIGRATION}</code> e recarregue esta página.
        </p>
      </div>
    );
  if (current.isError)
    return (
      <p className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive">
        {friendlyAdminError(current.error, "Não foi possível carregar as redes e o WhatsApp.")}
      </p>
    );

  const phoneOk = !!draft.whatsapp && !problems.some((p) => p.startsWith("WhatsApp"));

  return (
    <div className="mx-auto grid max-w-6xl gap-5 lg:grid-cols-2">
      <section className="space-y-4 rounded-xl border bg-card p-5 shadow-sm">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-emerald-100 text-emerald-700">
            <WhatsAppIcon className="size-5" />
          </span>
          <div>
            <h3 className="font-semibold">WhatsApp de atendimento</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              O número aparece num balão verde no canto da loja. Deixe vazio para esconder o balão.
            </p>
          </div>
        </div>
        <label className="block text-sm font-medium">
          Número com DDD
          <input
            className={field}
            inputMode="tel"
            value={phoneText}
            onChange={(e) => setPhoneText(e.target.value)}
            onBlur={() => draft.whatsapp && setPhoneText(formatWhatsapp(draft.whatsapp))}
            placeholder="(11) 98765-4321"
          />
          <span className="mt-1 block text-xs font-normal text-muted-foreground">
            Pode digitar do jeito que preferir; o código do Brasil (+55) entra sozinho.
          </span>
        </label>
        <label className="block text-sm font-medium">
          Mensagem que já vem escrita (opcional)
          <textarea
            className={`${field} min-h-20`}
            maxLength={MESSAGE_MAX}
            value={contact.whatsappMessage}
            onChange={(e) => setContact({ ...contact, whatsappMessage: e.target.value })}
            placeholder="Olá! Vim pelo site da loja e gostaria de ajuda."
          />
          <span className="mt-1 block text-xs font-normal text-muted-foreground">
            O cliente pode mudar antes de enviar. {contact.whatsappMessage.length}/{MESSAGE_MAX}
          </span>
        </label>
        <div className="text-sm font-medium">
          Posição do balão
          <div className="mt-1 grid grid-cols-2 gap-2" role="radiogroup">
            {(["right", "left"] as const).map((position) => {
              const active = contact.whatsappPosition === position;
              return (
                <button
                  key={position}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setContact({ ...contact, whatsappPosition: position })}
                  className={`rounded-lg border px-3 py-2 text-sm font-semibold transition ${active ? "border-sidebar-primary bg-sidebar-primary/10 text-sidebar-primary" : "bg-card text-slate-600 hover:bg-secondary"}`}
                >
                  {position === "right" ? "Canto direito" : "Canto esquerdo"}
                </button>
              );
            })}
          </div>
          <span className="mt-1 block text-xs font-normal text-muted-foreground">
            Use o esquerdo se outro chat já ocupa o canto direito da loja.
          </span>
        </div>
        {phoneOk && (
          <a
            href={whatsappUrl(draft)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 hover:underline"
          >
            Testar a conversa no WhatsApp <ExternalLink className="size-3.5" />
          </a>
        )}
      </section>

      <section className="space-y-4 rounded-xl border bg-card p-5 shadow-sm">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-violet-100 text-violet-700">
            <Share2 className="size-5" />
          </span>
          <div>
            <h3 className="font-semibold">Redes sociais</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Os ícones aparecem no rodapé da loja. Cole o link do perfil ou digite o @. Deixe vazio
              as redes que a loja não usa.
            </p>
          </div>
        </div>
        {SOCIAL_NETWORKS.map((network) => (
          <label key={network.key} className="block text-sm font-medium">
            <span className="inline-flex items-center gap-2">
              <SocialIcon network={network.key} className="size-4 text-slate-500" />
              {network.label}
            </span>
            <input
              className={field}
              value={contact.social[network.key] ?? ""}
              onChange={(e) =>
                setContact({
                  ...contact,
                  social: { ...contact.social, [network.key]: e.target.value },
                })
              }
              onBlur={(e) =>
                setContact({
                  ...contact,
                  social: {
                    ...contact.social,
                    [network.key]: normalizeSocial(network.key, e.target.value),
                  },
                })
              }
              placeholder={`@sualoja ou ${network.base}sualoja`}
            />
          </label>
        ))}
      </section>

      <div className="flex flex-wrap items-center gap-3 lg:col-span-2">
        <Button onClick={() => void save()} disabled={saving}>
          {saving ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}
          Salvar redes e WhatsApp
        </Button>
        {problems[0] && <p className="text-sm text-destructive">{problems[0]}</p>}
      </div>
    </div>
  );
}
