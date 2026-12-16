import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Loader2, PlugZap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

type Connected = { environment: "test" | "production"; expiresAt: string | null };

const isPfx = (f: File | null) => !!f && /\.(pfx|p12)$/i.test(f.name);

async function base64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

/** O lojista conecta a conta PJ do C6 (API Pix) com as credenciais e o certificado do banco. */
export function C6Connect({
  send,
  onDone,
  replacing,
}: {
  send: (body: object) => Promise<unknown>;
  onDone: () => void;
  replacing: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [environment, setEnvironment] = useState<"test" | "production">("test");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [pixKey, setPixKey] = useState("");
  const [certFile, setCertFile] = useState<File | null>(null);
  const [keyFile, setKeyFile] = useState<File | null>(null);
  const [passphrase, setPassphrase] = useState("");
  const [owner, setOwner] = useState(false);
  const pfx = isPfx(certFile);
  const connect = useMutation({
    mutationFn: async () =>
      (await send({
        action: "connect-c6",
        environment,
        clientId,
        clientSecret,
        pixKey,
        certificate: pfx
          ? { kind: "pfx", pfxBase64: await base64(certFile!), passphrase }
          : { kind: "pem", cert: await certFile!.text(), key: (await keyFile?.text()) ?? "" },
        confirmOwner: owner,
      })) as Connected,
    onSuccess: () => {
      setClientSecret("");
      setPassphrase("");
      onDone();
    },
  });
  const done = connect.data;

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) connect.reset();
      }}
    >
      <DialogTrigger asChild>
        <Button className="mt-4 w-full">
          <PlugZap className="mr-2 size-4" /> {replacing ? "Trocar credenciais" : "Conectar"}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Conectar C6 Bank (Pix)</DialogTitle>
          <DialogDescription>
            O Pix cai direto na conta PJ da loja no C6. As credenciais e o certificado ficam
            guardados criptografados e não aparecem de novo.
          </DialogDescription>
        </DialogHeader>
        {done ? (
          <div className="space-y-3 text-sm">
            <p className="rounded-lg bg-emerald-50 p-3 text-emerald-900">
              Conta C6 de{" "}
              <strong>{done.environment === "production" ? "produção" : "teste"}</strong> conectada
              {done.expiresAt
                ? `. O certificado vence em ${new Date(done.expiresAt).toLocaleDateString("pt-BR")}`
                : ""}
              .
            </p>
            <p className="rounded-lg bg-amber-50 p-3 text-amber-900">
              O Pix pelo C6 ainda não aparece no checkout: ele é liberado na próxima atualização,
              depois da aprovação da integração pelo C6.
            </p>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              connect.mutate();
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="c6-env">Ambiente</Label>
              <select
                id="c6-env"
                value={environment}
                onChange={(e) => setEnvironment(e.target.value as "test" | "production")}
                className="h-10 w-full rounded-md border bg-background px-3 text-sm"
              >
                <option value="test">Teste (sandbox)</option>
                <option value="production">Produção</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="c6-client-id">Client ID</Label>
              <Input
                id="c6-client-id"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                autoComplete="off"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="c6-client-secret">Client Secret</Label>
              <Input
                id="c6-client-secret"
                type="password"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                autoComplete="off"
                required
              />
              <p className="text-xs text-muted-foreground">
                Gerados pelo titular da conta no internet banking do C6, em APIs.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="c6-pix-key">Chave Pix que recebe as vendas</Label>
              <Input
                id="c6-pix-key"
                value={pixKey}
                onChange={(e) => setPixKey(e.target.value)}
                placeholder="CNPJ, e-mail, telefone ou chave aleatória"
                autoComplete="off"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="c6-cert">Certificado</Label>
              <Input
                id="c6-cert"
                type="file"
                accept=".pfx,.p12,.pem,.crt,.cer"
                onChange={(e) => setCertFile(e.target.files?.[0] ?? null)}
                required
              />
            </div>
            {certFile && pfx ? (
              <div className="space-y-2">
                <Label htmlFor="c6-pass">Senha do certificado</Label>
                <Input
                  id="c6-pass"
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  autoComplete="off"
                />
              </div>
            ) : certFile ? (
              <div className="space-y-2">
                <Label htmlFor="c6-key">Chave privada do certificado</Label>
                <Input
                  id="c6-key"
                  type="file"
                  accept=".key,.pem"
                  onChange={(e) => setKeyFile(e.target.files?.[0] ?? null)}
                  required
                />
              </div>
            ) : null}
            <label className="flex items-start gap-2 text-sm">
              <Checkbox checked={owner} onCheckedChange={(v) => setOwner(v === true)} />
              <span>Confirmo que esta conta C6 é da minha loja.</span>
            </label>
            {connect.isError && (
              <p role="alert" className="text-sm text-destructive">
                {connect.error.message}
              </p>
            )}
            <Button
              type="submit"
              className="w-full"
              disabled={
                !owner ||
                !clientId ||
                !clientSecret ||
                !pixKey ||
                !certFile ||
                (!pfx && !keyFile) ||
                connect.isPending
              }
            >
              {connect.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
              Validar e conectar
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
