import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  MapPin,
  Plus,
  Store,
  Trash2,
  Truck,
  Bike,
  Package,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErrorState, LoadingState } from "@/components/shop/states";
import {
  CarrierConnectionPanel,
  type CarrierStatus,
} from "@/components/portal/CarrierConnectionPanel";

type Method = {
  id: string;
  kind: "pickup" | "local_delivery";
  enabled: boolean;
  name: string;
  extraPrepDays: number;
  freeAbove: number | null;
  pickupAddress: string | null;
  pickupHours: string | null;
  pickupInstructions: string | null;
};
type Zone = {
  name: string;
  cep_start: string;
  cep_end: string;
  price: string;
  delivery_mode: "same_day" | "next_day" | "days";
  delivery_days: string;
  min_order: string;
  free_above: string;
  weekdays: number[];
  cutoff: string;
  active: boolean;
};
type Status = {
  settings: {
    originCep: string | null;
    timezone: string;
    prepDays: number;
    pickupRequireCpf: boolean;
    pickupRequirePlate: boolean;
    pkg: { weight: number; height: number; width: number; length: number } | null;
  };
  methods: Method[];
  zones: {
    methodId: string;
    name: string;
    cepStart: string;
    cepEnd: string;
    price: number;
    deliveryMode: Zone["delivery_mode"];
    deliveryDays: number | null;
    minOrder: number | null;
    freeAbove: number | null;
    weekdays: number[];
    cutoff: string | null;
    active: boolean;
  }[];
  missing: string[];
  products_without_size: number;
  carrier: CarrierStatus;
};

const DAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dateBr = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR");

async function api<T>(init?: RequestInit): Promise<T> {
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Sessão expirada. Entre de novo no painel.");
  const response = await fetch("/api/admin/entregas", {
    ...init,
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    cache: "no-store",
  });
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(body.error || "Não foi possível consultar as entregas.");
  return body;
}

const Card = ({
  icon: Icon,
  title,
  enabled,
  children,
}: {
  icon: typeof Store;
  title: string;
  enabled?: boolean;
  children: React.ReactNode;
}) => (
  <section className="rounded-xl border bg-card p-5 shadow-sm">
    <div className="mb-4 flex items-center justify-between gap-3">
      <h3 className="flex items-center gap-2 font-semibold">
        <Icon className="h-5 w-5" /> {title}
      </h3>
      {enabled !== undefined && (
        <span
          className={`rounded-full px-2 py-0.5 text-xs ${enabled ? "bg-emerald-100 text-emerald-800" : "bg-muted text-muted-foreground"}`}
        >
          {enabled ? "Ativo" : "Desativado"}
        </span>
      )}
    </div>
    {children}
  </section>
);

