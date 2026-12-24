import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Camera, Landmark, Loader2, Trash2, UserRound } from "lucide-react";
import { PartnerAvatar } from "@/components/platform/PartnerAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatPhone, onlyDigits } from "@/lib/br-docs";
import {
  ACCOUNT_TYPES,
  AVATAR_MAX_BYTES,
  AVATAR_MIN,
  AVATAR_SIZE,
  centerCrop,
  documentLabel,
  payoutAccountFromForm,
  PIX_KEY_TYPES,
  pixKeyLabel,
  type AccountType,
  type PartnerAccountData,
  type PayoutAccountForm,
  type PixKeyType,
} from "@/lib/partnerPayouts";
import { getSupabase } from "@/lib/supabase";

const KEY = ["parceiro", "conta"] as const;

export function usePartnerAccount() {
  return useQuery({
    queryKey: KEY,
    retry: false,
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("my_partner_account");
      if (error || !data) throw new Error("Não foi possível carregar a sua conta agora.");
      return data as PartnerAccountData;
    },
  });
}

/** Recorta o centro e reduz para o tamanho da foto de perfil. */
async function toAvatar(file: File): Promise<Blob> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new Error("Envie uma foto em JPG, PNG ou WebP.");
  if (file.size > AVATAR_MAX_BYTES) throw new Error("A foto pode ter até 5 MB.");
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("Não foi possível abrir essa imagem.");
  });
  try {
    const { x, y, side } = centerCrop(image.width, image.height);
    if (side < AVATAR_MIN)
      throw new Error(`A foto é pequena: use pelo menos ${AVATAR_MIN} x ${AVATAR_MIN} px.`);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = AVATAR_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Seu navegador não conseguiu preparar a foto.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
    ctx.drawImage(image, x, y, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
    return await new Promise<Blob>((ok, fail) =>
      canvas.toBlob(
        (b) => (b ? ok(b) : fail(new Error("Não foi possível preparar a foto."))),
        "image/jpeg",
        0.88,
      ),
    );
  } finally {
    image.close();
  }
}

const message = (e: unknown) => (e instanceof Error ? e.message : "Não foi possível concluir.");
/** Mensagem escrita por nós no banco (22023) ou o texto padrão. */
const dbError = (e: { code?: string; message: string }, fallback: string) =>
  new Error(e.code === "22023" ? e.message : fallback);

/** Aba Minha conta: foto, contato e conta para receber as comissões. */
export function PartnerAccount() {
  const q = usePartnerAccount();
  if (q.isPending) return <p className="text-sm text-slate-600">Carregando…</p>;
  if (q.isError)
    return (
      <p role="alert" className="text-sm text-red-700">
        {q.error.message}
      </p>
    );
  return (
    <div className="space-y-6">
      <Profile data={q.data} />
      <PayoutAccountSection data={q.data} />
    </div>
  );
}

