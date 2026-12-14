import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { PublicCampaign } from "@/lib/campaigns";

/** Largura que cabe na tela: até 420px, sem passar da altura (arte 4:5 + botões). */
const WIDTH = "min(420px, 92vw, calc((90vh - 112px) * 0.8))";

/** Arte 4:5, botão verde e "Não mostrar mais". Mesmo desenho no painel e na prévia da Central. */
function PopupCard({
  campaign,
  onClick,
  onClose,
  onNever,
  Title = "h2",
}: {
  campaign: PublicCampaign;
  onClick?: () => void;
  onClose?: () => void;
  onNever?: () => void;
  Title?: "h2" | typeof DialogPrimitive.Title;
}) {
  const external = /^https:\/\//.test(campaign.link);
  const linkProps = {
    href: campaign.link,
    onClick,
    target: external ? "_blank" : undefined,
    rel: external ? "noreferrer" : undefined,
  };
  return (
    <div
      className="relative overflow-hidden rounded-2xl bg-card shadow-2xl"
      style={{ width: WIDTH }}
    >
      <Title className="sr-only">{campaign.title}</Title>
      <p className="sr-only">{campaign.body}</p>
      {campaign.image_url && (
        <a {...linkProps} tabIndex={-1} className="block">
          <img
            src={campaign.image_url}
            alt={campaign.image_alt}
            width={1080}
            height={1350}
            className="block aspect-[4/5] w-full bg-slate-100 object-cover"
          />
        </a>
      )}
      <div className="space-y-2 p-3">
        <a
          {...linkProps}
          className="flex h-11 w-full items-center justify-center rounded-lg bg-[#1fcf96] px-5 text-sm font-bold text-[#0b1220] transition hover:bg-[#19b884]"
        >
          {campaign.cta_label}
        </a>
        {campaign.dismissible && (
          <button
            type="button"
            onClick={onNever}
            className="block w-full py-1 text-center text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            Não mostrar mais
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="Fechar"
        className="absolute right-2 top-2 inline-flex size-9 items-center justify-center rounded-full bg-white/90 text-slate-700 shadow hover:bg-white"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

/** Popup de campanha no painel do lojista. Fechar some só hoje; "Não mostrar mais" vale para sempre. */
export function PanelCampaignPopup({
  campaign,
  onClick,
  onClose,
  onNever,
}: {
  campaign: PublicCampaign;
  onClick: () => void;
  onClose: () => void;
  onNever: () => void;
}) {
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2 focus:outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          <PopupCard
            campaign={campaign}
            onClick={onClick}
            onClose={onClose}
            onNever={onNever}
            Title={DialogPrimitive.Title}
          />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Prévia na Central: o popup sobre um fundo escurecido, sem abrir janela. */
export function PanelCampaignPopupPreview({ campaign }: { campaign: PublicCampaign }) {
  return (
    <div className="grid place-items-center rounded-xl bg-black/60 p-6">
      <PopupCard campaign={campaign} />
    </div>
  );
}