export function AdminShippingSettings() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["admin-entregas"], queryFn: () => api<Status>() });
  const save = useMutation({
    mutationFn: (body: object) => api<{ ok: true }>({ method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => {
      toast.success("Salvo.");
      void qc.invalidateQueries({ queryKey: ["admin-entregas"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [settings, setSettings] = useState({
    origin_cep: "",
    timezone: "America/Sao_Paulo",
    prep_days: "0",
    pkg_weight_kg: "",
    pkg_height_cm: "",
    pkg_width_cm: "",
    pkg_length_cm: "",
    pickup_require_cpf: false,
    pickup_require_plate: false,
  });
  const [pickup, setPickup] = useState({
    enabled: false,
    name: "Retirada na loja",
    pickup_address: "",
    pickup_hours: "",
    pickup_instructions: "",
    extra_prep_days: "0",
  });
  const [local, setLocal] = useState({
    enabled: false,
    name: "Entrega própria",
    extra_prep_days: "0",
    free_above: "",
  });
  const [zones, setZones] = useState<Zone[]>([]);
  const [open, setOpen] = useState<"loja" | "pickup" | "local" | "teste" | "melhor_envio" | null>(
    null,
  );
  const [testCep, setTestCep] = useState("");
  const [testResult, setTestResult] = useState<{
    options: { service: string; price: number; estimated_date: string }[];
    notices: string[];
    carrier_services?: string[];
  } | null>(null);

  useEffect(() => {
    const d = status.data;
    if (!d) return;
    setSettings({
      origin_cep: d.settings.originCep ?? "",
      timezone: d.settings.timezone,
      prep_days: String(d.settings.prepDays),
      pkg_weight_kg: d.settings.pkg ? String(d.settings.pkg.weight) : "",
      pkg_height_cm: d.settings.pkg ? String(d.settings.pkg.height) : "",
      pkg_width_cm: d.settings.pkg ? String(d.settings.pkg.width) : "",
      pkg_length_cm: d.settings.pkg ? String(d.settings.pkg.length) : "",
      pickup_require_cpf: d.settings.pickupRequireCpf,
      pickup_require_plate: d.settings.pickupRequirePlate,
    });
    const p = d.methods.find((m) => m.kind === "pickup");
    if (p)
      setPickup({
        enabled: p.enabled,
        name: p.name,
        pickup_address: p.pickupAddress ?? "",
        pickup_hours: p.pickupHours ?? "",
        pickup_instructions: p.pickupInstructions ?? "",
        extra_prep_days: String(p.extraPrepDays),
      });
    const l = d.methods.find((m) => m.kind === "local_delivery");
    if (l)
      setLocal({
        enabled: l.enabled,
        name: l.name,
        extra_prep_days: String(l.extraPrepDays),
        free_above: l.freeAbove != null ? String(l.freeAbove) : "",
      });
    setZones(
      d.zones
        .filter((z) => z.methodId === l?.id)
        .map((z) => ({
          name: z.name,
          cep_start: z.cepStart,
          cep_end: z.cepEnd,
          price: String(z.price),
          delivery_mode: z.deliveryMode,
          delivery_days: z.deliveryDays != null ? String(z.deliveryDays) : "",
          min_order: z.minOrder != null ? String(z.minOrder) : "",
          free_above: z.freeAbove != null ? String(z.freeAbove) : "",
          weekdays: z.weekdays,
          cutoff: z.cutoff ?? "",
          active: z.active,
        })),
    );
  }, [status.data]);

  const test = useMutation({
    mutationFn: () =>
      api<NonNullable<typeof testResult>>({
        method: "POST",
        body: JSON.stringify({ action: "test_quote", cep: testCep }),
      }),
    onSuccess: setTestResult,
    onError: (e: Error) => toast.error(e.message),
  });

  if (status.isPending) return <LoadingState />;
  if (status.isError) return <ErrorState message={status.error.message} />;
  const d = status.data;
  const zoneSet = (i: number, patch: Partial<Zone>) =>
    setZones((list) => list.map((z, j) => (j === i ? { ...z, ...patch } : z)));
  const field = (label: string, input: React.ReactNode, id?: string) => (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      {input}
    </div>
  );

  return (
    <div className="space-y-5">
      {d.missing.length > 0 ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="mb-1 flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4" /> Falta configurar para vender
          </p>
          <ul className="list-disc pl-5">
            {d.missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="flex items-center gap-2 text-sm text-emerald-700">
          <CheckCircle2 className="h-4 w-4" /> Entregas prontas para vender.
        </p>
      )}
      {d.products_without_size > 0 && (
        <p className="text-sm text-muted-foreground">
          {d.products_without_size} produto(s) sem peso/medidas: usam o pacote padrão.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {(
          [
            {
              key: "loja",
              icon: MapPin,
              title: "Origem e pacote",
              text: "CEP de saída, fuso, dias de preparo e o pacote padrão dos produtos sem medidas.",
              on: Boolean(d.settings.originCep && d.settings.pkg),
            },
            {
              key: "pickup",
              icon: Store,
              title: "Retirada na loja",
              text: "O cliente retira no seu endereço, sem frete. Defina horário e instruções.",
              on: pickup.enabled,
            },
            {
              key: "local",
              icon: Bike,
              title: "Motoboy",
              text: "Entrega própria: informe as faixas de CEP, preço, prazo e horário de corte.",
              on: local.enabled,
            },
            {
              key: "teste",
              icon: Search,
              title: "Testar cotação",
              text: "Veja o que o cliente vai receber para um CEP de exemplo.",
              on: null,
            },
          ] as const
        ).map((c) => (
          <div
            key={c.key}
            className={`flex flex-col rounded-xl border bg-card p-6 shadow-sm ${open === c.key ? "ring-2 ring-primary" : ""}`}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="text-lg font-semibold">{c.title}</h3>
              <c.icon className="h-8 w-8 text-muted-foreground" />
            </div>
            <p className="flex-1 text-sm text-muted-foreground">{c.text}</p>
            {c.on !== null && (
              <p
                className={`mt-3 text-xs font-medium ${c.on ? "text-emerald-700" : "text-muted-foreground"}`}
              >
                {c.on ? "● Ativo" : "○ Não configurado"}
              </p>
            )}
            <Button
              className="mt-4 w-full"
              variant={c.on ? "outline" : "default"}
              onClick={() => setOpen(open === c.key ? null : c.key)}
            >
              {open === c.key
                ? "Fechar"
                : c.on
                  ? "Configurar"
                  : c.key === "teste"
                    ? "Testar"
                    : "Instalar"}
            </Button>
          </div>
        ))}
        <div
          className={`flex flex-col rounded-xl border bg-card p-6 shadow-sm ${open === "melhor_envio" ? "ring-2 ring-primary" : ""}`}
        >
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className="text-lg font-semibold">Melhor Envio</h3>
            <div className="flex items-center gap-2">
              <img src="/transportadoras/correios.svg" alt="Correios" className="h-7 w-auto" />
              <img src="/transportadoras/loggi.png" alt="Loggi" className="h-7 w-auto" />
            </div>
          </div>
          <p className="flex-1 text-sm text-muted-foreground">
            Correios (PAC, SEDEX), Loggi e outras, pela conta do Melhor Envio da sua loja.
          </p>
          <p
            className={`mt-3 text-xs font-medium ${d.carrier.melhor_envio ? "text-emerald-700" : "text-muted-foreground"}`}
          >
            {d.carrier.melhor_envio
              ? `● Conectado · token …${d.carrier.melhor_envio.token_last4}`
              : "○ Não conectado"}
          </p>
          <Button
            className="mt-4 w-full"
            variant={d.carrier.melhor_envio ? "outline" : "default"}
            onClick={() => setOpen(open === "melhor_envio" ? null : "melhor_envio")}
          >
            {open === "melhor_envio"
              ? "Fechar"
              : d.carrier.melhor_envio
                ? "Configurar"
                : "Conectar"}
          </Button>
        </div>
        <div className="flex flex-col rounded-xl border bg-card p-6 shadow-sm">
          <h3 className="mb-3 text-lg font-semibold">SuperFrete</h3>
          <p className="flex-1 text-sm text-muted-foreground">
            Outra opção para cotar Correios e Loggi pela sua conta.
          </p>
          <Button className="mt-4 w-full" variant="outline" disabled>
            Em breve
          </Button>
        </div>
      </div>

      {open === "loja" && (
        <Card icon={MapPin} title="Loja e pacote padrão">
          <div className="grid gap-3 sm:grid-cols-3">
            {field(
              "CEP de origem",
              <Input
                id="origin"
                inputMode="numeric"
                value={settings.origin_cep}
                onChange={(e) => setSettings({ ...settings, origin_cep: e.target.value })}
              />,
              "origin",
            )}
            {field(
              "Fuso horário",
              <select
                id="tz"
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                value={settings.timezone}
                onChange={(e) => setSettings({ ...settings, timezone: e.target.value })}
              >
                {[
                  "America/Sao_Paulo",
                  "America/Bahia",
                  "America/Fortaleza",
                  "America/Recife",
                  "America/Belem",
                  "America/Manaus",
                  "America/Cuiaba",
                  "America/Campo_Grande",
                  "America/Porto_Velho",
                  "America/Boa_Vista",
                  "America/Rio_Branco",
                  "America/Noronha",
                ].map((tz) => (
                  <option key={tz} value={tz}>
                    {tz.replace("America/", "").replace("_", " ")}
                  </option>
                ))}
              </select>,
              "tz",
            )}
            {field(
              "Dias de preparo",
              <Input
                id="prep"
                type="number"
                min={0}
                value={settings.prep_days}
                onChange={(e) => setSettings({ ...settings, prep_days: e.target.value })}
              />,
              "prep",
            )}
            {(
              [
                ["pkg_weight_kg", "Peso (kg)"],
                ["pkg_height_cm", "Altura (cm)"],
                ["pkg_width_cm", "Largura (cm)"],
                ["pkg_length_cm", "Comprimento (cm)"],
              ] as const
            ).map(([k, label]) => (
              <div key={k}>
                {field(
                  label,
                  <Input
                    id={k}
                    type="number"
                    min={0}
                    step="0.1"
                    value={settings[k]}
                    onChange={(e) => setSettings({ ...settings, [k]: e.target.value })}
                  />,
                  k,
                )}
              </div>
            ))}
          </div>
          <Button
            className="mt-4"
            disabled={save.isPending}
            onClick={() =>
              save.mutate({
                action: "save_settings",
                ...settings,
                prep_days: Number(settings.prep_days),
              })
            }
          >
            Salvar
          </Button>
        </Card>
      )}

      {open === "pickup" && (
        <Card icon={Store} title="Retirada na loja" enabled={pickup.enabled}>
          <div className="grid gap-3 sm:grid-cols-2">
            {field(
              "Endereço de retirada",
              <Input
                id="pa"
                value={pickup.pickup_address}
                onChange={(e) => setPickup({ ...pickup, pickup_address: e.target.value })}
              />,
              "pa",
            )}
            {field(
              "Horário",
              <Input
                id="ph"
                placeholder="Seg a sex, 9h às 18h"
                value={pickup.pickup_hours}
                onChange={(e) => setPickup({ ...pickup, pickup_hours: e.target.value })}
              />,
              "ph",
            )}
            {field(
              "Instruções",
              <Input
                id="pi"
                value={pickup.pickup_instructions}
                onChange={(e) => setPickup({ ...pickup, pickup_instructions: e.target.value })}
              />,
              "pi",
            )}
            {field(
              "Dias extras de preparo",
              <Input
                id="pe"
                type="number"
                min={0}
                value={pickup.extra_prep_days}
                onChange={(e) => setPickup({ ...pickup, extra_prep_days: e.target.value })}
              />,
              "pe",
            )}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            O nome de quem retira é sempre pedido.
          </p>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings.pickup_require_cpf}
              onChange={(e) => setSettings({ ...settings, pickup_require_cpf: e.target.checked })}
            />
            Exigir CPF de quem retira
          </label>
          <label className="mt-1 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings.pickup_require_plate}
              onChange={(e) => setSettings({ ...settings, pickup_require_plate: e.target.checked })}
            />
            Exigir placa do veículo
          </label>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              disabled={save.isPending}
              onClick={() => {
                save.mutate({
                  action: "save_settings",
                  ...settings,
                  prep_days: Number(settings.prep_days),
                });
                save.mutate({
                  action: "save_pickup",
                  ...pickup,
                  extra_prep_days: Number(pickup.extra_prep_days),
                });
              }}
            >
              Salvar
            </Button>
            <Button
              variant="outline"
              disabled={save.isPending}
              onClick={() =>
                save.mutate({
                  action: "save_pickup",
                  ...pickup,
                  enabled: !pickup.enabled,
                  extra_prep_days: Number(pickup.extra_prep_days),
                })
              }
            >
              {pickup.enabled ? "Desativar" : "Ativar"}
            </Button>
          </div>
        </Card>
      )}

      {open === "local" && (
        <Card icon={Truck} title="Entrega própria (motoboy)" enabled={local.enabled}>
          <div className="grid gap-3 sm:grid-cols-3">
            {field(
              "Nome",
              <Input
                id="ln"
                value={local.name}
                onChange={(e) => setLocal({ ...local, name: e.target.value })}
              />,
              "ln",
            )}
            {field(
              "Dias extras de preparo",
              <Input
                id="le"
                type="number"
                min={0}
                value={local.extra_prep_days}
                onChange={(e) => setLocal({ ...local, extra_prep_days: e.target.value })}
              />,
              "le",
            )}
            {field(
              "Grátis acima de (R$)",
              <Input
                id="lf"
                type="number"
                min={0}
                value={local.free_above}
                onChange={(e) => setLocal({ ...local, free_above: e.target.value })}
              />,
              "lf",
            )}
          </div>
          <div className="mt-4 space-y-3">
            {zones.map((z, i) => (
              <div key={i} className="rounded-lg border p-3">
                <div className="grid gap-2 sm:grid-cols-4">
                  <Input
                    placeholder="Nome da zona"
                    value={z.name}
                    onChange={(e) => zoneSet(i, { name: e.target.value })}
                  />
                  <Input
                    placeholder="CEP inicial"
                    inputMode="numeric"
                    value={z.cep_start}
                    onChange={(e) => zoneSet(i, { cep_start: e.target.value })}
                  />
                  <Input
                    placeholder="CEP final"
                    inputMode="numeric"
                    value={z.cep_end}
                    onChange={(e) => zoneSet(i, { cep_end: e.target.value })}
                  />
                  <Input
                    placeholder="Preço (R$)"
                    type="number"
                    min={0}
                    value={z.price}
                    onChange={(e) => zoneSet(i, { price: e.target.value })}
                  />
                  <select
                    className="h-9 rounded-md border bg-background px-2 text-sm"
                    value={z.delivery_mode}
                    onChange={(e) =>
                      zoneSet(i, { delivery_mode: e.target.value as Zone["delivery_mode"] })
                    }
                  >
                    <option value="same_day">Hoje</option>
                    <option value="next_day">Amanhã</option>
                    <option value="days">Em N dias</option>
                  </select>
                  {z.delivery_mode === "days" && (
                    <Input
                      placeholder="Dias"
                      type="number"
                      min={1}
                      value={z.delivery_days}
                      onChange={(e) => zoneSet(i, { delivery_days: e.target.value })}
                    />
                  )}
                  <Input
                    placeholder="Corte (HH:MM)"
                    value={z.cutoff}
                    onChange={(e) => zoneSet(i, { cutoff: e.target.value })}
                  />
                  <Input
                    placeholder="Pedido mínimo (R$)"
                    type="number"
                    min={0}
                    value={z.min_order}
                    onChange={(e) => zoneSet(i, { min_order: e.target.value })}
                  />
                  <Input
                    placeholder="Grátis acima (R$)"
                    type="number"
                    min={0}
                    value={z.free_above}
                    onChange={(e) => zoneSet(i, { free_above: e.target.value })}
                  />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                  {DAYS.map((label, day) => (
                    <label key={day} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={z.weekdays.includes(day)}
                        onChange={(e) =>
                          zoneSet(i, {
                            weekdays: e.target.checked
                              ? [...z.weekdays, day].sort()
                              : z.weekdays.filter((w) => w !== day),
                          })
                        }
                      />
                      {label}
                    </label>
                  ))}
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={z.active}
                      onChange={(e) => zoneSet(i, { active: e.target.checked })}
                    />
                    Ativa
                  </label>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setZones((l) => l.filter((_, j) => j !== i))}
                  >
                    <Trash2 className="h-4 w-4" /> Remover
                  </Button>
                </div>
              </div>
            ))}
            <Button
              variant="outline"
              onClick={() =>
                setZones((l) => [
                  ...l,
                  {
                    name: "",
                    cep_start: "",
                    cep_end: "",
                    price: "",
                    delivery_mode: "next_day",
                    delivery_days: "",
                    min_order: "",
                    free_above: "",
                    weekdays: [1, 2, 3, 4, 5],
                    cutoff: "",
                    active: true,
                  },
                ])
              }
            >
              <Plus className="h-4 w-4" /> Adicionar zona
            </Button>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {[false, true].map((toggle) => (
              <Button
                key={String(toggle)}
                variant={toggle ? "outline" : "default"}
                disabled={save.isPending}
                onClick={() =>
                  save.mutate({
                    action: "save_local",
                    enabled: toggle ? !local.enabled : local.enabled,
                    name: local.name,
                    extra_prep_days: Number(local.extra_prep_days),
                    free_above: local.free_above,
                    zones: zones.map((z) => ({
                      ...z,
                      cutoff: z.cutoff || null,
                    })),
                  })
                }
              >
                {toggle ? (local.enabled ? "Desativar" : "Ativar") : "Salvar"}
              </Button>
            ))}
          </div>
        </Card>
      )}

      {open === "melhor_envio" && (
        <CarrierConnectionPanel
          status={d.carrier}
          quotedServices={testResult?.carrier_services ?? []}
        />
      )}

      {open === "teste" && (
        <Card icon={MapPin} title="Testar cotação">
          <div className="flex flex-wrap gap-2">
            <Input
              className="max-w-48"
              placeholder="CEP de exemplo"
              inputMode="numeric"
              value={testCep}
              onChange={(e) => setTestCep(e.target.value)}
            />
            <Button variant="outline" disabled={test.isPending} onClick={() => test.mutate()}>
              {test.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Testar"}
            </Button>
          </div>
          {testResult && (
            <ul className="mt-3 space-y-1 text-sm">
              {testResult.options.map((o) => (
                <li key={o.service}>
                  {o.service}: <strong>{o.price === 0 ? "Grátis" : brl(o.price)}</strong> · previsão{" "}
                  {dateBr(o.estimated_date)}
                </li>
              ))}
              {testResult.notices.map((n) => (
                <li key={n} className="text-amber-700">
                  {n}
                </li>
              ))}
              {!testResult.options.length && !testResult.notices.length && (
                <li className="text-muted-foreground">Nenhuma opção para este CEP.</li>
              )}
            </ul>
          )}
          <p className="mt-2 text-xs text-muted-foreground">Exemplo com R$ 100,00 em produtos.</p>
        </Card>
      )}
    </div>
  );
}