function Profile({ data }: { data: PartnerAccountData }) {
  const qc = useQueryClient();
  const [name, setName] = useState(data.name);
  const [phone, setPhone] = useState(
    formatPhone((data.phone ?? "").replace(/^55(?=\d{10,11}$)/, "")),
  );
  const [busy, setBusy] = useState<"" | "photo" | "save">("");
  const refresh = () => qc.invalidateQueries({ queryKey: ["parceiro"] });

  const changePhoto = async (file: File | null) => {
    setBusy("photo");
    try {
      const sb = getSupabase();
      const bucket = sb.storage.from("partner-avatars");
      let path: string | null = null;
      if (file) {
        const photo = await toAvatar(file);
        const { data: session } = await sb.auth.getSession();
        const uid = session.session?.user.id;
        if (!uid) throw new Error("Sua sessão expirou. Entre de novo.");
        path = `${uid}/${crypto.randomUUID()}.jpg`;
        const { error } = await bucket.upload(path, photo, {
          contentType: "image/jpeg",
          cacheControl: "31536000",
        });
        if (error) throw new Error("Não foi possível enviar a foto. Tente de novo.");
      }
      const { error } = await sb.rpc("set_my_partner_avatar", { p_path: path });
      if (error) {
        if (path) await bucket.remove([path]);
        throw new Error("Não foi possível salvar a foto. Tente de novo.");
      }
      if (data.avatar_path) await bucket.remove([data.avatar_path]);
      await refresh();
      toast.success(file ? "Foto atualizada." : "Foto removida.");
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy("");
    }
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const digits = onlyDigits(phone);
    if (digits && (digits.length < 10 || digits.length > 11))
      return void toast.error("Informe o telefone com DDD.");
    setBusy("save");
    try {
      const { error } = await getSupabase().rpc("save_my_partner_profile", {
        p_name: name.trim(),
        p_phone: digits,
      });
      if (error) throw dbError(error, "Não foi possível salvar seus dados.");
      await refresh();
      toast.success("Dados salvos.");
    } catch (err) {
      toast.error(message(err));
    } finally {
      setBusy("");
    }
  };

  return (
    <section className="rounded-xl border bg-white">
      <h2 className="flex items-center gap-2 border-b px-5 py-3 text-sm font-bold">
        <UserRound className="size-4 text-[#0a7d57]" /> Seus dados
      </h2>
      <div className="grid gap-6 p-5 md:grid-cols-[auto_1fr]">
        <div className="flex items-center gap-4 md:w-52 md:flex-col md:text-center">
          <PartnerAvatar name={data.name} path={data.avatar_path} className="size-28 text-3xl" />
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2 md:justify-center">
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-sm font-semibold focus-within:ring-2 focus-within:ring-[#1fcf96] hover:bg-slate-50">
                {busy === "photo" ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Camera className="size-3.5" />
                )}
                {data.avatar_path ? "Trocar foto" : "Enviar foto"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  disabled={busy !== ""}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void changePhoto(file);
                  }}
                />
              </label>
              {data.avatar_path && (
                <button
                  type="button"
                  aria-label="Remover foto"
                  title="Remover foto"
                  disabled={busy !== ""}
                  onClick={() => void changePhoto(null)}
                  className="grid size-8 place-items-center rounded-md border text-slate-600 hover:bg-slate-50"
                >
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </div>
            <p className="text-xs leading-5 text-slate-500">
              Ideal: quadrada, {AVATAR_SIZE} x {AVATAR_SIZE} px. JPG, PNG ou WebP, até 5 MB. Foto
              retangular é recortada no centro.
            </p>
          </div>
        </div>
        <form onSubmit={(e) => void save(e)} className="grid content-start gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="conta-nome">Nome</Label>
            <Input
              id="conta-nome"
              autoComplete="name"
              maxLength={120}
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="conta-telefone">WhatsApp</Label>
            <Input
              id="conta-telefone"
              type="tel"
              autoComplete="tel"
              placeholder="(00) 00000-0000"
              value={phone}
              onChange={(e) => setPhone(formatPhone(e.target.value))}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="conta-email">E-mail de acesso</Label>
            <Input id="conta-email" value={data.email} disabled readOnly />
          </div>
          <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
            <Button type="submit" disabled={busy !== ""}>
              {busy === "save" && <Loader2 className="size-4 animate-spin" />} Salvar dados
            </Button>
            <Link
              to="/recuperar-senha"
              search={{ de: "parceiro" }}
              className="text-sm font-medium text-[#0a7d57] hover:underline"
            >
              Trocar senha por e-mail
            </Link>
          </div>
        </form>
      </div>
    </section>
  );
}

const field = "h-9 w-full rounded-md border bg-white px-2 text-sm";

function PayoutAccountSection({ data }: { data: PartnerAccountData }) {
  const qc = useQueryClient();
  const a = data.account;
  const [editing, setEditing] = useState(!a);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState<PayoutAccountForm>({
    holder_name: a?.holder_name ?? "",
    holder_document: a ? documentLabel(a.holder_document) : "",
    bank_name: a?.bank_name ?? "",
    branch: a?.branch ?? "",
    account_number: a?.account_number ?? "",
    account_type: a?.account_type ?? "checking",
    pix_key_type: a?.pix_key_type ?? "cpf",
    pix_key: a ? pixKeyLabel(a.pix_key_type, a.pix_key) : "",
  });
  const set = (patch: Partial<PayoutAccountForm>) => setForm((f) => ({ ...f, ...patch }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    const clean = payoutAccountFromForm(form);
    if ("error" in clean) return setError(clean.error);
    setBusy(true);
    try {
      const { error: err } = await getSupabase().rpc("save_my_partner_payout_account", {
        p_holder_name: clean.holder_name,
        p_holder_document: clean.holder_document,
        p_bank_name: clean.bank_name,
        p_branch: clean.branch ?? "",
        p_account_number: clean.account_number ?? "",
        p_account_type: clean.account_type,
        p_pix_key_type: clean.pix_key_type,
        p_pix_key: clean.pix_key,
      });
      if (err) throw dbError(err, "Não foi possível salvar a conta.");
      await qc.invalidateQueries({ queryKey: KEY });
      toast.success("Conta para receber salva.");
      setEditing(false);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl border bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <Landmark className="size-4 text-[#0a7d57]" /> Conta para receber
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            As comissões de cada mês são pagas até o dia {data.pay_day} do mês seguinte, por Pix.
          </p>
        </div>
        {!editing && (
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            Alterar
          </Button>
        )}
      </div>
      {!editing && a ? (
        <dl className="grid gap-4 p-5 text-sm sm:grid-cols-2">
          {[
            ["Chave Pix", pixKeyLabel(a.pix_key_type, a.pix_key)],
            ["Titular", `${a.holder_name} · ${documentLabel(a.holder_document)}`],
            ["Banco", a.bank_name],
            [
              "Conta",
              a.account_number
                ? `${a.branch ? `Ag. ${a.branch} · ` : ""}${a.account_number} · ${ACCOUNT_TYPES.find((t) => t.id === a.account_type)?.label}`
                : "Não informada",
            ],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-slate-500">{label}</dt>
              <dd className="mt-0.5 break-words font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <form onSubmit={(e) => void save(e)} className="grid gap-4 p-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="pix-tipo">Tipo de chave Pix</Label>
            <select
              id="pix-tipo"
              className={field}
              value={form.pix_key_type}
              onChange={(e) => set({ pix_key_type: e.target.value as PixKeyType, pix_key: "" })}
            >
              {PIX_KEY_TYPES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pix-chave">Chave Pix</Label>
            <Input
              id="pix-chave"
              required
              maxLength={77}
              placeholder={PIX_KEY_TYPES.find((t) => t.id === form.pix_key_type)?.placeholder}
              value={form.pix_key}
              onChange={(e) => set({ pix_key: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="titular-nome">Nome do titular</Label>
            <Input
              id="titular-nome"
              required
              maxLength={120}
              value={form.holder_name}
              onChange={(e) => set({ holder_name: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="titular-documento">CPF ou CNPJ do titular</Label>
            <Input
              id="titular-documento"
              required
              inputMode="numeric"
              maxLength={18}
              value={form.holder_document}
              onChange={(e) => set({ holder_document: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="conta-banco">Banco</Label>
            <Input
              id="conta-banco"
              required
              maxLength={80}
              value={form.bank_name}
              onChange={(e) => set({ bank_name: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="conta-tipo">Tipo de conta</Label>
            <select
              id="conta-tipo"
              className={field}
              value={form.account_type}
              onChange={(e) => set({ account_type: e.target.value as AccountType })}
            >
              {ACCOUNT_TYPES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="conta-agencia">Agência (opcional)</Label>
            <Input
              id="conta-agencia"
              maxLength={8}
              value={form.branch}
              onChange={(e) => set({ branch: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="conta-numero">Conta com dígito (opcional)</Label>
            <Input
              id="conta-numero"
              maxLength={20}
              value={form.account_number}
              onChange={(e) => set({ account_number: e.target.value })}
            />
          </div>
          {error && (
            <p role="alert" className="text-sm font-medium text-red-700 sm:col-span-2">
              {error}
            </p>
          )}
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />} Salvar conta
            </Button>
            {a && (
              <Button type="button" variant="outline" onClick={() => setEditing(false)}>
                Cancelar
              </Button>
            )}
          </div>
        </form>
      )}
      <p className="border-t px-5 py-3 text-xs text-slate-500">
        Só você e a administração da Shopconect veem estes dados. Nunca pedimos a senha do banco.
      </p>
    </section>
  );
}
