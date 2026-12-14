import type { ReactNode } from "react";
import { X } from "lucide-react";
import type { PublicCampaign } from "@/lib/campaigns";

/**
 * Banner de campanha como o lojista vê. Mesmo desenho no painel e na prévia da Central.
 * `compact` força o layout de celular (prévia em 390px); no painel, o layout segue a largura.
 */
export function PanelCampaignBanner({
  campaign,
  compact = false,
  onClick,
  onDismiss,
  controls,
}: {
  campaign: PublicCampaign;
  compact?: boolean;
  onClick?: () => void;
  onDismiss?: () => void;
  /** Controles do carrossel, sobre a parte de baixo da arte. */
  controls?: ReactNode;
}) {
  const row = compact ? "" : "sm:flex-row sm:items-center";
  const action = compact ? "w-full" : "w-full sm:w-auto";
  const external = /^https:\/\//.test(campaign.link);
  const linkProps = {
    href: campaign.link,
    onClick,
    target: external ? "_blank" : undefined,
    rel: external ? "noreferrer" : undefined,
  };
  // A arte ocupa a largura toda (1200×300), clicável; título, texto e botão ficam embaixo.
  return (
    <aside
      aria-label="Campanha da Shopconect"
      className="relative flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm"
    >
      {campaign.image_url && (
        <div className="relative">
          <a {...linkProps} tabIndex={-1} className="block">
            <img
              src={campaign.image_url}
              alt={campaign.image_alt}
              width={1200}
              height={300}
              loading="lazy"
              className="block aspect-[4/1] w-full bg-slate-100 object-cover"
            />
          </a>
          {controls}
        </div>
      )}
      <div className={`flex flex-1 flex-col gap-3 px-4 py-3 ${row}`}>
        <div className="min-w-0 flex-1 pr-8">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
            Shopconect
          </p>
          <h3 className="mt-0.5 text-sm font-bold text-slate-900">{campaign.title}</h3>
          <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{campaign.body}</p>
        </div>
        <a
          {...linkProps}
          className={`${action} inline-flex h-10 shrink-0 items-center justify-center rounded-lg bg-[#1fcf96] px-5 text-sm font-bold text-[#0b1220] transition hover:bg-[#19b884]`}
        >
          {campaign.cta_label}
        </a>
      </div>
      {campaign.dismissible && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Fechar campanha"
          className="absolute right-2 top-2 inline-flex size-9 items-center justify-center rounded-full bg-white/90 text-slate-600 shadow hover:bg-white hover:text-slate-900"
        >
          <X className="size-4" />
        </button>
      )}
    </aside>
  );
}
